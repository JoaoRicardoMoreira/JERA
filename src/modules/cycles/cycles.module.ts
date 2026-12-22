import { Module } from '@nestjs/common';

import { PrismaModule } from '../../database/prisma.module';
import { ContributionsModule } from '../contributions/contributions.module';
import { CyclesController } from './cycles.controller';
import { CyclesService } from './cycles.service';

@Module({
  imports: [PrismaModule, ContributionsModule],
  controllers: [CyclesController],
  providers: [CyclesService],
  exports: [CyclesService],
})
export class CyclesModule {}
