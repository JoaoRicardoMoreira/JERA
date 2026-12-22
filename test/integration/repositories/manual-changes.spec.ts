import { TransactionType } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { EntriesRepository } from '../../../src/modules/bank-sync/entries/entries.repository';
import { undoEntry } from '../../../src/modules/bank-sync/entries/entry-links';
import { CategoriesRepository } from '../../../src/modules/categories/categories.repository';
import { PayablesService } from '../../../src/modules/payables/payables.service';
import { RecurrencesRepository } from '../../../src/modules/recurrences/recurrences.repository';
import { TransactionsRepository } from '../../../src/modules/transactions/transactions.repository';
import { createTestBank, createTestPayable } from '../helpers/bank';
import {
  cleanupDatabase,
  createPrismaService,
  createTestCategory,
  createTestRecurrence,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

describeWithTestDatabase('Manual changes alongside bank entries', () => {
  let prisma: PrismaService;
  let entries: EntriesRepository;
  let payables: PayablesService;
  let transactions: TransactionsRepository;
  let userId: string;
  let bank: Awaited<ReturnType<typeof createTestBank>>;

  beforeAll(async () => {
    prisma = await createPrismaService();
    entries = new EntriesRepository(prisma);
    payables = new PayablesService(prisma);
    transactions = new TransactionsRepository(prisma);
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

  const active = () => prisma.transaction.findMany({ where: { userId, deletedAt: null } });
  const movement = (pluggyId: string) =>
    prisma.bankMovement.findFirstOrThrow({ where: { pluggyId } });
  const processIncome = (recurrenceId: string) =>
    new RecurrencesRepository(prisma).processDueRecurrences({
      userId,
      month: 1,
      year: 2027,
      processedAt: new Date(),
      recurrences: [
        {
          id: recurrenceId,
          categoryId: null,
          amount: '3000.00',
          type: 'INCOME' as never,
          description: 'Salário',
          occurredAt: new Date('2027-01-08T00:00:00.000Z'),
        },
      ],
    });

  it('links the imported entry when a bill is paid by hand', async () => {
    const category = await createTestCategory(prisma, userId);
    await bank.add('a', { isPersonTransfer: true });
    await entries.apply(userId);
    const [entry] = await active();
    // A conta foi cadastrada depois que o banco trouxe o pagamento.
    const bill = await createTestPayable(prisma, userId, { categoryId: category.id });

    const paid = await payables.markPaid(userId, bill.id);
    await entries.apply(userId);

    expect(paid).toMatchObject({ status: 'PAID', transactionId: entry.id });
    expect(await active()).toEqual([
      expect.objectContaining({
        id: entry.id,
        categoryId: category.id,
        description: 'Conta Exemplo',
      }),
    ]);
    expect(await movement('a')).toMatchObject({ needsReview: false, transactionId: entry.id });
  });

  it('links the paid bill when the bank brings the payment later', async () => {
    const bill = await createTestPayable(prisma, userId);
    const { transactionId } = await payables.markPaid(userId, bill.id);
    await bank.add('a', { occurredAt: new Date('2027-01-08T15:00:00.000Z') });

    await entries.apply(userId);

    expect((await active()).map(({ id }) => id)).toEqual([transactionId]);
    expect(await movement('a')).toMatchObject({ reason: 'LINKED', transactionId });
  });

  it.each([
    ['another amount', { amount: '-99.00' }],
    ['a distant date', { occurredAt: new Date('2027-01-25T15:00:00.000Z') }],
    ['money in', { amount: '100.00' }],
  ])('still creates the entry when the bank only brought %s', async (_name, overrides) => {
    await bank.add('a', overrides);
    await entries.apply(userId);
    const bill = await createTestPayable(prisma, userId);

    await payables.markPaid(userId, bill.id);

    expect(await active()).toHaveLength(2);
  });

  it('keeps the entry of a bill paid by hand when the bank movement disappears', async () => {
    await bank.add('a');
    await entries.apply(userId);
    const bill = await createTestPayable(prisma, userId);
    const { transactionId } = await payables.markPaid(userId, bill.id);

    await prisma.$transaction(async (tx) => undoEntry(tx, (await movement('a')).id));
    await prisma.bankMovement.updateMany({ data: { removedAt: new Date() } });
    await bank.add('returned');
    await entries.apply(userId);

    expect((await active()).map(({ id }) => id)).toEqual([transactionId]);
    expect(await movement('returned')).toMatchObject({ reason: 'LINKED', transactionId });
  });

  it('keeps the entry of income processed by hand when the bank movement disappears', async () => {
    const salary = await createTestRecurrence(prisma, { userId, type: TransactionType.INCOME });
    await bank.add('a', { amount: '3000.00' });
    await entries.apply(userId);
    await processIncome(salary.id);

    await prisma.$transaction(async (tx) => undoEntry(tx, (await movement('a')).id));

    expect(await active()).toHaveLength(1);
  });

  it('finds the card purchase by its own date when the bill is paid by hand', async () => {
    await bank.add('a', {
      accountId: bank.card.id,
      billDate: new Date('2027-02-04T12:00:00.000Z'),
    });
    await entries.apply(userId);
    const [entry] = await active();
    const bill = await createTestPayable(prisma, userId);

    expect((await payables.markPaid(userId, bill.id)).transactionId).toBe(entry.id);
    expect(await active()).toHaveLength(1);
  });

  it('uses each imported entry for one bill only, the nearest first', async () => {
    await bank.add('far', { occurredAt: new Date('2027-01-08T15:00:00.000Z') });
    await bank.add('near', { occurredAt: new Date('2027-01-12T15:00:00.000Z') });
    await entries.apply(userId);
    const near = (await movement('near')).transactionId;
    const far = (await movement('far')).transactionId;
    const pay = async () =>
      (await payables.markPaid(userId, (await createTestPayable(prisma, userId)).id)).transactionId;

    expect([await pay(), await pay()]).toEqual([near, far]);
    expect([near, far]).not.toContain(await pay());
  });

  it('keeps an edited description and category when the bill is paid', async () => {
    await bank.add('a');
    await entries.apply(userId);
    const [entry] = await active();
    await transactions.update(userId, entry.id, {
      categoryId: null,
      amount: '100.00',
      description: 'Meu texto',
      occurredAt: entry.occurredAt,
    });
    const bill = await createTestPayable(prisma, userId);

    await payables.markPaid(userId, bill.id);

    expect(await active()).toEqual([
      expect.objectContaining({ id: entry.id, description: 'Meu texto', categoryId: null }),
    ]);
  });

  it('links the imported income when the month is processed', async () => {
    await bank.add('a', { amount: '3000.00' });
    await entries.apply(userId);
    const [entry] = await active();
    const recurrence = await createTestRecurrence(prisma, {
      userId,
      type: TransactionType.INCOME,
      amount: '3000.00',
    });

    const result = await processIncome(recurrence.id);

    expect(result).toMatchObject({ processedCount: 1, createdTransactionIds: [] });
    expect((await active()).map(({ id }) => id)).toEqual([entry.id]);
    expect(await prisma.recurrenceExecution.findFirst()).toMatchObject({
      transactionId: entry.id,
    });
  });

  it('links processed income when the bank brings it up to 5 days away', async () => {
    const recurrence = await createTestRecurrence(prisma, {
      userId,
      type: TransactionType.INCOME,
      amount: '3000.00',
    });
    await processIncome(recurrence.id);
    await bank.add('a', { amount: '3000.00', occurredAt: new Date('2027-01-04T15:00:00.000Z') });

    await entries.apply(userId);

    expect(await active()).toHaveLength(1);
    expect(await movement('a')).toMatchObject({ reason: 'LINKED', createdEntry: false });
  });

  it('stops a deleted imported entry from coming back, and frees its bill', async () => {
    const bill = await createTestPayable(prisma, userId);
    await bank.add('a');
    await entries.apply(userId);
    const [entry] = await active();

    await expect(transactions.softDelete(userId, entry.id)).resolves.toBe(true);
    await entries.apply(userId);

    expect(await active()).toEqual([]);
    expect(await movement('a')).toMatchObject({
      outcome: 'IGNORED',
      needsReview: false,
      decidedByUser: true,
      transactionId: null,
    });
    expect((await prisma.payable.findUnique({ where: { id: bill.id } }))?.status).toBe('PENDING');
  });

  it("does not touch another user's entry", async () => {
    await bank.add('a');
    await entries.apply(userId);
    const [entry] = await active();
    const other = (await createTestUser(prisma)).id;

    await expect(transactions.softDelete(other, entry.id)).resolves.toBe(false);

    expect(await active()).toHaveLength(1);
    expect(await movement('a')).toMatchObject({ outcome: 'COUNTED' });
  });

  it('treats an edited entry as confirmed', async () => {
    await bank.add('a', { isPersonTransfer: true });
    await entries.apply(userId);
    const [entry] = await active();
    const category = await createTestCategory(prisma, userId);

    await transactions.update(userId, entry.id, {
      categoryId: category.id,
      amount: '100.00',
      description: 'Presente',
      occurredAt: entry.occurredAt,
    });

    expect(await movement('a')).toMatchObject({
      outcome: 'COUNTED',
      needsReview: false,
      decidedByUser: true,
    });
  });

  it('moves what was learned when a category is replaced', async () => {
    const old = await createTestCategory(prisma, userId);
    const replacement = await createTestCategory(prisma, userId);
    await prisma.bankCategoryLink.create({ data: { userId, key: 'SAUDE', categoryId: old.id } });
    await prisma.bankRule.create({
      data: {
        userId,
        merchantKey: 'loja exemplo',
        direction: 'OUT',
        action: 'COUNT',
        categoryId: old.id,
      },
    });
    await new CategoriesRepository(prisma).remove(userId, old.id, replacement.id);
    await bank.add('learned');
    await bank.add('suggested', {
      amount: '-5.00',
      description: 'Outra Loja',
      pluggyCategory: 'Pharmacy',
    });

    await entries.apply(userId);

    expect((await active()).map(({ categoryId }) => categoryId)).toEqual([
      replacement.id,
      replacement.id,
    ]);
  });
});
