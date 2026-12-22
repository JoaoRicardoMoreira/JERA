import { PrismaService } from '../../../database/prisma.service';
import { DashboardRepositoryImpl } from '../dashboard.repository';

describe('DashboardRepository', () => {
  const period = { userId: 'user-id', month: 7, year: 2026 };
  const salary = {
    id: 'salary',
    amount: '5000',
    type: 'INCOME',
    frequency: 'MONTHLY',
    startDate: new Date('2026-01-05T12:00:00.000Z'),
    // Processada depois, para o mes seguinte: nao pode reabrir julho.
    lastProcessedAt: new Date('2026-08-05T12:00:00.000Z'),
  };

  function createRepository(executions: { recurrenceId: string }[]) {
    const prisma = {
      recurrence: { findMany: jest.fn().mockResolvedValue([salary]) },
      payable: { findMany: jest.fn().mockResolvedValue([]) },
      recurrenceExecution: { findMany: jest.fn().mockResolvedValue(executions) },
    };

    return new DashboardRepositoryImpl(prisma as unknown as PrismaService);
  }

  it('reads transaction totals with a single grouped query', async () => {
    const groupBy = jest.fn().mockResolvedValue([
      { type: 'INCOME', _sum: { amount: '700' }, _count: { _all: 2 } },
      { type: 'EXPENSE', _sum: { amount: '450.5' }, _count: { _all: 3 } },
    ]);
    const repository = new DashboardRepositoryImpl({
      transaction: { groupBy },
    } as unknown as PrismaService);

    await expect(repository.getTransactionTotals(period)).resolves.toEqual({
      totalIncome: '700.00',
      totalExpense: '450.50',
      transactionCount: 5,
    });
    expect(groupBy).toHaveBeenCalledTimes(1);
  });

  it('ignores income recurrences already processed for the period', async () => {
    const totals = await createRepository([{ recurrenceId: 'salary' }]).getPendingRecurrenceTotals(
      period,
    );

    expect(totals.totalIncome).toBe('0.00');
    expect(totals.recurrenceCount).toBe(0);
  });

  it('projects income recurrences not processed for the period', async () => {
    const totals = await createRepository([]).getPendingRecurrenceTotals(period);

    expect(totals.totalIncome).toBe('5000.00');
  });
});
