import { ApiProperty } from '@nestjs/swagger';

import { CategoryResponseDto } from '../../categories/dto/category-response.dto';
import { ChartsResponseDto } from '../../dashboard/dto/charts-response.dto';
import { MonthlySummaryResponseDto } from '../../dashboard/dto/monthly-summary-response.dto';
import { FinancialGoalResponseDto } from '../../financial-goals/dto/financial-goal.dto';
import { GoalResponseDto } from '../../goals/dto/goal-response.dto';
import { InvestmentOverviewResponseDto } from '../../investments/dto/investment-response.dto';
import { PayableResponseDto } from '../../payables/dto/payable.dto';
import { RecurrenceResponseDto } from '../../recurrences/dto/recurrence-response.dto';
import { TransactionResponseDto } from '../../transactions/dto/transaction-response.dto';

export class OverviewResponseDto {
  @ApiProperty({ type: [CategoryResponseDto] })
  categories: CategoryResponseDto[];

  @ApiProperty({ type: [TransactionResponseDto], description: 'Ate 100 lancamentos do periodo.' })
  transactions: TransactionResponseDto[];

  @ApiProperty({ type: MonthlySummaryResponseDto })
  summary: MonthlySummaryResponseDto;

  @ApiProperty({ type: MonthlySummaryResponseDto })
  previousSummary: MonthlySummaryResponseDto;

  @ApiProperty({ type: ChartsResponseDto })
  charts: ChartsResponseDto;

  @ApiProperty({ type: [GoalResponseDto] })
  budgets: GoalResponseDto[];

  @ApiProperty({ type: [RecurrenceResponseDto] })
  recurrences: RecurrenceResponseDto[];

  @ApiProperty({ type: [FinancialGoalResponseDto] })
  financialGoals: FinancialGoalResponseDto[];

  @ApiProperty({ type: [PayableResponseDto] })
  payables: PayableResponseDto[];

  @ApiProperty({ type: InvestmentOverviewResponseDto })
  investment: InvestmentOverviewResponseDto;
}
