import { TransactionsRepository } from '../../../src/modules/transactions/transactions.repository';
import { PrismaService } from '../../../src/database/prisma.service';
import { CyclesService } from '../../../src/modules/cycles/cycles.service';
import { DashboardRepositoryImpl } from '../../../src/modules/dashboard/dashboard.repository';
import { DashboardServiceImpl } from '../../../src/modules/dashboard/dashboard.service';
import { SettlementService } from '../../../src/modules/settlement/settlement.service';
import { BankStatementRepository } from '../../../src/modules/bank-sync/bank-statement.repository';
import { BankStatementService } from '../../../src/modules/bank-sync/bank-statement.service';
import { EntriesRepository } from '../../../src/modules/bank-sync/entries/entries.repository';
import { createTestBank, createTestPayable, fakeDate } from '../helpers/bank';
import {
  cleanupDatabase,
  createPrismaService,
  createTestRecurrence,
  createTestTransaction,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

describeWithTestDatabase('Bank entries in lists and totals', () => {
  let prisma: PrismaService;
  let userId: string;
  let bank: Awaited<ReturnType<typeof createTestBank>>;

  beforeAll(async () => {
    prisma = await createPrismaService();
  });

  beforeEach(async () => {
    userId = (await createTestUser(prisma)).id;
    bank = await createTestBank(prisma, userId);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('filters lists, totals and groups by account and by hand-made', async () => {
    await bank.add('account', { amount: '-10.00', description: 'Da conta' });
    await bank.add('card', {
      accountId: bank.card.id,
      amount: '-20.00',
      description: 'Do cartão',
      installmentNumber: 3,
      totalInstallments: 10,
    });
    await new EntriesRepository(prisma).apply(userId);
    await createTestTransaction(prisma, {
      userId,
      amount: '40.00',
      description: 'Digitado',
      occurredAt: new Date('2027-01-20T12:00:00.000Z'),
    });
    const repository = new TransactionsRepository(prisma);
    const read = async (accountId?: string | null) => {
      const filter = { userId, month: 1, year: 2027, accountId };
      const [page, all, totals] = await Promise.all([
        repository.findHistory(filter),
        repository.findByPeriod(filter),
        repository.sumByCategory(filter),
      ]);
      expect(all.map(({ id }) => id)).toEqual(page.items.map(({ id }) => id));
      return [
        page.items.map(({ description }) => description),
        totals.reduce((sum, { total }) => sum + Number(total), 0),
      ];
    };

    expect(await read(bank.account.id)).toEqual([['Da conta'], 10]);
    expect(await read(bank.card.id)).toEqual([['Do cartão'], 20]);
    expect(await read(null)).toEqual([['Digitado'], 40]);
    expect((await read())[1]).toBe(70);

    const [card] = (
      await repository.findHistory({ userId, month: 1, year: 2027, accountId: bank.card.id })
    ).items;
    expect(card.bank).toEqual({
      accountId: bank.card.id,
      installmentNumber: 3,
      totalInstallments: 10,
      purchasedAt: null,
    });
  });

  it('totals the whole month of an account and the invoice of a card', async () => {
    const statement = new BankStatementService(new BankStatementRepository(prisma));
    const settings = { userId, itemIds: [`item-${userId}`] } as never;
    const totals = async (accountId: string, month = 1) =>
      (await statement.getMovements(settings, { accountId, month, year: 2027, page: 1, limit: 1 }))
        .totals;
    const january = { billDate: new Date('2027-01-04T12:00:00.000Z') };
    const card = (id: string, amount: string, overrides = {}) =>
      bank.add(id, { accountId: bank.card.id, amount, ...january, ...overrides });
    await bank.add('salary', { amount: '5000.00' });
    await bank.add('rent', { amount: '-1200.10' });
    await bank.add('gone', { amount: '-9.00', removedAt: new Date() });
    await card('purchase', '-100.25');
    await card('other', '-50.00', { occurredAt: new Date('2026-12-22T15:00:00.000Z') });
    await card('refund', '30.00');
    await card('next', '-70.00', { billDate: new Date('2027-02-04T12:00:00.000Z') });
    // O pagamento de uma fatura não diminui o total dela.
    await card('payment', '800.00', { billDate: null, operationType: 'PAGAMENTO_FATURA' });
    await card('pix', '20.00', { billDate: null, pluggyCategory: 'Credit card payment' });

    expect(await totals(bank.account.id)).toEqual({ received: '5000.00', spent: '1200.10' });
    expect(await totals(bank.card.id)).toEqual({ received: '30.00', spent: '150.25' });
    expect(await totals(bank.card.id, 2)).toEqual({ received: '0.00', spent: '70.00' });
    expect(await totals(bank.card.id, 5)).toEqual({ received: '0.00', spent: '0.00' });
  });

  it('projects a subscription charged to the card once a month', async () => {
    const subscription = await createTestRecurrence(prisma, {
      userId,
      amount: '40.00',
      startDate: new Date('2026-06-22T12:00:00.000Z'),
    });
    const charge = (id: string, day: string, bill: string) =>
      bank.add(id, {
        accountId: bank.card.id,
        amount: '-40.00',
        occurredAt: new Date(`${day}T15:00:00.000Z`),
        billDate: new Date(`${bill}T12:00:00.000Z`),
      });
    const expenses = async (month: number) => {
      const period = { month, year: 2027 };
      const dashboard = new DashboardServiceImpl(new DashboardRepositoryImpl(prisma));

      return [
        (await dashboard.getMonthlySummary(userId, period)).totalExpense,
        (await new CyclesService(prisma).getOverview(userId, period)).map.projectedExpense,
      ];
    };
    const once = ['40.00', '40.00'];

    await charge('december', '2026-12-22', '2027-01-04');
    await new EntriesRepository(prisma).apply(userId);
    expect(await expenses(1)).toEqual(once);

    // A conta de janeiro já gerada também não soma: a cobrança dela vai cair na fatura de fevereiro.
    await createTestPayable(prisma, userId, {
      recurrenceId: subscription.id,
      amount: '40.00',
      dueDate: new Date('2027-01-22T12:00:00.000Z'),
    });
    expect(await expenses(1)).toEqual(once);

    await charge('january', '2027-01-22', '2027-02-04');
    await new EntriesRepository(prisma).apply(userId);
    expect(await expenses(1)).toEqual(once);
    expect(await expenses(2)).toEqual(once);
  });

  it('counts and lists a card purchase in the month of its invoice', async () => {
    const statement = new BankStatementService(new BankStatementRepository(prisma));
    const settings = { userId, itemIds: [`item-${userId}`] } as never;
    const names = async (accountId: string, month: number, year: number) =>
      (
        await statement.getMovements(settings, { accountId, month, year, page: 1, limit: 50 })
      ).items.map(({ description }) => description);
    const purchase = (id: string, occurredAt: string, billDate: string) =>
      bank.add(id, {
        accountId: bank.card.id,
        description: id,
        amount: '-10.00',
        occurredAt: new Date(occurredAt),
        billDate: new Date(billDate),
      });
    await purchase('early', '2026-12-01T15:00:00.000Z', '2027-01-04T12:00:00.000Z');
    await purchase('today', '2026-12-23T01:00:00.000Z', '2027-01-04T12:00:00.000Z');
    await purchase('next', '2027-01-30T15:00:00.000Z', '2027-02-04T12:00:00.000Z');
    await new EntriesRepository(prisma).apply(userId);

    const repository = new TransactionsRepository(prisma);
    const { items } = await repository.findHistory({ userId, month: 1, year: 2027 });
    expect(
      items.map(({ description, occurredAt, bank: source }) => [
        description,
        occurredAt.toISOString().slice(0, 10),
        source?.purchasedAt?.toISOString().slice(0, 10),
      ]),
    ).toEqual([
      ['today', '2027-01-04', '2026-12-23'],
      ['early', '2027-01-04', '2026-12-01'],
    ]);
    expect((await repository.findHistory({ userId, month: 12, year: 2026 })).items).toEqual([]);
    expect(await names(bank.card.id, 12, 2026)).toEqual([]);
    expect(await names(bank.card.id, 1, 2027)).toEqual(['today', 'early']);
    expect(await names(bank.card.id, 2, 2027)).toEqual(['next']);
  });

  it('sums the next six months of installments and all that is left', async () => {
    fakeDate('2027-01-15T15:00:00.000Z');
    const installment = (id: string, day: string, overrides = {}) =>
      bank.add(id, {
        accountId: bank.card.id,
        amount: '-50.00',
        occurredAt: new Date(`${day}T03:00:00.000Z`),
        installmentNumber: 1,
        totalInstallments: 12,
        ...overrides,
      });
    await installment('past', '2027-01-10');
    await installment('this-month', '2027-01-20');
    await installment('next-a', '2027-02-10');
    await installment('next-b', '2027-02-11', { amount: '-25.50' });
    await installment('month-end', '2027-03-01', {
      occurredAt: new Date('2027-03-01T01:00:00.000Z'),
    });
    await installment('last', '2027-06-25', { billDate: new Date('2027-07-04T12:00:00.000Z') });
    await installment('beyond', '2027-08-01');
    await installment('ignored', '2027-02-10', { outcome: 'IGNORED' });
    await installment('removed', '2027-02-10', { removedAt: new Date() });
    await bank.add('single', { occurredAt: new Date('2027-02-10T12:00:00.000Z') });
    const service = new BankStatementService(new BankStatementRepository(prisma));

    expect(await service.getCommitments({ userId, itemIds: [`item-${userId}`] } as never)).toEqual({
      months: [
        { month: 2, year: 2027, total: '125.50' },
        { month: 3, year: 2027, total: '0.00' },
        { month: 4, year: 2027, total: '0.00' },
        { month: 5, year: 2027, total: '0.00' },
        { month: 6, year: 2027, total: '0.00' },
        { month: 7, year: 2027, total: '50.00' },
      ],
      remainingTotal: '275.50',
    });
  });

  it('closes a month only on day 6, without losing points before that', async () => {
    const income = (day: string) =>
      createTestTransaction(prisma, {
        userId,
        type: 'INCOME',
        amount: '1000.00',
        occurredAt: new Date(`${day}T12:00:00.000Z`),
      });
    const settlement = new SettlementService(
      prisma,
      new DashboardServiceImpl(new DashboardRepositoryImpl(prisma)),
    );
    const january = async (now: string) => {
      jest.setSystemTime(new Date(now));
      await settlement.getOverview(userId);
      return prisma.settlementMonthlySnapshot.findFirstOrThrow({
        where: { userId, month: 1, year: 2027 },
      });
    };
    fakeDate('2027-02-03T12:00:00.000Z');
    await income('2027-01-10');

    const open = await january('2027-02-03T12:00:00.000Z');
    expect(open.isClosed).toBe(false);
    const late = await createTestTransaction(prisma, {
      userId,
      amount: '900.00',
      occurredAt: new Date('2027-01-31T12:00:00.000Z'),
    });
    const updated = await january('2027-02-04T12:00:00.000Z');
    expect(Number(updated.totalExpense)).toBe(900);
    expect(updated.developmentPoints).toBeGreaterThanOrEqual(open.developmentPoints);

    expect((await january('2027-02-06T12:00:00.000Z')).isClosed).toBe(true);
    await prisma.transaction.delete({ where: { id: late.id } });
    expect(Number((await january('2027-02-07T12:00:00.000Z')).totalExpense)).toBe(900);
  });
});
