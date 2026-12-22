import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import {
  BankInvestmentsReader,
  DateRange,
  findReserve,
} from '../bank-sync/investments/bank-investments.reader';

/** Dinheiro que saiu do saldo do mês para ser guardado. Negativo quando voltou. */
export interface Contribution {
  id: string;
  date: Date;
  amount: Prisma.Decimal;
  /** Meta que recebeu o dinheiro; nulo quando foi para Investimentos. */
  goal: { id: string; name: string } | null;
  /** Texto do extrato; nulo quando a pessoa digitou o aporte. */
  description: string | null;
}

@Injectable()
export class ContributionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bank: BankInvestmentsReader,
  ) {}

  /** Aportes digitados e do extrato, sem contar duas vezes os que aparecem nos dois. */
  async list(userId: string, range?: DateRange): Promise<Contribution[]> {
    const typed = { userId, deletedAt: null, contributedAt: range };
    const [sync, config, positions, movements, investments, goals, goalContributions] =
      await Promise.all([
        this.prisma.bankSync.findUnique({ where: { userId }, select: { entriesFrom: true } }),
        this.prisma.investmentConfig.findUnique({
          where: { userId },
          select: { includeManual: true },
        }),
        this.bank.findPositions(userId),
        this.bank.findContributions(userId, range),
        this.prisma.investmentContribution.findMany({ where: typed }),
        this.prisma.financialGoal.findMany({ where: { userId }, select: { id: true, name: true } }),
        this.prisma.financialGoalContribution.findMany({ where: typed }),
      ]);
    const goalById = new Map(goals.map((goal) => [goal.id, goal]));
    const followed = new Set(positions.flatMap(({ goalId }) => goalId ?? []));
    // O extrato só responde pelos aportes a partir do dia em que os lançamentos foram ligados.
    const beforeBank = (date: Date) => !sync?.entriesFrom || date < sync.entriesFrom;
    const useTyped = !positions.length || config?.includeManual;

    return [
      ...investments
        .filter(({ contributedAt }) => useTyped || beforeBank(contributedAt))
        .map(({ id, amount, contributedAt }) => ({
          id,
          amount,
          date: contributedAt,
          goal: null,
          description: null,
        })),
      ...goalContributions
        .filter(
          ({ financialGoalId, contributedAt }) =>
            !followed.has(financialGoalId) || beforeBank(contributedAt),
        )
        .map(({ id, amount, contributedAt, financialGoalId }) => ({
          id,
          amount,
          date: contributedAt,
          goal: goalById.get(financialGoalId) ?? null,
          description: null,
        })),
      ...movements.map((movement) => ({
        id: movement.id,
        amount: movement.amount,
        date: movement.date,
        goal: goalById.get(findReserve(movement, positions)?.goalId ?? '') ?? null,
        description: movement.description,
      })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  async getTotals(userId: string, range: DateRange): Promise<{ investment: string; goal: string }> {
    const contributions = await this.list(userId, range);

    return {
      investment: sumContributions(contributions.filter(({ goal }) => !goal)).toFixed(2),
      goal: sumContributions(contributions.filter(({ goal }) => goal)).toFixed(2),
    };
  }
}

export const sumContributions = (contributions: Pick<Contribution, 'amount'>[]): Prisma.Decimal =>
  contributions.reduce((total, { amount }) => total.plus(amount), new Prisma.Decimal(0));
