import { ChartsResponseDto } from '../dto/charts-response.dto';
import { DashboardQueryDto } from '../dto/dashboard-query.dto';
import { MonthlySummaryResponseDto } from '../dto/monthly-summary-response.dto';

export const DASHBOARD_SERVICE = Symbol('DASHBOARD_SERVICE');

export interface DashboardOverview {
  summary: MonthlySummaryResponseDto;
  charts: ChartsResponseDto;
  previousSummary: MonthlySummaryResponseDto;
}

export interface DashboardService {
  getMonthlySummary(userId: string, query: DashboardQueryDto): Promise<MonthlySummaryResponseDto>;
  getOverview(userId: string, query: DashboardQueryDto): Promise<DashboardOverview>;
  getCharts(userId: string, query: DashboardQueryDto): Promise<ChartsResponseDto>;
}
