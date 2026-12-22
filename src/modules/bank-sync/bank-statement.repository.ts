import { Injectable } from '@nestjs/common';
import { BankAccount, BankConnection, BankMovement, BankSync } from '@prisma/client';

import { PaginatedResult, PaginationOptions } from '../../common/interfaces/pagination.interface';
import { buildPaginationMeta, normalizePagination } from '../../common/utils/pagination.util';
import { PrismaService } from '../../database/prisma.service';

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

  /** Parcelas a vencer, das que contam ou ainda vão ser avaliadas. */
  findFutureInstallments(
    userId: string,
    itemIds: string[],
    after: Date,
  ): Promise<Pick<BankMovement, 'occurredAt' | 'amount'>[]> {
    return this.prisma.bankMovement.findMany({
      where: {
        account: { connection: { userId, itemId: { in: itemIds } } },
        removedAt: null,
        totalInstallments: { not: null },
        occurredAt: { gt: after },
        amount: { lt: 0 },
        OR: [{ outcome: null }, { outcome: { not: 'IGNORED' } }],
      },
      select: { occurredAt: true, amount: true },
    });
  }

  async findMovements(
    accountId: string,
    period: { gte: Date; lt: Date },
    options: PaginationOptions,
  ): Promise<PaginatedResult<BankMovement>> {
    const pagination = normalizePagination(options);
    const where = { accountId, occurredAt: period, removedAt: null };
    const [items, totalItems] = await this.prisma.$transaction([
      this.prisma.bankMovement.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: pagination.skip,
        take: pagination.take,
      }),
      this.prisma.bankMovement.count({ where }),
    ]);

    return { items, meta: buildPaginationMeta(totalItems, pagination) };
  }
}
