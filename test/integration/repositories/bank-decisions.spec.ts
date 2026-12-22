import { TransactionType } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { BankStatementRepository } from '../../../src/modules/bank-sync/bank-statement.repository';
import { BankStatementService } from '../../../src/modules/bank-sync/bank-statement.service';
import { BankSyncSettings } from '../../../src/modules/bank-sync/bank-sync.settings';
import { ActivationRepository } from '../../../src/modules/bank-sync/entries/activation.repository';
import { DecisionsRepository } from '../../../src/modules/bank-sync/entries/decisions.repository';
import { EntriesRepository } from '../../../src/modules/bank-sync/entries/entries.repository';
import { DashboardRepositoryImpl } from '../../../src/modules/dashboard/dashboard.repository';
import { PayablesService } from '../../../src/modules/payables/payables.service';
import { createTestBank, createTestPayable } from '../helpers/bank';
import {
  cleanupDatabase,
  createPrismaService,
  createTestCategory,
  createTestRecurrence,
  createTestTransaction,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

describeWithTestDatabase('Bank activation and decisions', () => {
  let prisma: PrismaService;
  let entries: EntriesRepository;
  let activation: ActivationRepository;
  let decisions: DecisionsRepository;
  let statement: BankStatementService;
  let userId: string;
  let settings: BankSyncSettings;
  let bank: Awaited<ReturnType<typeof createTestBank>>;

  beforeAll(async () => {
    prisma = await createPrismaService();
    entries = new EntriesRepository(prisma);
    activation = new ActivationRepository(prisma);
    decisions = new DecisionsRepository(prisma);
    statement = new BankStatementService(new BankStatementRepository(prisma));
  });

  beforeEach(async () => {
    userId = (await createTestUser(prisma)).id;
    bank = await createTestBank(prisma, userId);
    settings = {
      userId,
      itemIds: [`item-${userId}`],
      startDate: '2027-01-01',
      clientId: '',
      clientSecret: '',
      secretExpiresOn: null,
    };
  });

  afterEach(async () => {
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  const active = () =>
    prisma.transaction.findMany({ where: { userId, deletedAt: null }, orderBy: { amount: 'asc' } });
  const movement = (pluggyId: string) =>
    prisma.bankMovement.findFirstOrThrow({ where: { pluggyId } });
  const decide = async (pluggyId: string, dto: Parameters<DecisionsRepository['decide']>[2]) =>
    decisions.decide(settings, (await movement(pluggyId)).id, dto);

  describe('activation', () => {
    beforeEach(() => prisma.bankSync.update({ where: { userId }, data: { entriesFrom: null } }));

    it('lists what may be an invoice', async () => {
      const invoice = await createTestRecurrence(prisma, {
        userId,
        description: 'Fatura Banco',
        startDate: new Date('2026-03-08T12:00:00.000Z'),
      });
      await createTestRecurrence(prisma, { userId, type: TransactionType.INCOME });
      await createTestPayable(prisma, userId, { recurrenceId: invoice.id });
      const single = await createTestPayable(prisma, userId, { competenceMonth: 2 });
      await createTestPayable(prisma, userId, {
        description: 'Antiga',
        dueDate: new Date('2026-12-20T12:00:00.000Z'),
      });

      expect(await activation.findBills(settings)).toEqual([
        {
          kind: 'RECURRENCE',
          id: invoice.id,
          description: 'Fatura Banco',
          amount: '50.00',
          dueDate: new Date('2027-01-08T12:00:00.000Z'),
          looksLikeInvoice: true,
          paid: false,
        },
        expect.objectContaining({ kind: 'PAYABLE', id: single.id, looksLikeInvoice: false }),
      ]);
    });

    it('ends the marked invoice before the start date and imports', async () => {
      const invoice = await createTestRecurrence(prisma, { userId, amount: '900.00' });
      const kept = await createTestRecurrence(prisma, { userId, amount: '33.00' });
      const old = await createTestPayable(prisma, userId, {
        recurrenceId: invoice.id,
        competenceMonth: 12,
        competenceYear: 2026,
        dueDate: new Date('2026-12-08T12:00:00.000Z'),
      });
      const next = await createTestPayable(prisma, userId, { recurrenceId: invoice.id });
      const single = await createTestPayable(prisma, userId);
      const other = await createTestPayable(prisma, userId);
      await bank.add('before', { occurredAt: new Date('2026-12-30T15:00:00.000Z') });
      await bank.add('after', { amount: '-7.00' });

      await activation.activate(settings, { recurrenceIds: [invoice.id], payableIds: [single.id] });

      const pendingExpense = async (month: number, year: number) =>
        (
          await new DashboardRepositoryImpl(prisma).getPendingRecurrenceTotals({
            userId,
            month,
            year,
          })
        ).totalExpense;
      expect(await pendingExpense(12, 2026)).toBe('933.00');
      expect(await pendingExpense(1, 2027)).toBe('33.00');
      expect(kept.endDate).toBeNull();
      const statusOf = async ({ id }: { id: string }) =>
        (await prisma.payable.findUnique({ where: { id } }))?.status;
      expect(await Promise.all([old, next, single, other].map(statusOf))).toEqual([
        'PENDING',
        'CANCELLED',
        'CANCELLED',
        'PENDING',
      ]);
      expect((await active()).map(({ amount }) => Number(amount))).toEqual([7]);
    });

    it('takes out the marked invoice that was already paid by hand', async () => {
      const payables = new PayablesService(prisma);
      const invoice = await createTestRecurrence(prisma, { userId, amount: '900.00' });
      const recurring = await createTestPayable(prisma, userId, {
        recurrenceId: invoice.id,
        amount: '900.00',
      });
      const single = await createTestPayable(prisma, userId, {
        description: 'Fatura avulsa',
        amount: '300.00',
        dueDate: new Date('2027-01-04T12:00:00.000Z'),
      });
      const rent = await createTestPayable(prisma, userId, { amount: '50.00' });
      const before = await createTestPayable(prisma, userId, {
        amount: '700.00',
        dueDate: new Date('2026-12-04T12:00:00.000Z'),
      });
      for (const { id } of [recurring, single, rent, before]) {
        await payables.markPaid(userId, id);
      }
      await bank.add('purchase', {
        accountId: bank.card.id,
        amount: '-7.00',
        occurredAt: new Date('2026-12-22T15:00:00.000Z'),
        billDate: new Date('2027-01-04T12:00:00.000Z'),
      });

      expect((await activation.findBills(settings)).map(({ id, paid }) => [id, paid])).toEqual([
        [invoice.id, false],
        [single.id, true],
        [rent.id, true],
      ]);
      await activation.activate(settings, { recurrenceIds: [invoice.id], payableIds: [single.id] });

      expect((await active()).map(({ amount }) => Number(amount))).toEqual([7, 50, 700]);
      expect(await prisma.payable.findUnique({ where: { id: single.id } })).toMatchObject({
        status: 'CANCELLED',
        paidAt: null,
        transactionId: null,
      });
    });

    it('refuses a second activation and bills of someone else', async () => {
      const other = (await createTestUser(prisma)).id;
      const foreign = await createTestRecurrence(prisma, { userId: other });
      const none = { recurrenceIds: [], payableIds: [] };

      await expect(
        activation.activate(settings, { ...none, recurrenceIds: [foreign.id] }),
      ).rejects.toMatchObject({ status: 400 });
      expect(
        (await prisma.recurrence.findUnique({ where: { id: foreign.id } }))?.endDate,
      ).toBeNull();
      expect((await statement.getStatus(settings)).entries.active).toBe(false);

      await activation.activate(settings, none);
      await expect(activation.activate(settings, none)).rejects.toMatchObject({ status: 409 });
    });
  });

  it('reports what is waiting and how much is left out', async () => {
    await bank.add('person-in', { amount: '50.00', isPersonTransfer: true });
    await bank.add('person-out', {
      amount: '-30.00',
      isPersonTransfer: true,
      occurredAt: new Date('2027-01-20T15:00:00.000Z'),
    });
    await bank.add('settled', { amount: '-9.00', pluggyCategory: 'Pharmacy' });
    await entries.apply(userId);

    expect((await statement.getStatus(settings)).entries).toEqual({
      startDate: '2027-01-01',
      active: true,
      failed: false,
      pendingCount: 2,
      heldTotal: '50.00',
    });
    expect(await statement.getPending(settings)).toEqual([
      expect.objectContaining({ amount: '50.00', reason: 'PERSON', accountName: 'BANK' }),
      expect.objectContaining({ amount: '-30.00', reason: 'PERSON', merchantKey: 'loja exemplo' }),
    ]);
    const { items } = await statement.getMovements(settings, {
      accountId: bank.account.id,
      month: 1,
      year: 2027,
      page: 1,
      limit: 50,
    });
    expect(items.find(({ amount }) => amount === '-9.00')).toMatchObject({
      outcome: 'COUNTED',
      needsReview: false,
      categoryName: 'Saúde',
      transactionId: expect.any(String),
    });
  });

  it('learns the answer and clears the other pending ones', async () => {
    const category = await createTestCategory(prisma, userId);
    const person = { isPersonTransfer: true, description: 'Pix enviado Pessoa Exemplo' };
    await bank.add('first', { ...person, amount: '-10.00' });
    await bank.add('second', { ...person, amount: '-20.00' });
    await bank.add('someone', { isPersonTransfer: true, amount: '-30.00' });
    await entries.apply(userId);
    const [before] = await active();

    await decide('first', { action: 'COUNT', categoryId: category.id });

    const after = await active();
    expect(after[0].id).toBe(before.id);
    expect(after.map(({ categoryId }) => categoryId === category.id)).toEqual([true, true, false]);
    expect(await statement.getPending(settings)).toHaveLength(1);
  });

  it('does not learn with onlyOnce', async () => {
    await bank.add('first', { isPersonTransfer: true, amount: '10.00' });
    await bank.add('second', { isPersonTransfer: true, amount: '20.00' });
    await entries.apply(userId);

    await decide('first', { action: 'COUNT', onlyOnce: true });

    expect((await active()).map(({ amount, type }) => [Number(amount), type])).toEqual([
      [10, 'INCOME'],
    ]);
    expect(await prisma.bankRule.count()).toBe(0);
    expect(await statement.getPending(settings)).toHaveLength(1);
  });

  it('turns a counted movement into ignored and back', async () => {
    await bank.add('a');
    await entries.apply(userId);

    await decide('a', { action: 'IGNORE' });
    expect(await active()).toEqual([]);
    await decide('a', { action: 'COUNT' });

    expect(await active()).toHaveLength(1);
    expect(await movement('a')).toMatchObject({
      outcome: 'COUNTED',
      reason: 'USER',
      decidedByUser: true,
      createdEntry: true,
    });
    expect(await prisma.bankRule.findMany()).toEqual([
      expect.objectContaining({ merchantKey: 'loja exemplo', action: 'COUNT' }),
    ]);
  });

  it('accepts an answer about a December purchase of the January invoice', async () => {
    await bank.add('a', {
      accountId: bank.card.id,
      occurredAt: new Date('2026-12-22T15:00:00.000Z'),
      billDate: new Date('2027-01-04T12:00:00.000Z'),
    });
    await entries.apply(userId);

    await decide('a', { action: 'IGNORE' });
    await decide('a', { action: 'COUNT' });

    expect((await active()).map(({ occurredAt }) => occurredAt)).toEqual([
      new Date('2027-01-04T12:00:00.000Z'),
    ]);
  });

  it('separates a movement from the bill or entry it was wrongly linked to', async () => {
    const bill = await createTestPayable(prisma, userId);
    const manual = await createTestTransaction(prisma, {
      userId,
      amount: '40.00',
      occurredAt: new Date('2027-01-10T12:00:00.000Z'),
    });
    await bank.add('bill');
    await bank.add('manual', { amount: '-40.00' });
    await entries.apply(userId);
    expect(await active()).toHaveLength(2);
    const linked = async () => {
      const { items } = await statement.getMovements(settings, {
        accountId: bank.account.id,
        month: 1,
        year: 2027,
        page: 1,
        limit: 50,
      });
      return items.map((item) => item.linked);
    };
    expect(await linked()).toEqual([true, true]);

    await decide('bill', { action: 'COUNT', onlyOnce: true });
    await decide('manual', { action: 'COUNT', onlyOnce: true });

    expect(await linked()).toEqual([false, false]);
    expect((await active()).map(({ amount }) => Number(amount))).toEqual([40, 40, 100]);
    expect((await active()).map(({ id }) => id)).toContain(manual.id);
    expect((await prisma.payable.findUnique({ where: { id: bill.id } }))?.status).toBe('PENDING');
  });

  it('links a bill of a different amount and learns it', async () => {
    const energy = await createTestRecurrence(prisma, {
      userId,
      amount: '150.00',
      description: 'Energia',
      startDate: new Date('2026-05-15T12:00:00.000Z'),
    });
    await bank.add('january', { amount: '-210.00' });
    await entries.apply(userId);
    const bills = await decisions.findBills(settings, (await movement('january')).id);
    expect(bills).toEqual([
      {
        kind: 'RECURRENCE',
        id: energy.id,
        description: 'Energia',
        amount: '150.00',
        dueDate: new Date('2027-01-15T12:00:00.000Z'),
      },
    ]);

    await decide('january', { action: 'LINK', billKind: 'RECURRENCE', billId: energy.id });

    expect(await active()).toEqual([expect.objectContaining({ description: 'Energia' })]);
    expect(await prisma.payable.findMany()).toEqual([
      expect.objectContaining({ status: 'PAID', competenceMonth: 1 }),
    ]);

    await bank.add('february', {
      amount: '-160.00',
      occurredAt: new Date('2027-02-14T15:00:00.000Z'),
    });
    await entries.apply(userId);
    expect(await movement('february')).toMatchObject({ reason: 'LINKED' });
    expect(await prisma.payable.count({ where: { status: 'PAID' } })).toBe(2);
  });

  it('shows an entry adopted by a bill paid by hand as linked, and separates it safely', async () => {
    await bank.add('a');
    await entries.apply(userId);
    const bill = await createTestPayable(prisma, userId);
    const { transactionId } = await new PayablesService(prisma).markPaid(userId, bill.id);
    const [item] = (
      await statement.getMovements(settings, {
        accountId: bank.account.id,
        month: 1,
        year: 2027,
        page: 1,
        limit: 50,
      })
    ).items;
    expect(item.linked).toBe(true);

    await decide('a', { action: 'COUNT', onlyOnce: true });

    expect(await active()).toHaveLength(2);
    expect((await active()).map(({ id }) => id)).toContain(transactionId);
    expect((await prisma.payable.findUnique({ where: { id: bill.id } }))?.status).toBe('PAID');
  });

  it('lists the bill with the closest amount and then the closest date first', async () => {
    const due = (day: string) => new Date(`${day}T12:00:00.000Z`);
    await bank.add('a', { amount: '-60.00' });
    await createTestPayable(prisma, userId, { description: 'Longe', dueDate: due('2026-12-10') });
    await createTestPayable(prisma, userId, { description: 'Perto', dueDate: due('2027-01-12') });
    await createTestPayable(prisma, userId, { description: 'Valor', amount: '65.00' });

    const bills = await decisions.findBills(settings, (await movement('a')).id);

    expect(bills.map(({ description }) => description)).toEqual(['Valor', 'Perto', 'Longe']);
  });

  it('can link the same bill again', async () => {
    const bill = await createTestPayable(prisma, userId);
    await bank.add('a');
    await entries.apply(userId);

    await decide('a', { action: 'LINK', billKind: 'PAYABLE', billId: bill.id });

    expect(await active()).toHaveLength(1);
    expect(await prisma.payable.findUnique({ where: { id: bill.id } })).toMatchObject({
      status: 'PAID',
      transactionId: (await active())[0].id,
    });
  });

  it.each([
    ['a category of another type', { action: 'COUNT', categoryId: 'income' }],
    ['a bill already paid', { action: 'LINK', billKind: 'PAYABLE', billId: 'paid' }],
    ['a bill of someone else', { action: 'LINK', billKind: 'PAYABLE', billId: 'foreign' }],
  ] as const)('refuses %s and changes nothing', async (_name, dto) => {
    const other = (await createTestUser(prisma)).id;
    const ids: Record<string, string> = {
      income: (await createTestCategory(prisma, userId, TransactionType.INCOME)).id,
      paid: (await createTestPayable(prisma, userId, { status: 'PAID', amount: '1.00' })).id,
      foreign: (await createTestPayable(prisma, other)).id,
    };
    await bank.add('a');
    await entries.apply(userId);
    const before = [await active(), await movement('a')];
    const real = {
      ...dto,
      ...('categoryId' in dto ? { categoryId: ids[dto.categoryId] } : { billId: ids[dto.billId] }),
    };

    await expect(decide('a', real)).rejects.toMatchObject({ status: 400 });

    expect([await active(), await movement('a')]).toEqual(before);
  });

  it('refuses movements before the start date and of other users', async () => {
    await bank.add('old', { occurredAt: new Date('2026-12-30T15:00:00.000Z') });
    const other = (await createTestUser(prisma)).id;
    const foreign = await (await createTestBank(prisma, other)).add('foreign');

    await expect(decide('old', { action: 'IGNORE' })).rejects.toMatchObject({ status: 400 });
    await expect(
      decisions.decide(settings, foreign.id, { action: 'IGNORE' }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(decisions.findBills(settings, foreign.id)).rejects.toMatchObject({ status: 404 });
  });
});
