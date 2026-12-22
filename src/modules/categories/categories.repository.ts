import { Injectable } from '@nestjs/common';
import { TransactionType } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { CategoryEntity } from './entities/category.entity';
import {
  CategoryRepository,
  CategoryUsage,
  CreateCategoryData,
} from './interfaces/category-repository.interface';
import { CategoryMapper } from './mapper/category.mapper';

@Injectable()
export class CategoriesRepository implements CategoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findManyByUserId(userId: string): Promise<CategoryEntity[]> {
    const categories = await this.prisma.category.findMany({
      where: {
        userId,
        deletedAt: null,
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });

    return categories.map(CategoryMapper.toEntity);
  }

  async findByTypeIncludingDeleted(
    userId: string,
    type: TransactionType,
  ): Promise<CategoryEntity[]> {
    const categories = await this.prisma.category.findMany({ where: { userId, type } });

    return categories.map(CategoryMapper.toEntity);
  }

  async findActiveById(userId: string, categoryId: string): Promise<CategoryEntity | null> {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, userId, deletedAt: null },
    });

    return category ? CategoryMapper.toEntity(category) : null;
  }

  async create(data: CreateCategoryData): Promise<CategoryEntity> {
    const category = await this.prisma.category.create({
      data: { userId: data.userId, name: data.name, type: data.type },
    });

    return CategoryMapper.toEntity(category);
  }

  async restore(category: CategoryEntity, name: string): Promise<CategoryEntity> {
    const restored = await this.prisma.category.update({
      where: { id: category.id },
      data: { name, deletedAt: null },
    });

    return CategoryMapper.toEntity(restored);
  }

  async rename(category: CategoryEntity, name: string): Promise<CategoryEntity> {
    const [, renamed] = await this.prisma.$transaction([
      // O índice único inclui excluídas; a que ocupa o nome já não tem registros ativos.
      this.prisma.category.deleteMany({
        where: {
          userId: category.userId,
          type: category.type,
          name,
          id: { not: category.id },
          deletedAt: { not: null },
        },
      }),
      this.prisma.category.update({ where: { id: category.id }, data: { name } }),
    ]);

    return CategoryMapper.toEntity(renamed);
  }

  async countUsage(userId: string, categoryId: string): Promise<CategoryUsage> {
    const where = { userId, categoryId, deletedAt: null };
    const [transactions, recurrences, payables, budgets] = await Promise.all([
      this.prisma.transaction.count({ where }),
      this.prisma.recurrence.count({ where }),
      this.prisma.payable.count({ where }),
      this.prisma.goal.count({ where }),
    ]);

    return { transactions, recurrences, payables, budgets };
  }

  async remove(userId: string, categoryId: string, replacementId?: string): Promise<void> {
    const deletedAt = new Date();

    await this.prisma.$transaction(async (prisma) => {
      const removed = await prisma.category.updateMany({
        where: { id: categoryId, userId, deletedAt: null },
        data: { deletedAt },
      });

      if (!removed.count) {
        return;
      }

      if (replacementId) {
        // Inclui os excluídos, para nada continuar apontando para a categoria removida.
        const move = { where: { userId, categoryId }, data: { categoryId: replacementId } };

        await prisma.transaction.updateMany(move);
        await prisma.recurrence.updateMany(move);
        await prisma.payable.updateMany(move);
        await prisma.bankRule.updateMany(move);
        await prisma.bankCategoryLink.updateMany(move);
      }

      await prisma.goal.updateMany({
        where: { userId, categoryId, deletedAt: null },
        data: { deletedAt },
      });
    });
  }
}
