import { Inject, Injectable } from '@nestjs/common';

import { ChartsResponseDto } from './dto/charts-response.dto';
import { ContributionsService } from '../contributions/contributions.service';
import { DashboardQueryDto } from './dto/dashboard-query.dto';
import { MonthlySummaryResponseDto } from './dto/monthly-summary-response.dto';
import { DashboardPeriod } from './entities/dashboard-summary.entity';
import { DashboardTransactionTotalsEntity } from './entities/dashboard-summary.entity';
import { Prisma } from '@prisma/client';
import {
  DASHBOARD_REPOSITORY,
  DashboardRepository,
} from './interfaces/dashboard-repository.interface';
import { DashboardOverview, DashboardService } from './interfaces/dashboard-service.interface';
import { DashboardMapper } from './mapper/dashboard.mapper';

@Injectable()
export class DashboardServiceImpl implements DashboardService {
  constructor(
    @Inject(DASHBOARD_REPOSITORY)
    private readonly dashboardRepository: DashboardRepository,
    private readonly contributionsService: ContributionsService,
  ) {}

  async getMonthlySummary(
    userId: string,
    query: DashboardQueryDto,
  ): Promise<MonthlySummaryResponseDto> {
    return (await this.loadPeriod(this.toPeriod(userId, query))).summary;
  }

  async getOverview(userId: string, query: DashboardQueryDto): Promise<DashboardOverview> {
    const previousQuery =
      query.month === 1
        ? { month: 12, year: query.year - 1 }
        : { month: query.month - 1, year: query.year };
    const [current, previous] = await Promise.all([
      this.loadPeriod(this.toPeriod(userId, query)),
      this.loadPeriod(this.toPeriod(userId, previousQuery)),
    ]);

    return { ...current, previousSummary: previous.summary };
  }

  private async loadPeriod(
    period: DashboardPeriod,
  ): Promise<{ summary: MonthlySummaryResponseDto; charts: ChartsResponseDto }> {
    const [totals, recurrenceTotals, contributions, spendingByCategory, goals] = await Promise.all([
      this.dashboardRepository.getTransactionTotals(period),
      this.dashboardRepository.getPendingRecurrenceTotals(period),
      this.contributionsService.getTotals(period.userId, {
        gte: new Date(Date.UTC(period.year, period.month - 1, 1)),
        lt: new Date(Date.UTC(period.year, period.month, 1)),
      }),
      this.dashboardRepository.getSpendingByCategory(period),
      this.dashboardRepository.getGoalsByPeriod(period),
    ]);
    const charts = DashboardMapper.toCharts(period, spendingByCategory, goals);

    const projectedTotals = new DashboardTransactionTotalsEntity(
      new Prisma.Decimal(totals.totalIncome).plus(recurrenceTotals.totalIncome).toFixed(2),
      new Prisma.Decimal(totals.totalExpense).plus(recurrenceTotals.totalExpense).toFixed(2),
      totals.transactionCount + recurrenceTotals.recurrenceCount,
    );

    const summary = DashboardMapper.toMonthlySummary(
      period,
      projectedTotals,
      charts.goalsByCategory,
      contributions.investment,
      contributions.goal,
    );

    return { summary, charts };
  }

  async getCharts(userId: string, query: DashboardQueryDto): Promise<ChartsResponseDto> {
    const period = this.toPeriod(userId, query);
    const [spendingByCategory, goals] = await Promise.all([
      this.dashboardRepository.getSpendingByCategory(period),
      this.dashboardRepository.getGoalsByPeriod(period),
    ]);

    return DashboardMapper.toCharts(period, spendingByCategory, goals);
  }

  private toPeriod(userId: string, query: DashboardQueryDto): DashboardPeriod {
    return {
      userId,
      month: query.month,
      year: query.year,
    };
  }
}
