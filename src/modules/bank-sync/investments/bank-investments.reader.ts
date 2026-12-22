import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { normalizeText } from '../../../common/utils/text.util';
import { PrismaService } from '../../../database/prisma.service';
import { BANK_SYNC_SETTINGS, BankSyncSettings } from '../bank-sync.settings';
import { entryDate } from '../entries/entry-links';
import { RESERVE_KIND } from './bank-investment.mapper';
import { ValuedPosition } from './bank-values';

export interface BankPosition extends ValuedPosition {
  id: string;
  connectionId: string;
  kind: string;
  name: string;
  institution: string;
  balance: Prisma.Decimal;
  investedAmount: Prisma.Decimal | null;
  rate: Prisma.Decimal | null;
  rateType: string | null;
}

/** Dinheiro aplicado (positivo) ou resgatado (negativo) segundo o extrato. */
export interface BankContribution {
  id: string;
  connectionId: string;
  date: Date;
  amount: Prisma.Decimal;
  description: string;
}

export interface DateRange {
  gte: Date;
  lt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const RESERVE_TEXT = /^dinheiro (?:reservado|retirado) (.+)$/;

/** O que o resto do app lê dos investimentos do banco. Vazio para quem não tem banco conectado. */
@Injectable()
export class BankInvestmentsReader {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(BANK_SYNC_SETTINGS) private readonly settings: BankSyncSettings | null,
  ) {}

  async findPositions(userId: string): Promise<BankPosition[]> {
    const connection = this.connectionOf(userId);

    if (!connection) {
      return [];
    }

    const rows = await this.prisma.bankInvestment.findMany({
      where: { connection },
      include: {
        months: true,
        connection: {
          select: { accounts: { select: { name: true }, orderBy: { type: 'asc' }, take: 1 } },
        },
      },
      orderBy: [{ balance: 'desc' }, { name: 'asc' }],
    });

    return rows.map(({ financialGoalId, connection: { accounts }, ...row }) => ({
      ...row,
      goalId: financialGoalId,
      institution: accounts[0]?.name ?? 'Banco',
    }));
  }

  async findContributions(userId: string, range?: DateRange): Promise<BankContribution[]> {
    const connection = this.connectionOf(userId);

    if (!connection) {
      return [];
    }

    const rows = await this.prisma.bankMovement.findMany({
      where: {
        outcome: 'IGNORED',
        reason: 'INVESTMENT',
        removedAt: null,
        account: { connection },
        // O dia em Brasília pode cair em outra data UTC; o corte exato é feito abaixo.
        occurredAt: range && {
          gte: new Date(range.gte.getTime() - DAY_MS),
          lt: new Date(range.lt.getTime() + DAY_MS),
        },
      },
      select: {
        id: true,
        occurredAt: true,
        billDate: true,
        amount: true,
        description: true,
        account: { select: { connectionId: true } },
      },
    });

    return rows
      .map(({ id, amount, description, account, ...dates }) => ({
        id,
        amount: amount.negated(),
        description,
        date: entryDate(dates),
        connectionId: account.connectionId,
      }))
      .filter(({ date }) => !range || (date >= range.gte && date < range.lt));
  }

  private connectionOf(userId: string): Prisma.BankConnectionWhereInput | null {
    return this.settings?.userId === userId
      ? { userId, itemId: { in: this.settings.itemIds } }
      : null;
  }
}

/** O cofrinho que recebeu ou devolveu o dinheiro; só ele tem o nome no extrato. */
export function findReserve(
  { connectionId, description }: BankContribution,
  positions: BankPosition[],
): BankPosition | undefined {
  const name = RESERVE_TEXT.exec(normalizeText(description))?.[1];

  return positions.find(
    (position) =>
      position.kind === RESERVE_KIND &&
      position.connectionId === connectionId &&
      normalizeText(position.name) === name,
  );
}
