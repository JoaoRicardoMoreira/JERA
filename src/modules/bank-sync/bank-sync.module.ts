import { Logger, Module } from '@nestjs/common';

import { PrismaModule } from '../../database/prisma.module';
import { BankStatementRepository } from './bank-statement.repository';
import { BankStatementService } from './bank-statement.service';
import { BankSyncController } from './bank-sync.controller';
import { BankSyncRepository } from './bank-sync.repository';
import { BankSyncService } from './bank-sync.service';
import { BANK_SYNC_SETTINGS, BankSyncSettings, readBankSyncSettings } from './bank-sync.settings';
import { PluggyClient } from './pluggy/pluggy.client';

@Module({
  imports: [PrismaModule],
  controllers: [BankSyncController],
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
    BankStatementRepository,
    BankStatementService,
  ],
})
export class BankSyncModule {}
