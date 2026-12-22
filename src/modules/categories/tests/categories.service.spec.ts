import { ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { Test, TestingModule } from '@nestjs/testing';

import { CategoriesService } from '../categories.service';
import { CategoryEntity } from '../entities/category.entity';
import {
  CATEGORIES_REPOSITORY,
  CategoryRepository,
} from '../interfaces/category-repository.interface';
import { CategoryValidator } from '../validators/category.validator';

describe('CategoriesService', () => {
  let service: CategoriesService;
  let repository: jest.Mocked<CategoryRepository>;

  const category = new CategoryEntity(
    '6d7f1e72-6b30-49d2-bbb0-5e2dbf0e5b67',
    '2e3c3c78-26dc-4a97-8c6c-cc3b8f4e8f4c',
    'Alimentacao',
    TransactionType.EXPENSE,
    new Date('2026-07-03T00:00:00.000Z'),
    new Date('2026-07-03T00:00:00.000Z'),
    null,
  );

  beforeEach(async () => {
    repository = {
      findManyByUserId: jest.fn(),
      findByTypeIncludingDeleted: jest.fn(),
      findActiveById: jest.fn(),
      create: jest.fn(),
      restore: jest.fn(),
      rename: jest.fn(),
      countUsage: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoriesService,
        CategoryValidator,
        {
          provide: CATEGORIES_REPOSITORY,
          useValue: repository,
        },
      ],
    }).compile();

    service = module.get(CategoriesService);
  });

  it('should list categories for the authenticated user', async () => {
    repository.findManyByUserId.mockResolvedValue([category]);

    const response = await service.listByUser(category.userId);

    expect(repository.findManyByUserId).toHaveBeenCalledWith(category.userId);
    expect(response).toEqual([
      {
        id: category.id,
        name: category.name,
        type: category.type,
        createdAt: '2026-07-03T00:00:00.000Z',
        updatedAt: '2026-07-03T00:00:00.000Z',
      },
    ]);
  });

  it('should return an empty list when the user has no active categories', async () => {
    repository.findManyByUserId.mockResolvedValue([]);

    await expect(service.listByUser(category.userId)).resolves.toEqual([]);
  });

  describe('write operations', () => {
    const { userId } = category;
    const type = TransactionType.EXPENSE;
    const deletedAt = new Date('2026-08-01T00:00:00.000Z');
    const build = (
      id: string,
      name: string,
      overrides: { deletedAt?: Date; type?: TransactionType } = {},
    ) =>
      new CategoryEntity(
        id,
        userId,
        name,
        overrides.type ?? type,
        category.createdAt,
        category.updatedAt,
        overrides.deletedAt ?? null,
      );
    const unused = { transactions: 0, recurrences: 0, payables: 0, budgets: 0 };

    it('creates a category with a new name', async () => {
      repository.findByTypeIncludingDeleted.mockResolvedValue([category]);
      repository.create.mockResolvedValue(build('new', 'Mercado'));

      await expect(service.create(userId, { name: 'Mercado', type })).resolves.toMatchObject({
        id: 'new',
        name: 'Mercado',
      });
      expect(repository.create).toHaveBeenCalledWith({ userId, name: 'Mercado', type });
    });

    it('rejects a name equivalent to an active category', async () => {
      repository.findByTypeIncludingDeleted.mockResolvedValue([category]);

      await expect(service.create(userId, { name: 'alimentação', type })).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('restores a deleted category instead of creating', async () => {
      const deleted = build('deleted', 'Mercado', { deletedAt });
      repository.findByTypeIncludingDeleted.mockResolvedValue([deleted]);
      repository.restore.mockResolvedValue(build('deleted', 'mercado'));

      await service.create(userId, { name: 'mercado', type });

      expect(repository.restore).toHaveBeenCalledWith(deleted, 'mercado');
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('prefers the deleted category with the exact name', async () => {
      const similar = build('similar', 'mercado', { deletedAt });
      const exact = build('exact', 'Mercado', { deletedAt });
      repository.findByTypeIncludingDeleted.mockResolvedValue([similar, exact]);
      repository.restore.mockResolvedValue(build('exact', 'Mercado'));

      await service.create(userId, { name: 'Mercado', type });

      expect(repository.restore).toHaveBeenCalledWith(exact, 'Mercado');
    });

    it('allows changing only the spelling of the same category', async () => {
      repository.findActiveById.mockResolvedValue(category);
      repository.findByTypeIncludingDeleted.mockResolvedValue([category]);
      repository.rename.mockResolvedValue(build(category.id, 'Alimentação'));

      await service.rename(userId, category.id, { name: 'Alimentação' });

      expect(repository.rename).toHaveBeenCalledWith(category, 'Alimentação');
    });

    it('rejects renaming to a name used by another active category', async () => {
      repository.findActiveById.mockResolvedValue(category);
      repository.findByTypeIncludingDeleted.mockResolvedValue([category, build('m', 'Mercado')]);

      await expect(service.rename(userId, category.id, { name: 'MERCADO' })).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(repository.rename).not.toHaveBeenCalled();
    });

    it('requires a replacement when in use', async () => {
      repository.findActiveById.mockResolvedValue(category);
      repository.countUsage.mockResolvedValue({ ...unused, transactions: 1 });

      await expect(service.remove(userId, category.id)).rejects.toBeInstanceOf(ConflictException);
      expect(repository.remove).not.toHaveBeenCalled();
    });

    it('removes without replacement when only budgets exist', async () => {
      repository.findActiveById.mockResolvedValue(category);
      repository.countUsage.mockResolvedValue({ ...unused, budgets: 1 });

      await service.remove(userId, category.id);

      expect(repository.remove).toHaveBeenCalledWith(userId, category.id, undefined);
    });

    it('moves the entries to a valid replacement', async () => {
      repository.findActiveById
        .mockResolvedValueOnce(category)
        .mockResolvedValueOnce(build('other', 'Mercado'));

      await service.remove(userId, category.id, 'other');

      expect(repository.remove).toHaveBeenCalledWith(userId, category.id, 'other');
    });

    it.each([
      ['the same category', category.id, category],
      ['another type', 'income', build('income', 'Salario', { type: TransactionType.INCOME })],
      ['not found', 'missing', null],
    ])('rejects replacement: %s', async (_case, replacementId, replacement) => {
      repository.findActiveById.mockResolvedValueOnce(category).mockResolvedValueOnce(replacement);

      await expect(service.remove(userId, category.id, replacementId)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      expect(repository.remove).not.toHaveBeenCalled();
    });

    it('returns 404 for a category from another user', async () => {
      repository.findActiveById.mockResolvedValue(null);

      await expect(service.rename(userId, 'x', { name: 'Casa' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(service.getUsage(userId, 'x')).rejects.toBeInstanceOf(NotFoundException);
      await expect(service.remove(userId, 'x')).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
