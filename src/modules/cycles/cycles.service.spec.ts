import { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { ContributionsService } from '../contributions/contributions.service';
import { CyclesService } from './cycles.service';

describe('CyclesService', () => {
  const periodMonth = (args: { where?: { occurredAt?: { gte?: Date } } }) =>
    args.where?.occurredAt?.gte?.getUTCMonth() === 6;

  function createService(processedRecurrences: { recurrenceId: string }[] = []) {
    const prisma = {
      transaction: {
        findMany: jest.fn(async (args) =>
          periodMonth(args)
            ? [
                {
                  id: 'expense',
                  type: 'EXPENSE',
                  amount: '200',
                  description: 'Mercado',
                  occurredAt: new Date('2026-07-10T12:00:00.000Z'),
                  categoryId: null,
                  category: null,
                },
              ]
            : [],
        ),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      recurrence: {
        findMany: jest.fn(async (args) =>
          args.where.startDate.lt.getUTCMonth() === 7
            ? [
                {
                  id: 'salary',
                  type: 'INCOME',
                  amount: '1000',
                  description: 'Salário',
                  frequency: 'MONTHLY',
                  status: 'ACTIVE',
                  startDate: new Date('2026-01-05T12:00:00.000Z'),
                  endDate: null,
                  lastProcessedAt: null,
                  categoryId: null,
                  category: null,
                },
              ]
            : [],
        ),
      },
      recurrenceExecution: { findMany: jest.fn().mockResolvedValue(processedRecurrences) },
      payable: { findMany: jest.fn().mockResolvedValue([]) },
      financialCycleReview: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
      goal: { findMany: jest.fn().mockResolvedValue([]) },
      financialGoal: { count: jest.fn().mockResolvedValue(0) },
      settlementJourney: { count: jest.fn().mockResolvedValue(0) },
    };
    const contributions = {
      list: async (_userId: string, { gte }: { gte: Date }) =>
        gte.getUTCMonth() === 6
          ? [
              {
                id: 'investment',
                amount: new Prisma.Decimal(100),
                date: new Date('2026-07-15T12:00:00.000Z'),
                goal: null,
                description: null,
              },
            ]
          : [],
    };
    return {
      service: new CyclesService(
        prisma as unknown as PrismaService,
        contributions as unknown as ContributionsService,
      ),
      prisma,
    };
  }

  afterEach(() => {
    jest.useRealTimers();
  });

  it('derives planned and realized values from dates without manual status', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-04T12:00:00.000Z'));
    const { service } = createService();

    const result = await service.getOverview('user-id', { month: 7, year: 2026 });

    expect(result.map.availableBalance).toBe('0.00');
    expect(result.map.projectedBalance).toBe('700.00');
    expect(result.map.events.map((event) => event.status)).toEqual([
      'PLANNED',
      'PLANNED',
      'PLANNED',
    ]);
    expect(result.closing.available).toBe(false);
  });

  it('makes the ritual available near the end of the current cycle', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-07-27T12:00:00.000Z'));
    const { service, prisma } = createService();

    const result = await service.reviewCycle('user-id', { month: 7, year: 2026 });

    expect(prisma.financialCycleReview.upsert).toHaveBeenCalled();
    expect(result.closing.available).toBe(true);
    expect(result.map.availableBalance).toBe('700.00');
  });

  describe('bill paid in another month', () => {
    const bill = {
      id: 'bill',
      recurrenceId: null,
      amount: '80',
      description: 'Conta',
      dueDate: new Date('2026-07-02T12:00:00.000Z'),
      status: 'PAID',
      categoryId: null,
      category: null,
    };
    const expenseWith = async (transaction: { deletedAt: Date | null } | null) => {
      jest.useFakeTimers().setSystemTime(new Date('2026-09-04T12:00:00.000Z'));
      const { service, prisma } = createService();
      prisma.payable.findMany.mockResolvedValue([{ ...bill, transaction }]);

      return (await service.getOverview('user-id', { month: 7, year: 2026 })).map.projectedExpense;
    };

    it('counts only where its entry is', async () => {
      expect(await expenseWith({ deletedAt: null })).toBe('200.00');
    });

    it('still counts when it has no entry, or the entry was deleted', async () => {
      expect(await expenseWith(null)).toBe('280.00');
      expect(await expenseWith({ deletedAt: new Date() })).toBe('280.00');
    });
  });

  it('does not project an income recurrence already processed for the period', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-09-04T12:00:00.000Z'));
    const { service, prisma } = createService([{ recurrenceId: 'salary' }]);

    const result = await service.getOverview('user-id', { month: 7, year: 2026 });

    expect(prisma.recurrenceExecution.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-id', month: 7, year: 2026 } }),
    );
    expect(result.map.projectedIncome).toBe('0.00');
  });
});
