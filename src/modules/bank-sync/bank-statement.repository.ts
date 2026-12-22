import { Injectable } from '@nestjs/common';
import { BankAccount, BankConnection, BankMovement, BankSync, Prisma } from '@prisma/client';

import { PaginatedResult, PaginationOptions } from '../../common/interfaces/pagination.interface';
import { buildPaginationMeta, normalizePagination } from '../../common/utils/pagination.util';
import { PrismaService } from '../../database/prisma.service';

const DETAILS = {
  account: { select: { name: true } },
  transaction: { select: { categoryId: true, category: { select: { name: true } } } },
} satisfies Prisma.BankMovementInclude;

/** Mesma regra de `countsOn`: no cartão, vale a data da fatura. */
const countsIn = (period: Prisma.DateTimeFilter): Prisma.BankMovementWhereInput => ({
  OR: [{ billDate: period }, { billDate: null, occurredAt: period }],
});

export type MovementDetails = Prisma.BankMovementGetPayload<{ include: typeof DETAILS }>;

/** Leitura do extrato. Bancos que saíram da configuração ficam guardados, mas não aparecem. */
@Injectable()
export class BankStatementRepository {
  constructor(private readonly prisma: PrismaService) {}

  findSync(userId: string): Promise<BankSync | null> {
    return this.prisma.bankSync.findUnique({ where: { userId } });
  }

  findConnections(
    userId: string,
    itemIds: string[],
  ): Promise<(BankConnection & { accounts: BankAccount[] })[]> {
    return this.prisma.bankConnection.findMany({
      where: { userId, itemId: { in: itemIds } },
      include: { accounts: { orderBy: [{ type: 'asc' }, { name: 'asc' }] } },
      orderBy: { createdAt: 'asc' },
    });
  }

  findAccount(
    userId: string,
    itemIds: string[],
    accountId: string,
  ): Promise<{ id: string } | null> {
    return this.prisma.bankAccount.findFirst({
      where: { id: accountId, connection: { userId, itemId: { in: itemIds } } },
      select: { id: true },
    });
  }

  findPending(userId: string, itemIds: string[]): Promise<MovementDetails[]> {
    return this.prisma.bankMovement.findMany({
      where: {
        needsReview: true,
        removedAt: null,
        account: { connection: { userId, itemId: { in: itemIds } } },
      },
      include: DETAILS,
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
  }

  /** Parcelas a vencer, das que contam ou ainda vão ser avaliadas. */
  findFutureInstallments(
    userId: string,
    itemIds: string[],
    after: Date,
  ): Promise<Pick<BankMovement, 'occurredAt' | 'billDate' | 'amount'>[]> {
    return this.prisma.bankMovement.findMany({
      where: {
        account: { connection: { userId, itemId: { in: itemIds } } },
        removedAt: null,
        totalInstallments: { not: null },
        amount: { lt: 0 },
        AND: [
          countsIn({ gt: after }),
          { OR: [{ outcome: null }, { outcome: { not: 'IGNORED' } }] },
        ],
      },
      select: { occurredAt: true, billDate: true, amount: true },
    });
  }

  async findMovements(
    accountId: string,
    period: { gte: Date; lt: Date },
    options: PaginationOptions,
  ): Promise<PaginatedResult<MovementDetails>> {
    const pagination = normalizePagination(options);
    const where = { accountId, removedAt: null, ...countsIn(period) };
    const [items, totalItems] = await this.prisma.$transaction([
      this.prisma.bankMovement.findMany({
        where,
        include: DETAILS,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: pagination.skip,
        take: pagination.take,
      }),
      this.prisma.bankMovement.count({ where }),
    ]);

    return { items, meta: buildPaginationMeta(totalItems, pagination) };
  }
}
