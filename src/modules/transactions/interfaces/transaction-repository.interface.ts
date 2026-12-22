import {
  PaginatedResult,
  PaginationOptions,
} from '../../../common/interfaces/pagination.interface';
import { TransactionEntity } from '../entities/transaction.entity';
import { TransactionType } from '../entities/transaction-type.enum';

export const TRANSACTIONS_REPOSITORY = Symbol('TRANSACTIONS_REPOSITORY');

export interface CreateTransactionData {
  userId: string;
  categoryId?: string;
  amount: string;
  type: TransactionType;
  description?: string;
  occurredAt: Date;
}

export interface UpdateTransactionData {
  categoryId: string | null;
  amount: string;
  description?: string;
  occurredAt: Date;
}

export interface TransactionPeriodFilter {
  userId: string;
  month: number;
  year: number;
  type?: TransactionType;
  search?: string;
  /** `null` seleciona os lançamentos sem categoria. */
  categoryId?: string | null;
  /** Conta ou cartão conectado; `null` seleciona os lançados à mão. */
  accountId?: string | null;
}

export interface TransactionHistoryFilter extends TransactionPeriodFilter, PaginationOptions {}

export interface TransactionCategoryTotal {
  categoryId: string | null;
  categoryName: string | null;
  total: string;
  count: number;
}

export interface TransactionCategoryReference {
  id: string;
  type: TransactionType;
}

export interface TransactionRepository {
  create(data: CreateTransactionData): Promise<TransactionEntity>;
  findByIdForUser(userId: string, transactionId: string): Promise<TransactionEntity | null>;
  update(
    userId: string,
    transactionId: string,
    data: UpdateTransactionData,
  ): Promise<TransactionEntity | null>;
  findHistory(filter: TransactionHistoryFilter): Promise<PaginatedResult<TransactionEntity>>;
  findByPeriod(filter: TransactionPeriodFilter): Promise<TransactionEntity[]>;
  sumByCategory(filter: TransactionPeriodFilter): Promise<TransactionCategoryTotal[]>;
  softDelete(userId: string, transactionId: string): Promise<boolean>;
  findCategoryForUser(
    userId: string,
    categoryId: string,
  ): Promise<TransactionCategoryReference | null>;
}
