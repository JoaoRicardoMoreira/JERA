import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { FinancialGoalStatus, Prisma } from '@prisma/client';

import { saoPauloDay } from '../../../common/utils/sao-paulo-date.util';
import { PrismaService } from '../../../database/prisma.service';
import { lockEntries } from '../entries/entry-links';
import { InvestmentData } from './bank-investment.mapper';
import { BankOwner, settleGoals } from './linked-goals';

const SAVE_TIMEOUT_MS = 30_000;

@Injectable()
export class BankInvestmentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Grava o que o banco informou agora, guarda o saldo do mês e revê as metas ligadas. */
  async save(
    owner: BankOwner,
    connectionId: string,
    items: InvestmentData[],
    now: Date,
  ): Promise<void> {
    const today = saoPauloDay(now);
    const [year, month] = today.split('-').map(Number);

    await this.prisma.$transaction(
      async (tx) => {
        await lockEntries(tx, owner.userId);
        const stored = await tx.bankInvestment.findMany({ where: { connectionId } });
        const byKey = new Map(stored.map((row) => [row.key, row]));
        const incoming = new Set(items.map(({ key }) => key));
        const known: { investmentId: string; balance: Prisma.Decimal.Value }[] = [];
        const created: Prisma.BankInvestmentCreateManyInput[] = [];

        for (const item of items) {
          const row = byKey.get(item.key);

          if (row) {
            await tx.bankInvestment.update({
              where: { id: row.id },
              data: { ...item, missingSince: null },
            });
            known.push({ investmentId: row.id, balance: item.balance });
          } else if (Number(item.balance) > 0) {
            const id = randomUUID();
            created.push({ ...item, id, connectionId });
            known.push({ investmentId: id, balance: item.balance });
          }
        }

        await tx.bankInvestment.createMany({ data: created });

        // Uma resposta incompleta do banco não pode zerar o saldo: só vale se repetir em outro dia.
        for (const { id, missingSince } of stored.filter(({ key }) => !incoming.has(key))) {
          if (!missingSince) {
            await tx.bankInvestment.update({ where: { id }, data: { missingSince: now } });
          } else if (saoPauloDay(missingSince) !== today) {
            await tx.bankInvestment.update({
              where: { id },
              data: { balance: 0, investedAmount: 0 },
            });
            known.push({ investmentId: id, balance: 0 });
          }
        }

        await tx.bankInvestmentMonth.deleteMany({
          where: { year, month, investmentId: { in: known.map((item) => item.investmentId) } },
        });
        await tx.bankInvestmentMonth.createMany({
          data: known.map((item) => ({ ...item, year, month })),
        });
        await settleGoals(tx, owner);
      },
      { timeout: SAVE_TIMEOUT_MS },
    );
  }

  /** Faz a meta seguir o investimento, ou, com nulo, devolve-o à tela Investimentos. */
  async linkGoal(owner: BankOwner, investmentId: string, goalId: string | null): Promise<void> {
    const { userId, itemIds } = owner;

    await this.prisma.$transaction(async (tx) => {
      await lockEntries(tx, userId);
      const investment = await tx.bankInvestment.findFirst({
        where: { id: investmentId, connection: { userId, itemId: { in: itemIds } } },
        select: { financialGoalId: true },
      });

      if (!investment) {
        throw new NotFoundException({
          code: 'BANK_INVESTMENT_NOT_FOUND',
          message: 'Investimento não encontrado.',
        });
      }

      if (goalId) {
        const available = await tx.financialGoal.count({
          where: {
            id: goalId,
            userId,
            deletedAt: null,
            status: { not: FinancialGoalStatus.CANCELLED },
          },
        });

        if (!available) {
          throw new BadRequestException({
            code: 'FINANCIAL_GOAL_NOT_AVAILABLE',
            message: 'Esta meta não está mais disponível. Escolha outra.',
          });
        }
      }

      await tx.bankInvestment.update({
        where: { id: investmentId },
        data: { financialGoalId: goalId },
      });

      for (const id of new Set([investment.financialGoalId, goalId])) {
        if (id) {
          await settleGoals(tx, owner, id);
        }
      }
    });
  }
}
