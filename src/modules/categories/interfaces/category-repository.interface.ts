import { TransactionType } from '@prisma/client';

import { CategoryEntity } from '../entities/category.entity';

export const CATEGORIES_REPOSITORY = Symbol('CATEGORIES_REPOSITORY');

export interface CreateCategoryData {
  userId: string;
  name: string;
  type: TransactionType;
}

/** Registros ativos que apontam para a categoria. */
export interface CategoryUsage {
  transactions: number;
  recurrences: number;
  payables: number;
  budgets: number;
}

export interface CategoryRepository {
  findManyByUserId(userId: string): Promise<CategoryEntity[]>;
  findByTypeIncludingDeleted(userId: string, type: TransactionType): Promise<CategoryEntity[]>;
  findActiveById(userId: string, categoryId: string): Promise<CategoryEntity | null>;
  create(data: CreateCategoryData): Promise<CategoryEntity>;
  restore(category: CategoryEntity, name: string): Promise<CategoryEntity>;
  rename(category: CategoryEntity, name: string): Promise<CategoryEntity>;
  countUsage(userId: string, categoryId: string): Promise<CategoryUsage>;
  remove(userId: string, categoryId: string, replacementId?: string): Promise<void>;
}
