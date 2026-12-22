import { Logger, Module } from '@nestjs/common';

import { PrismaModule } from '../../database/prisma.module';
import { BankStatementRepository } from './bank-statement.repository';
import { BankStatementService } from './bank-statement.service';
import { BankSyncController } from './bank-sync.controller';
import { BankSyncRepository } from './bank-sync.repository';
import { BankSyncService } from './bank-sync.service';
import { BANK_SYNC_SETTINGS, BankSyncSettings, readBankSyncSettings } from './bank-sync.settings';
import { ActivationRepository } from './entries/activation.repository';
import { DecisionsRepository } from './entries/decisions.repository';
import { EntriesController } from './entries/entries.controller';
import { EntriesRepository } from './entries/entries.repository';
import { EntriesService } from './entries/entries.service';
import { BankInvestmentsController } from './investments/bank-investments.controller';
import { BankInvestmentsReader } from './investments/bank-investments.reader';
import { BankInvestmentsRepository } from './investments/bank-investments.repository';
import { PluggyClient } from './pluggy/pluggy.client';

@Module({
  imports: [PrismaModule],
  controllers: [BankSyncController, EntriesController, BankInvestmentsController],
  providers: [
    {
      provide: BANK_SYNC_SETTINGS,
      useFactory: (): BankSyncSettings | null => {
        const { settings, missing } = readBankSyncSettings(process.env);

        if (missing.length) {
          new Logger('BankSyncModule').warn(
            `Importacao bancaria desligada. Faltam: ${missing.join(', ')}.`,
          );
        }

        return settings;
      },
    },
    PluggyClient,
    BankSyncRepository,
    BankSyncService,
    EntriesRepository,
    ActivationRepository,
    DecisionsRepository,
    EntriesService,
    BankInvestmentsRepository,
    BankInvestmentsReader,
    BankStatementRepository,
    BankStatementService,
  ],
  exports: [BankInvestmentsReader],
})
export class BankSyncModule {}
