import { Module } from '@nestjs/common';

import { CategoriesModule } from '../categories/categories.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { FinancialGoalsModule } from '../financial-goals/financial-goals.module';
import { GoalsModule } from '../goals/goals.module';
import { InvestmentsModule } from '../investments/investments.module';
import { PayablesModule } from '../payables/payables.module';
import { RecurrencesModule } from '../recurrences/recurrences.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { OverviewController } from './overview.controller';
import { OverviewService } from './overview.service';

@Module({
  imports: [
    CategoriesModule,
    DashboardModule,
    FinancialGoalsModule,
    GoalsModule,
    InvestmentsModule,
    PayablesModule,
    RecurrencesModule,
    TransactionsModule,
  ],
  controllers: [OverviewController],
  providers: [OverviewService],
})
export class OverviewModule {}
