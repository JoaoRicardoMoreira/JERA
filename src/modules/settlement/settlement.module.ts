import { Module } from '@nestjs/common';

import { BankSyncModule } from '../bank-sync/bank-sync.module';
import { ContributionsModule } from '../contributions/contributions.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { SettlementController } from './settlement.controller';
import { SettlementService } from './settlement.service';

@Module({
  imports: [BankSyncModule, ContributionsModule, DashboardModule],
  controllers: [SettlementController],
  providers: [SettlementService],
  exports: [SettlementService],
})
export class SettlementModule {}
