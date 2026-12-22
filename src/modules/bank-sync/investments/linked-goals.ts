import { FinancialGoalStatus, Prisma } from '@prisma/client';

import { BankSyncSettings } from '../bank-sync.settings';

export type BankOwner = Pick<BankSyncSettings, 'userId' | 'itemIds'>;

/**
 * Conclui ou reabre as metas conforme o que elas têm hoje: o saldo do banco, quando seguem algum
 * investimento, ou o valor digitado. Sem `goalId`, vale para todas que seguem algum.
 */
export async function settleGoals(
  tx: Prisma.TransactionClient,
  { userId, itemIds }: BankOwner,
  goalId?: string,
): Promise<void> {
  const fromBank = { connection: { userId, itemId: { in: itemIds } } };
  const goals = await tx.financialGoal.findMany({
    where: {
      userId,
      deletedAt: null,
      status: { not: FinancialGoalStatus.CANCELLED },
      ...(goalId ? { id: goalId } : { bankInvestments: { some: fromBank } }),
    },
    include: { bankInvestments: { where: fromBank, select: { balance: true } } },
  });

  for (const { id, status, targetAmount, currentAmount, bankInvestments } of goals) {
    const amount = bankInvestments.length
      ? bankInvestments.reduce((total, { balance }) => total.plus(balance), new Prisma.Decimal(0))
      : currentAmount;
    const reached = amount.greaterThanOrEqualTo(targetAmount)
      ? FinancialGoalStatus.COMPLETED
      : FinancialGoalStatus.ACTIVE;

    if (reached !== status) {
      await tx.financialGoal.update({ where: { id }, data: { status: reached } });
    }
  }
}
