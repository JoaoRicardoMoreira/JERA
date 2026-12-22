import { TransactionType as PrismaTransactionType } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { TransactionType } from '../../../src/modules/transactions/entities/transaction-type.enum';
import { TransactionsRepository } from '../../../src/modules/transactions/transactions.repository';
import {
  cleanupDatabase,
  createPrismaService,
  createTestCategory,
  createTestTransaction,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

describeWithTestDatabase('TransactionsRepository integration', () => {
  let prisma: PrismaService;
  let repository: TransactionsRepository;

  beforeAll(async () => {
    prisma = await createPrismaService();
    repository = new TransactionsRepository(prisma);
  });

  afterEach(async () => {
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('creates and lists history only for the requested user and active records', async () => {
    const user = await createTestUser(prisma, 'transactions-owner');
    const otherUser = await createTestUser(prisma, 'transactions-other');
    const category = await createTestCategory(prisma, user.id, PrismaTransactionType.EXPENSE);
    await createTestTransaction(prisma, {
      userId: otherUser.id,
      type: PrismaTransactionType.EXPENSE,
      occurredAt: new Date(Date.UTC(2026, 6, 12)),
    });
    await createTestTransaction(prisma, {
      userId: user.id,
      categoryId: category.id,
      type: PrismaTransactionType.EXPENSE,
      deletedAt: new Date(),
      occurredAt: new Date(Date.UTC(2026, 6, 11)),
    });

    const created = await repository.create({
      userId: user.id,
      categoryId: category.id,
      amount: '42.50',
      type: TransactionType.EXPENSE,
      description: 'Market',
      occurredAt: new Date(Date.UTC(2026, 6, 10)),
    });
    const history = await repository.findHistory({
      userId: user.id,
      month: 7,
      year: 2026,
      type: TransactionType.EXPENSE,
    });

    expect(created).toMatchObject({
      userId: user.id,
      categoryId: category.id,
      amount: '42.50',
      type: TransactionType.EXPENSE,
    });
    expect(history.items).toHaveLength(1);
    expect(history.items[0].id).toBe(created.id);
    expect(history.meta.totalItems).toBe(1);
  });

  it('soft deletes only a transaction owned by the requested user', async () => {
    const user = await createTestUser(prisma, 'transactions-delete-owner');
    const otherUser = await createTestUser(prisma, 'transactions-delete-other');
    const transaction = await createTestTransaction(prisma, {
      userId: user.id,
      type: PrismaTransactionType.INCOME,
    });

    await expect(repository.softDelete(otherUser.id, transaction.id)).resolves.toBe(false);
    await expect(repository.softDelete(user.id, transaction.id)).resolves.toBe(true);
    await expect(repository.softDelete(user.id, transaction.id)).resolves.toBe(false);
  });

  describe('month queries', () => {
    const type = PrismaTransactionType.EXPENSE;
    const month = { month: 7, year: 2026, type: TransactionType.EXPENSE };

    it('searches ignoring case and accents and treats symbols literally', async () => {
      const user = await createTestUser(prisma, 'transactions-search');
      for (const description of ['Farmácia São João', 'Desconto 99%', 'Corrida 99', undefined]) {
        await createTestTransaction(prisma, { userId: user.id, type, description });
      }
      const search = async (term: string) => {
        const { items } = await repository.findHistory({
          ...month,
          userId: user.id,
          search: term,
        });

        return items.map((item) => item.description);
      };

      await expect(search('farmacia  SAO')).resolves.toEqual(['Farmácia São João']);
      await expect(search('99%')).resolves.toEqual(['Desconto 99%']);
      await expect(search('nada')).resolves.toEqual([]);
    });

    it('filters by category and by missing category', async () => {
      const user = await createTestUser(prisma, 'transactions-category');
      const category = await createTestCategory(prisma, user.id, type);
      const categorized = await createTestTransaction(prisma, {
        userId: user.id,
        type,
        categoryId: category.id,
      });
      const uncategorized = await createTestTransaction(prisma, { userId: user.id, type });
      const ids = async (categoryId?: string | null) =>
        (await repository.findByPeriod({ ...month, userId: user.id, categoryId })).map(
          (item) => item.id,
        );

      await expect(ids(category.id)).resolves.toEqual([categorized.id]);
      await expect(ids(null)).resolves.toEqual([uncategorized.id]);
      await expect(ids()).resolves.toHaveLength(2);
    });

    it('counts and pages over the filtered set', async () => {
      const user = await createTestUser(prisma, 'transactions-pages');
      for (const description of ['Uber 1', 'Uber 2', 'Uber 3', 'Mercado']) {
        await createTestTransaction(prisma, { userId: user.id, type, description });
      }

      const page = await repository.findHistory({
        ...month,
        userId: user.id,
        search: 'uber',
        page: 2,
        limit: 2,
      });

      expect(page.items).toHaveLength(1);
      expect(page.meta).toMatchObject({ totalItems: 3, totalPages: 2 });
    });

    it('sums the whole month by category', async () => {
      const user = await createTestUser(prisma, 'transactions-totals');
      const category = await createTestCategory(prisma, user.id, type);
      await prisma.transaction.createMany({
        data: Array.from({ length: 120 }, () => ({
          userId: user.id,
          categoryId: category.id,
          amount: '1.00',
          type,
          occurredAt: new Date(Date.UTC(2026, 6, 10)),
        })),
      });
      await createTestTransaction(prisma, { userId: user.id, type, amount: '50.00' });
      await createTestTransaction(prisma, { userId: user.id, type, deletedAt: new Date() });
      await createTestTransaction(prisma, {
        userId: user.id,
        type,
        occurredAt: new Date(Date.UTC(2026, 7, 1)),
      });

      await expect(repository.sumByCategory({ ...month, userId: user.id })).resolves.toEqual([
        { categoryId: category.id, categoryName: category.name, total: '120.00', count: 120 },
        { categoryId: null, categoryName: null, total: '50.00', count: 1 },
      ]);
    });
  });
});
