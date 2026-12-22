import { CategoriesService } from '../../categories/categories.service';
import { DashboardServiceImpl } from '../../dashboard/dashboard.service';
import { FinancialGoalsService } from '../../financial-goals/financial-goals.service';
import { GoalsService } from '../../goals/goals.service';
import { InvestmentsService } from '../../investments/investments.service';
import { PayablesService } from '../../payables/payables.service';
import { RecurrencesService } from '../../recurrences/recurrences.service';
import { TransactionsService } from '../../transactions/transactions.service';
import { OverviewService } from '../overview.service';

describe('OverviewService', () => {
  const query = { month: 7, year: 2026 };

  it('gathers everything the web app needs for a period in one response', async () => {
    const getHistory = jest.fn().mockResolvedValue({ items: ['transaction'], meta: {} });
    const listPayables = jest.fn().mockResolvedValue(['payable']);
    const service = new OverviewService(
      { listByUser: async () => ['category'] } as unknown as CategoriesService,
      { getHistory } as unknown as TransactionsService,
      {
        getOverview: async () => ({ summary: 's', charts: 'c', previousSummary: 'p' }),
      } as unknown as DashboardServiceImpl,
      { getGoalsByPeriod: async () => ['budget'] } as unknown as GoalsService,
      { listActiveRecurrences: async () => ['recurrence'] } as unknown as RecurrencesService,
      { list: async () => ['goal'] } as unknown as FinancialGoalsService,
      { list: listPayables } as unknown as PayablesService,
      { getOverview: async () => 'investment' } as unknown as InvestmentsService,
    );

    await expect(service.getOverview('user-id', query)).resolves.toEqual({
      categories: ['category'],
      transactions: ['transaction'],
      summary: 's',
      charts: 'c',
      previousSummary: 'p',
      budgets: ['budget'],
      recurrences: ['recurrence'],
      financialGoals: ['goal'],
      payables: ['payable'],
      investment: 'investment',
    });
    expect(getHistory).toHaveBeenCalledWith('user-id', { ...query, limit: 100 });
    expect(listPayables).toHaveBeenCalledWith('user-id', query);
  });
});
