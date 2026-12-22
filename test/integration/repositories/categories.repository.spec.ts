import { TransactionType } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { CategoriesRepository } from '../../../src/modules/categories/categories.repository';
import {
  cleanupDatabase,
  createPrismaService,
  createTestCategory,
  createTestGoal,
  createTestRecurrence,
  createTestTransaction,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

describeWithTestDatabase('CategoriesRepository integration', () => {
  let prisma: PrismaService;
  let repository: CategoriesRepository;

  beforeAll(async () => {
    prisma = await createPrismaService();
    repository = new CategoriesRepository(prisma);
  });

  afterEach(async () => {
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('returns only active categories for the requested user', async () => {
    const user = await createTestUser(prisma, 'categories-owner');
    const otherUser = await createTestUser(prisma, 'categories-other');
    const activeCategory = await createTestCategory(prisma, user.id, TransactionType.EXPENSE);
    const deletedCategory = await createTestCategory(prisma, user.id, TransactionType.INCOME);
    await createTestCategory(prisma, otherUser.id, TransactionType.EXPENSE);
    await prisma.category.update({
      where: { id: deletedCategory.id },
      data: { deletedAt: new Date() },
    });

    const categories = await repository.findManyByUserId(user.id);

    expect(categories).toHaveLength(1);
    expect(categories[0]).toMatchObject({
      id: activeCategory.id,
      userId: user.id,
    });
  });

  describe('write operations', () => {
    async function createCategoryInUse() {
      const user = await createTestUser(prisma, 'categories-write');
      const current = await createTestCategory(prisma, user.id);
      const replacement = await createTestCategory(prisma, user.id);
      await createTestTransaction(prisma, { userId: user.id, categoryId: current.id });
      await createTestTransaction(prisma, {
        userId: user.id,
        categoryId: current.id,
        deletedAt: new Date(),
      });
      await createTestRecurrence(prisma, { userId: user.id, categoryId: current.id });
      await prisma.payable.create({
        data: {
          userId: user.id,
          categoryId: current.id,
          description: 'Conta de luz',
          amount: '90.00',
          competenceMonth: 7,
          competenceYear: 2026,
          dueDate: new Date(Date.UTC(2026, 6, 10)),
        },
      });
      await createTestGoal(prisma, { userId: user.id, categoryId: current.id });
      await createTestGoal(prisma, { userId: user.id, categoryId: replacement.id });

      return { user, current, replacement };
    }

    it('moves references to the replacement and removes budgets', async () => {
      const { user, current, replacement } = await createCategoryInUse();

      await expect(repository.countUsage(user.id, current.id)).resolves.toEqual({
        transactions: 1,
        recurrences: 1,
        payables: 1,
        budgets: 1,
      });

      await repository.remove(user.id, current.id, replacement.id);

      const moved = { where: { categoryId: replacement.id } };
      expect(await prisma.transaction.count(moved)).toBe(2);
      expect(await prisma.recurrence.count(moved)).toBe(1);
      expect(await prisma.payable.count(moved)).toBe(1);
      expect(
        await prisma.goal.count({ where: { categoryId: current.id, deletedAt: null } }),
      ).toBe(0);
      expect(
        await prisma.goal.count({ where: { categoryId: replacement.id, deletedAt: null } }),
      ).toBe(1);
      await expect(repository.findActiveById(user.id, current.id)).resolves.toBeNull();
    });

    it('does not touch data from another user', async () => {
      const { user, current, replacement } = await createCategoryInUse();
      const otherUser = await createTestUser(prisma, 'categories-write-other');

      await repository.remove(otherUser.id, current.id, replacement.id);

      await expect(repository.findActiveById(user.id, current.id)).resolves.not.toBeNull();
      expect(
        await prisma.transaction.count({ where: { categoryId: current.id, deletedAt: null } }),
      ).toBe(1);
      expect(
        await prisma.goal.count({ where: { categoryId: current.id, deletedAt: null } }),
      ).toBe(1);
    });

    it('renames to the name of a deleted category', async () => {
      const user = await createTestUser(prisma, 'categories-rename');
      const type = TransactionType.EXPENSE;
      const market = await repository.create({ userId: user.id, name: 'Mercado', type });
      const shopping = await repository.create({ userId: user.id, name: 'Compras', type });
      await repository.remove(user.id, market.id);

      await expect(repository.rename(shopping, 'Mercado')).resolves.toMatchObject({
        id: shopping.id,
        name: 'Mercado',
      });
    });

    it('restores a deleted category keeping its id', async () => {
      const user = await createTestUser(prisma, 'categories-restore');
      const type = TransactionType.EXPENSE;
      const created = await repository.create({ userId: user.id, name: 'mercado', type });
      await repository.remove(user.id, created.id);
      const [deleted] = await repository.findByTypeIncludingDeleted(user.id, type);

      expect(deleted.deletedAt).not.toBeNull();
      await expect(repository.restore(deleted, 'Mercado')).resolves.toMatchObject({
        id: created.id,
        name: 'Mercado',
        deletedAt: null,
      });
    });
  });
});
