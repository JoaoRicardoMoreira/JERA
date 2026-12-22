import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PaginatedResult } from '../../common/interfaces/pagination.interface';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { CreateIncomeDto } from './dto/create-income.dto';
import { TransactionGroupDto } from './dto/transaction-group.dto';
import { NO_ACCOUNT, NO_CATEGORY, TransactionQueryDto } from './dto/transaction-query.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';
import { TransactionTotalsDto } from './dto/transaction-totals.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { TransactionEntity } from './entities/transaction.entity';
import { TransactionType } from './entities/transaction-type.enum';
import {
  TRANSACTIONS_REPOSITORY,
  TransactionPeriodFilter,
  TransactionRepository,
} from './interfaces/transaction-repository.interface';
import {
  ImportTransactionInput,
  TransactionExportQuery,
  TransactionService,
} from './interfaces/transaction-service.interface';
import { TransactionMapper } from './mapper/transaction.mapper';
import { groupByMerchant } from './transaction-groups';
import { ImportTransactionData, TransactionExportFilter } from './transactions.repository';
import { TransactionValidator } from './validators/transaction.validator';

interface TransactionCsvRepository {
  createMany(data: ImportTransactionData[]): Promise<number>;
  findForExport(filter: TransactionExportFilter): Promise<TransactionEntity[]>;
}

@Injectable()
export class TransactionsService implements TransactionService {
  constructor(
    @Inject(TRANSACTIONS_REPOSITORY)
    private readonly transactionsRepository: TransactionRepository & TransactionCsvRepository,
    private readonly transactionValidator: TransactionValidator,
  ) {}

  async createExpense(userId: string, dto: CreateExpenseDto): Promise<TransactionResponseDto> {
    return this.createTransaction(userId, dto, TransactionType.EXPENSE);
  }

  async createIncome(userId: string, dto: CreateIncomeDto): Promise<TransactionResponseDto> {
    return this.createTransaction(userId, dto, TransactionType.INCOME);
  }

  async getHistory(
    userId: string,
    query: TransactionQueryDto,
  ): Promise<PaginatedResult<TransactionResponseDto>> {
    const result = await this.transactionsRepository.findHistory({
      ...this.buildPeriodFilter(userId, query),
      page: query.page,
      limit: query.limit,
    });

    return {
      items: result.items.map(TransactionMapper.toResponse),
      meta: result.meta,
    };
  }

  async getTotals(userId: string, query: TransactionQueryDto): Promise<TransactionTotalsDto> {
    const categories = await this.transactionsRepository.sumByCategory(
      this.buildPeriodFilter(userId, query),
    );

    return {
      total: categories
        .reduce((sum, category) => sum.plus(category.total), new Prisma.Decimal(0))
        .toFixed(2),
      count: categories.reduce((sum, category) => sum + category.count, 0),
      categories,
    };
  }

  async getGroups(userId: string, query: TransactionQueryDto): Promise<TransactionGroupDto[]> {
    const transactions = await this.transactionsRepository.findByPeriod(
      this.buildPeriodFilter(userId, query),
    );

    return groupByMerchant(transactions.map(TransactionMapper.toResponse));
  }

  async updateTransaction(
    userId: string,
    transactionId: string,
    dto: UpdateTransactionDto,
  ): Promise<TransactionResponseDto> {
    const existingTransaction = this.transactionValidator.ensureTransactionFound(
      await this.transactionsRepository.findByIdForUser(userId, transactionId),
    );

    if (dto.categoryId) {
      const category = await this.transactionsRepository.findCategoryForUser(
        userId,
        dto.categoryId,
      );

      this.transactionValidator.ensureCategoryMatchesTransactionType(
        category,
        existingTransaction.type,
      );
    }

    const updatedTransaction = this.transactionValidator.ensureTransactionFound(
      await this.transactionsRepository.update(userId, transactionId, {
        categoryId: dto.categoryId ?? null,
        amount: dto.amount,
        description: this.normalizeDescription(dto.description),
        occurredAt: new Date(dto.occurredAt),
      }),
    );

    return TransactionMapper.toResponse(updatedTransaction);
  }

  async getTransactionsForExport(
    userId: string,
    query: TransactionExportQuery,
  ): Promise<TransactionResponseDto[]> {
    const transactions = await this.transactionsRepository.findForExport({
      userId,
      month: query.month,
      year: query.year,
      type: query.type,
    });

    return transactions.map(TransactionMapper.toResponse);
  }

  async importTransactions(userId: string, rows: ImportTransactionInput[]): Promise<number> {
    await this.validateImportRows(userId, rows);

    const data: ImportTransactionData[] = rows.map((row) => ({
      userId,
      categoryId: row.categoryId,
      amount: row.amount,
      type: row.type,
      description: this.normalizeDescription(row.description),
      occurredAt: new Date(row.occurredAt),
    }));

    return this.transactionsRepository.createMany(data);
  }

  async deleteTransaction(userId: string, transactionId: string): Promise<void> {
    const wasDeleted = await this.transactionsRepository.softDelete(userId, transactionId);

    this.transactionValidator.ensureTransactionDeleted(wasDeleted);
  }

  private async createTransaction(
    userId: string,
    dto: CreateExpenseDto | CreateIncomeDto,
    type: TransactionType,
  ): Promise<TransactionResponseDto> {
    const categoryId = dto.categoryId;

    if (categoryId) {
      const category = await this.transactionsRepository.findCategoryForUser(userId, categoryId);

      this.transactionValidator.ensureCategoryMatchesTransactionType(category, type);
    }

    const transaction = await this.transactionsRepository.create({
      userId,
      categoryId,
      amount: dto.amount,
      type,
      description: this.normalizeDescription(dto.description),
      occurredAt: new Date(dto.occurredAt),
    });

    return TransactionMapper.toResponse(transaction);
  }

  private buildPeriodFilter(userId: string, query: TransactionQueryDto): TransactionPeriodFilter {
    return {
      userId,
      month: query.month,
      year: query.year,
      type: query.type,
      search: query.search,
      categoryId: query.categoryId === NO_CATEGORY ? null : query.categoryId,
      accountId: query.accountId === NO_ACCOUNT ? null : query.accountId,
    };
  }

  private normalizeDescription(description?: string): string | undefined {
    const normalized = description?.trim().replace(/\s+/g, ' ');

    return normalized || undefined;
  }

  private async validateImportRows(userId: string, rows: ImportTransactionInput[]): Promise<void> {
    for (const row of rows) {
      if (!row.categoryId) {
        continue;
      }

      const category = await this.transactionsRepository.findCategoryForUser(
        userId,
        row.categoryId,
      );

      this.transactionValidator.ensureCategoryMatchesTransactionType(category, row.type);
    }
  }
}
