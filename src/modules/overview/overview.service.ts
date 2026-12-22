import { Injectable } from '@nestjs/common';

import { CategoriesService } from '../categories/categories.service';
import { DashboardServiceImpl } from '../dashboard/dashboard.service';
import { DashboardQueryDto } from '../dashboard/dto/dashboard-query.dto';
import { FinancialGoalsService } from '../financial-goals/financial-goals.service';
import { GoalsService } from '../goals/goals.service';
import { InvestmentsService } from '../investments/investments.service';
import { PayablesService } from '../payables/payables.service';
import { RecurrencesService } from '../recurrences/recurrences.service';
import { TransactionsService } from '../transactions/transactions.service';
import { OverviewResponseDto } from './dto/overview-response.dto';

const TRANSACTIONS_LIMIT = 100;

@Injectable()
export class OverviewService {
  constructor(
    private readonly categoriesService: CategoriesService,
    private readonly transactionsService: TransactionsService,
    private readonly dashboardService: DashboardServiceImpl,
    private readonly goalsService: GoalsService,
    private readonly recurrencesService: RecurrencesService,
    private readonly financialGoalsService: FinancialGoalsService,
    private readonly payablesService: PayablesService,
    private readonly investmentsService: InvestmentsService,
  ) {}

  async getOverview(userId: string, query: DashboardQueryDto): Promise<OverviewResponseDto> {
    const [
      categories,
      history,
      dashboard,
      budgets,
      recurrences,
      financialGoals,
      payables,
      investment,
    ] = await Promise.all([
      this.categoriesService.listByUser(userId),
      this.transactionsService.getHistory(userId, { ...query, limit: TRANSACTIONS_LIMIT }),
      this.dashboardService.getOverview(userId, query),
      this.goalsService.getGoalsByPeriod(userId, query),
      this.recurrencesService.listActiveRecurrences(userId),
      this.financialGoalsService.list(userId),
      this.payablesService.list(userId, query),
      this.investmentsService.getOverview(userId, query),
    ]);

    return {
      categories,
      transactions: history.items,
      ...dashboard,
      budgets,
      recurrences,
      financialGoals,
      payables,
      investment,
    };
  }
}
