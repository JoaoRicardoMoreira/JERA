import { Injectable } from '@nestjs/common';
import { Prisma, TransactionType as PrismaTransactionType } from '@prisma/client';

import { PaginatedResult } from '../../common/interfaces/pagination.interface';
import { buildPaginationMeta, normalizePagination } from '../../common/utils/pagination.util';
import { normalizeText } from '../../common/utils/text.util';
import { PrismaService } from '../../database/prisma.service';
import { confirmEntry, lockEntries, rejectEntry } from '../bank-sync/entries/entry-links';
import { TransactionType } from './entities/transaction-type.enum';
import { TransactionEntity } from './entities/transaction.entity';
import {
  CreateTransactionData,
  TransactionCategoryReference,
  TransactionCategoryTotal,
  TransactionHistoryFilter,
  TransactionPeriodFilter,
  TransactionRepository,
  UpdateTransactionData,
} from './interfaces/transaction-repository.interface';
import { TransactionMapper } from './mapper/transaction.mapper';

export interface TransactionExportFilter {
  userId: string;
  month?: number;
  year?: number;
  type?: TransactionType;
}

// As compras de uma fatura têm a mesma data e ficam na ordem em que foram feitas. O id desempata o
// resto, para as páginas não repetirem nem pularem itens.
const MOST_RECENT_FIRST: Prisma.TransactionOrderByWithRelationInput[] = [
  { occurredAt: 'desc' },
  { bankMovement: { occurredAt: 'desc' } },
  { createdAt: 'desc' },
  { id: 'desc' },
];

const LIST_DETAILS = {
  category: { select: { name: true } },
  bankMovement: {
    select: {
      accountId: true,
      occurredAt: true,
      billDate: true,
      purchasedAt: true,
      installmentNumber: true,
      totalInstallments: true,
    },
  },
} satisfies Prisma.TransactionInclude;

export type ImportTransactionData = CreateTransactionData;

export function buildTransactionCreateData(
  data: CreateTransactionData,
): Prisma.TransactionUncheckedCreateInput {
  return {
    userId: data.userId,
    categoryId: data.categoryId,
    amount: new Prisma.Decimal(data.amount),
    type: TransactionMapper.toPrismaType(data.type),
    description: data.description,
    occurredAt: data.occurredAt,
  };
}

@Injectable()
export class TransactionsRepository implements TransactionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateTransactionData): Promise<TransactionEntity> {
    const transaction = await this.prisma.transaction.create({
      data: buildTransactionCreateData(data),
      include: {
        category: {
          select: {
            name: true,
          },
        },
      },
    });

    return TransactionMapper.toEntity(transaction);
  }

  async findByIdForUser(userId: string, transactionId: string): Promise<TransactionEntity | null> {
    const transaction = await this.prisma.transaction.findFirst({
      where: {
        id: transactionId,
        userId,
        deletedAt: null,
      },
      include: {
        category: {
          select: {
            name: true,
          },
        },
      },
    });

    return transaction ? TransactionMapper.toEntity(transaction) : null;
  }

  async update(
    userId: string,
    transactionId: string,
    data: UpdateTransactionData,
  ): Promise<TransactionEntity | null> {
    const transaction = await this.prisma.$transaction(async (prisma) => {
      await lockEntries(prisma, userId);
      const result = await prisma.transaction.updateMany({
        where: {
          id: transactionId,
          userId,
          deletedAt: null,
        },
        data: {
          categoryId: data.categoryId,
          amount: new Prisma.Decimal(data.amount),
          description: data.description,
          occurredAt: data.occurredAt,
        },
      });

      if (!result.count) {
        return null;
      }

      await confirmEntry(prisma, transactionId);

      return prisma.transaction.findUnique({
        where: { id: transactionId },
        include: {
          category: {
            select: {
              name: true,
            },
          },
        },
      });
    });

    return transaction ? TransactionMapper.toEntity(transaction) : null;
  }

  async createMany(data: ImportTransactionData[]): Promise<number> {
    const result = await this.prisma.$transaction(
      data.map((transaction) =>
        this.prisma.transaction.create({
          data: buildTransactionCreateData(transaction),
        }),
      ),
    );

    return result.length;
  }

  async findHistory(filter: TransactionHistoryFilter): Promise<PaginatedResult<TransactionEntity>> {
    const pagination = normalizePagination(filter);
    const where = await this.buildPeriodWhere(filter);

    const [transactions, totalItems] = await this.prisma.$transaction([
      this.prisma.transaction.findMany({
        where,
        include: LIST_DETAILS,
        orderBy: MOST_RECENT_FIRST,
        skip: pagination.skip,
        take: pagination.take,
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return {
      items: transactions.map(TransactionMapper.toEntity),
      meta: buildPaginationMeta(totalItems, pagination),
    };
  }

  async findByPeriod(filter: TransactionPeriodFilter): Promise<TransactionEntity[]> {
    const transactions = await this.prisma.transaction.findMany({
      where: await this.buildPeriodWhere(filter),
      include: LIST_DETAILS,
      orderBy: MOST_RECENT_FIRST,
    });

    return transactions.map(TransactionMapper.toEntity);
  }

  async sumByCategory(filter: TransactionPeriodFilter): Promise<TransactionCategoryTotal[]> {
    const totals = await this.prisma.transaction.groupBy({
      by: ['categoryId'],
      where: await this.buildPeriodWhere(filter),
      _sum: { amount: true },
      _count: true,
      orderBy: { _sum: { amount: 'desc' } },
    });
    const categories = await this.prisma.category.findMany({
      where: {
        userId: filter.userId,
        id: { in: totals.flatMap((total) => total.categoryId ?? []) },
      },
      select: { id: true, name: true },
    });
    const nameById = new Map(categories.map((category) => [category.id, category.name]));

    return totals.map((total) => ({
      categoryId: total.categoryId,
      categoryName: total.categoryId ? (nameById.get(total.categoryId) ?? null) : null,
      total: new Prisma.Decimal(total._sum.amount ?? 0).toFixed(2),
      count: total._count,
    }));
  }

  async findForExport(filter: TransactionExportFilter): Promise<TransactionEntity[]> {
    const where = {
      userId: filter.userId,
      deletedAt: null,
      ...(filter.type ? { type: TransactionMapper.toPrismaType(filter.type) } : {}),
      ...this.buildOptionalPeriodFilter(filter),
    };

    const transactions = await this.prisma.transaction.findMany({
      where,
      include: {
        category: {
          select: {
            name: true,
          },
        },
      },
      orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }],
    });

    return transactions.map(TransactionMapper.toEntity);
  }

  async softDelete(userId: string, transactionId: string): Promise<boolean> {
    return this.prisma.$transaction(async (prisma) => {
      await lockEntries(prisma, userId);
      const result = await prisma.transaction.updateMany({
        where: {
          id: transactionId,
          userId,
          deletedAt: null,
        },
        data: {
          deletedAt: new Date(),
        },
      });

      if (result.count) {
        await rejectEntry(prisma, transactionId);
      }

      return result.count > 0;
    });
  }

  async findCategoryForUser(
    userId: string,
    categoryId: string,
  ): Promise<TransactionCategoryReference | null> {
    const category = await this.prisma.category.findFirst({
      where: {
        id: categoryId,
        userId,
        deletedAt: null,
      },
      select: {
        id: true,
        type: true,
      },
    });

    if (!category) {
      return null;
    }

    return {
      id: category.id,
      type: TransactionMapper.toDomainType(category.type as PrismaTransactionType),
    };
  }

  private async buildPeriodWhere(
    filter: TransactionPeriodFilter,
  ): Promise<Prisma.TransactionWhereInput> {
    const where: Prisma.TransactionWhereInput = {
      userId: filter.userId,
      deletedAt: null,
      occurredAt: {
        gte: new Date(Date.UTC(filter.year, filter.month - 1, 1)),
        lt: new Date(Date.UTC(filter.year, filter.month, 1)),
      },
      ...(filter.type ? { type: TransactionMapper.toPrismaType(filter.type) } : {}),
      ...(filter.categoryId !== undefined ? { categoryId: filter.categoryId } : {}),
      ...(filter.accountId !== undefined
        ? { bankMovement: filter.accountId ? { accountId: filter.accountId } : null }
        : {}),
    };

    if (!filter.search) {
      return where;
    }

    // O banco não ignora acentos sem extensão; o período é de um mês, então a comparação cabe aqui.
    const term = normalizeText(filter.search);
    const candidates = await this.prisma.transaction.findMany({
      where,
      select: { id: true, description: true },
    });

    return {
      ...where,
      id: {
        in: candidates
          .filter(({ description }) => normalizeText(description ?? '').includes(term))
          .map(({ id }) => id),
      },
    };
  }

  private buildOptionalPeriodFilter(filter: TransactionExportFilter): {
    occurredAt?: { gte: Date; lt: Date };
  } {
    if (!filter.month || !filter.year) {
      return {};
    }

    return {
      occurredAt: {
        gte: new Date(Date.UTC(filter.year, filter.month - 1, 1)),
        lt: new Date(Date.UTC(filter.year, filter.month, 1)),
      },
    };
  }
}
