import { PrismaClient, TransactionType } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { BankSyncRepository } from '../../../src/modules/bank-sync/bank-sync.repository';
import { EntriesRepository } from '../../../src/modules/bank-sync/entries/entries.repository';
import { AccountData, MovementData } from '../../../src/modules/bank-sync/pluggy/pluggy.mapper';
import { RecurrencesRepository } from '../../../src/modules/recurrences/recurrences.repository';
import { createTestBank, createTestPayable, ENTRIES_FROM, movementData } from '../helpers/bank';
import {
  cleanupDatabase,
  createPrismaService,
  createTestRecurrence,
  createTestTransaction,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

describeWithTestDatabase('EntriesRepository integration', () => {
  let prisma: PrismaService;
  let repository: EntriesRepository;
  let userId: string;
  let bank: Awaited<ReturnType<typeof createTestBank>>;

  beforeAll(async () => {
    prisma = await createPrismaService();
    repository = new EntriesRepository(prisma);
  });

  beforeEach(async () => {
    userId = (await createTestUser(prisma)).id;
    bank = await createTestBank(prisma, userId);
  });

  afterEach(async () => {
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  const entries = () =>
    prisma.transaction.findMany({
      where: { userId, deletedAt: null },
      include: { category: true },
      orderBy: { occurredAt: 'asc' },
    });
  const movement = (pluggyId: string) => prisma.bankMovement.findFirst({ where: { pluggyId } });

  it('does nothing before activation', async () => {
    await prisma.bankSync.update({ where: { userId }, data: { entriesFrom: null } });
    await bank.add('a');

    expect(await repository.apply(userId)).toBeNull();
    expect(await entries()).toEqual([]);
    expect(await movement('a')).toMatchObject({ outcome: null });
  });

  it('creates entries at noon UTC of the São Paulo day', async () => {
    await bank.add('new-year', { occurredAt: new Date('2027-01-02T01:30:00.000Z') });
    await bank.add('old-year', { occurredAt: new Date('2027-01-01T01:30:00.000Z') });
    await bank.add('income', { amount: '3000.00', pluggyCategory: 'Salary' });

    expect(await repository.apply(userId)).toEqual({
      counted: 2,
      linked: 0,
      ignored: 0,
      review: 1,
    });
    const [expense, income] = await entries();
    expect(expense).toMatchObject({
      type: 'EXPENSE',
      description: 'Loja Exemplo',
      occurredAt: new Date('2027-01-01T12:00:00.000Z'),
      category: { name: 'Outros' },
    });
    expect(expense.amount.toFixed(2)).toBe('100.00');
    expect(income).toMatchObject({ type: 'INCOME', category: { name: 'Salário' } });
    expect(await movement('new-year')).toMatchObject({
      outcome: 'COUNTED',
      reason: 'PURCHASE',
      createdEntry: true,
      transactionId: expense.id,
    });
    expect(await movement('old-year')).toMatchObject({ outcome: null, transactionId: null });
  });

  it('writes nothing on the second run', async () => {
    await createTestPayable(prisma, userId);
    await bank.add('bill');
    await bank.add('person', { amount: '-7.00', isPersonTransfer: true });
    await bank.add('held', { amount: '9.00', isPersonTransfer: true });
    await repository.apply(userId);
    const state = async () =>
      JSON.stringify([
        await prisma.transaction.findMany({ orderBy: { id: 'asc' } }),
        await prisma.bankMovement.findMany({ orderBy: { id: 'asc' } }),
        await prisma.payable.findMany(),
        await prisma.category.findMany({ orderBy: { id: 'asc' } }),
      ]);
    const before = await state();

    expect(await repository.apply(userId)).toEqual({
      counted: 0,
      linked: 0,
      ignored: 0,
      review: 0,
    });
    expect(await state()).toBe(before);
  });

  it('pays a pending bill with the bank amount and date', async () => {
    const category = await prisma.category.create({
      data: { userId, name: 'Contas', type: TransactionType.EXPENSE },
    });
    const bill = await createTestPayable(prisma, userId, { categoryId: category.id });
    await bank.add('a');

    await repository.apply(userId);

    const [entry] = await entries();
    expect(entry).toMatchObject({
      description: 'Conta Exemplo',
      categoryId: category.id,
      occurredAt: new Date('2027-01-10T12:00:00.000Z'),
    });
    expect(await prisma.payable.findUnique({ where: { id: bill.id } })).toMatchObject({
      status: 'PAID',
      transactionId: entry.id,
      paidAt: new Date('2027-01-10T15:00:00.000Z'),
    });
    expect(await movement('a')).toMatchObject({ reason: 'LINKED', payableId: bill.id });
  });

  it('creates the bill already paid when it was not generated', async () => {
    const recurrence = await createTestRecurrence(prisma, {
      userId,
      amount: '100.00',
      description: 'Internet',
      startDate: new Date('2026-05-12T12:00:00.000Z'),
    });
    await bank.add('a');

    await repository.apply(userId);

    const [entry] = await entries();
    expect(entry.description).toBe('Internet');
    expect(await prisma.payable.findMany()).toEqual([
      expect.objectContaining({
        recurrenceId: recurrence.id,
        competenceMonth: 1,
        competenceYear: 2027,
        dueDate: new Date('2027-01-12T12:00:00.000Z'),
        origin: 'RECURRENCE',
        status: 'PAID',
        transactionId: entry.id,
      }),
    ]);
  });

  it('uses the competence of the due date when the bill is paid in another month', async () => {
    await createTestRecurrence(prisma, {
      userId,
      amount: '100.00',
      startDate: new Date('2026-05-02T12:00:00.000Z'),
    });
    await bank.add('a', { occurredAt: new Date('2027-01-29T15:00:00.000Z') });

    await repository.apply(userId);

    expect((await entries())[0].occurredAt).toEqual(new Date('2027-01-29T12:00:00.000Z'));
    expect(await prisma.payable.findMany()).toEqual([
      expect.objectContaining({ competenceMonth: 2, competenceYear: 2027, status: 'PAID' }),
    ]);
  });

  it('marks the income recurrence as processed', async () => {
    const recurrence = await createTestRecurrence(prisma, {
      userId,
      type: TransactionType.INCOME,
      amount: '3000.00',
      description: 'Salário da empresa',
      startDate: new Date('2026-05-08T12:00:00.000Z'),
    });
    await bank.add('a', { amount: '3000.00' });

    await repository.apply(userId);

    const [entry] = await entries();
    expect(entry).toMatchObject({ type: 'INCOME', description: 'Salário da empresa' });
    expect(await prisma.recurrenceExecution.findMany()).toEqual([
      expect.objectContaining({ month: 1, year: 2027, transactionId: entry.id }),
    ]);

    const processed = await new RecurrencesRepository(prisma).processDueRecurrences({
      userId,
      month: 1,
      year: 2027,
      processedAt: new Date(),
      recurrences: [
        {
          id: recurrence.id,
          categoryId: null,
          amount: '3000.00',
          type: 'INCOME' as never,
          description: null,
          occurredAt: new Date('2027-01-08T00:00:00.000Z'),
        },
      ],
    });
    expect(processed.processedCount).toBe(0);
    expect(await entries()).toHaveLength(1);
  });

  it('links a manual entry without touching it', async () => {
    const manual = await createTestTransaction(prisma, {
      userId,
      amount: '100.00',
      description: 'Digitado',
      occurredAt: new Date('2027-01-08T12:00:00.000Z'),
    });
    await bank.add('a');

    await repository.apply(userId);

    expect(await entries()).toEqual([expect.objectContaining(manual)]);
    expect(await movement('a')).toMatchObject({ transactionId: manual.id, createdEntry: false });
  });

  it('reuses accent-free and renamed categories', async () => {
    const health = await prisma.category.create({
      data: { userId, name: 'Saude', type: TransactionType.EXPENSE },
    });
    await bank.add('a', { pluggyCategory: 'Pharmacy', amount: '-1.00' });
    await repository.apply(userId);
    await prisma.category.update({ where: { id: health.id }, data: { name: 'Remédios' } });
    await bank.add('b', { pluggyCategory: 'Dentist', amount: '-2.00' });
    await repository.apply(userId);

    expect((await entries()).map((entry) => entry.categoryId)).toEqual([health.id, health.id]);
    expect(await prisma.category.count({ where: { userId } })).toBe(1);
  });

  it('sends entries of a deleted category to Outros', async () => {
    await prisma.category.create({
      data: { userId, name: 'Saude', type: TransactionType.EXPENSE, deletedAt: new Date() },
    });
    await bank.add('a', { pluggyCategory: 'Pharmacy' });

    await repository.apply(userId);

    expect((await entries())[0].category?.name).toBe('Outros');
  });

  it('applies a learned category', async () => {
    const gifts = await prisma.category.create({
      data: { userId, name: 'Presentes', type: TransactionType.EXPENSE },
    });
    await prisma.bankRule.create({
      data: {
        userId,
        merchantKey: 'loja exemplo',
        direction: 'OUT',
        action: 'COUNT',
        categoryId: gifts.id,
      },
    });
    await bank.add('a');

    await repository.apply(userId);

    expect((await entries())[0].categoryId).toBe(gifts.id);
  });

  it('replaces a pending entry once the answer is learned', async () => {
    await bank.add('a', { isPersonTransfer: true });
    await repository.apply(userId);
    await prisma.bankRule.create({
      data: { userId, merchantKey: 'loja exemplo', direction: 'OUT', action: 'IGNORE' },
    });

    await repository.apply(userId);

    expect(await entries()).toEqual([]);
    expect(await movement('a')).toMatchObject({
      outcome: 'IGNORED',
      needsReview: false,
      transactionId: null,
      createdEntry: false,
    });
  });

  it('creates one entry when two runs overlap', async () => {
    await createTestPayable(prisma, userId);
    await bank.add('a');
    await bank.add('b', { amount: '-5.00' });

    await Promise.all([repository.apply(userId), repository.apply(userId)]);

    expect(await entries()).toHaveLength(2);
  });

  it('leaves other users alone', async () => {
    const other = (await createTestUser(prisma)).id;
    const otherBank = await createTestBank(prisma, other);
    await otherBank.add('other');
    const bill = await createTestPayable(prisma, other);
    await bank.add('a');

    await repository.apply(userId);

    expect(await prisma.transaction.count({ where: { userId: other } })).toBe(0);
    expect((await prisma.payable.findUnique({ where: { id: bill.id } }))?.status).toBe('PENDING');
  });

  describe('when the bank changes a movement', () => {
    const account: AccountData = {
      pluggyId: '',
      type: 'BANK',
      name: 'BANK',
      balance: '0.00',
      reservedBalance: '0.00',
      creditLimit: null,
      availableLimit: null,
      dueDate: null,
    };
    // Um segundo movimento mantém a resposta do banco não vazia quando o primeiro some.
    const other = movementData('other', { amount: '-1.00' });
    const save = (movements: MovementData[], day = 11) =>
      new BankSyncRepository(prisma).saveAccount(
        bank.connectionId,
        { ...account, pluggyId: bank.account.pluggyId },
        [...movements, other],
        ENTRIES_FROM,
        new Date(`2027-01-${day}T15:00:00.000Z`),
      );
    const sync = async (movements: MovementData[], day?: number) => {
      await save(movements, day);
      await repository.apply(userId);
    };
    const mine = async () => (await entries()).filter((entry) => Number(entry.amount) !== 1);

    it('keeps an edited field and updates the others', async () => {
      await sync([movementData('a')]);
      const [entry] = await mine();
      await prisma.transaction.update({
        where: { id: entry.id },
        data: { description: 'Presente' },
      });

      await sync([
        movementData('a', {
          amount: '-120.00',
          description: 'Loja Exemplo Ltda',
          occurredAt: new Date('2027-01-11T15:00:00.000Z'),
        }),
      ]);

      const [updated] = await mine();
      expect(updated).toMatchObject({
        id: entry.id,
        description: 'Presente',
        occurredAt: new Date('2027-01-11T12:00:00.000Z'),
      });
      expect(updated.amount.toFixed(2)).toBe('120.00');
    });

    it('moves the entry to the invoice month, and keeps it when the bank stops telling it', async () => {
      const dates = async () =>
        (await mine()).map(({ occurredAt }) => occurredAt.toISOString().slice(0, 10));
      await sync([movementData('a')]);
      expect(await dates()).toEqual(['2027-01-10']);

      const billDate = new Date('2027-02-04T12:00:00.000Z');
      await sync([movementData('a', { billDate })]);
      expect(await dates()).toEqual(['2027-02-04']);

      await sync([movementData('a', { status: 'PENDING' })]);
      expect(await dates()).toEqual(['2027-02-04']);

      await sync([movementData('a', { billDate: new Date('2027-02-10T12:00:00.000Z') })]);
      expect(await dates()).toEqual(['2027-02-10']);
    });

    // Cada ida ao banco custa a distância até ele: uma por movimento estoura o tempo da transação.
    it('writes many movements in a few queries', async () => {
      const counting = new PrismaClient({
        datasourceUrl: process.env.TEST_DATABASE_URL,
        log: [{ emit: 'event', level: 'query' }],
      });
      let queries = 0;
      counting.$on('query', () => (queries += 1));
      const many = (billDate: Date | null) =>
        Array.from({ length: 60 }, (_, index) =>
          movementData(`m${index}`, {
            description: `Loja ${index}`,
            amount: `-${index + 10}.00`,
            billDate,
          }),
        );
      const billDate = new Date('2027-02-04T12:00:00.000Z');

      try {
        await save(many(null));
        expect(await new EntriesRepository(counting as PrismaService).apply(userId)).toMatchObject({
          counted: 61,
        });
        await new BankSyncRepository(counting as PrismaService).saveAccount(
          bank.connectionId,
          { ...account, pluggyId: bank.account.pluggyId },
          [...many(billDate), other],
          ENTRIES_FROM,
          new Date('2027-01-11T15:00:00.000Z'),
        );
      } finally {
        await counting.$disconnect();
      }

      const saved = await prisma.bankMovement.findMany({ include: { transaction: true } });
      expect(saved).toHaveLength(61);
      for (const { description, amount, transaction, createdEntry, ...row } of saved) {
        expect(transaction).toMatchObject({ description, amount: amount.abs() });
        expect(createdEntry).toBe(true);
        expect(transaction?.occurredAt).toEqual(
          row.pluggyId === 'other' ? new Date('2027-01-10T12:00:00.000Z') : billDate,
        );
      }
      expect(queries).toBeLessThan(61);
    });

    it('undoes a movement that is gone and brings it back', async () => {
      const bill = await createTestPayable(prisma, userId);
      const status = async () =>
        (await prisma.payable.findUnique({ where: { id: bill.id } })) ?? undefined;
      await sync([movementData('a')]);
      expect(await status()).toMatchObject({ status: 'PAID' });

      await sync([], 12);
      expect(await mine()).toHaveLength(1);
      await sync([], 13);
      expect(await mine()).toEqual([]);
      expect(await status()).toMatchObject({
        status: 'PENDING',
        paidAt: null,
        transactionId: null,
      });

      await sync([movementData('a')], 14);
      expect(await mine()).toHaveLength(1);
      expect(await status()).toMatchObject({ status: 'PAID' });
    });

    it('frees the income recurrence of a movement that is gone', async () => {
      await createTestRecurrence(prisma, {
        userId,
        type: TransactionType.INCOME,
        amount: '3000.00',
        startDate: new Date('2026-05-08T12:00:00.000Z'),
      });
      await sync([movementData('a', { amount: '3000.00' })]);
      expect(await prisma.recurrenceExecution.count()).toBe(1);

      await sync([], 12);
      await sync([], 13);

      expect(await prisma.recurrenceExecution.count()).toBe(0);
      expect(await mine()).toEqual([]);
    });

    it('keeps a manual entry when its movement is gone', async () => {
      const manual = await createTestTransaction(prisma, {
        userId,
        amount: '100.00',
        occurredAt: new Date('2027-01-10T12:00:00.000Z'),
      });
      await sync([movementData('a')]);

      await sync([], 12);
      await sync([], 13);

      expect((await mine()).map((entry) => entry.id)).toEqual([manual.id]);
      expect(await movement('a')).toMatchObject({ transactionId: null, outcome: null });
    });
  });
});
