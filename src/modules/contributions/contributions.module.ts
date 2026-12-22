import { Module } from '@nestjs/common';

import { PrismaModule } from '../../database/prisma.module';
import { BankSyncModule } from '../bank-sync/bank-sync.module';
import { ContributionsService } from './contributions.service';

@Module({
  imports: [PrismaModule, BankSyncModule],
  providers: [ContributionsService],
  exports: [ContributionsService],
})
export class ContributionsModule {}
