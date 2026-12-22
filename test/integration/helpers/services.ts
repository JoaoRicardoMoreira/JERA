import { PrismaService } from '../../../src/database/prisma.service';
import { BankSyncSettings } from '../../../src/modules/bank-sync/bank-sync.settings';
import { BankInvestmentsReader } from '../../../src/modules/bank-sync/investments/bank-investments.reader';
import { ContributionsService } from '../../../src/modules/contributions/contributions.service';
import { CyclesService } from '../../../src/modules/cycles/cycles.service';
import { DashboardRepositoryImpl } from '../../../src/modules/dashboard/dashboard.repository';
import { DashboardServiceImpl } from '../../../src/modules/dashboard/dashboard.service';
import { FinancialGoalsService } from '../../../src/modules/financial-goals/financial-goals.service';
import { InvestmentsRepository } from '../../../src/modules/investments/investments.repository';
import { InvestmentsService } from '../../../src/modules/investments/investments.service';
import { InvestmentValidator } from '../../../src/modules/investments/validators/investment.validator';
import { SettlementService } from '../../../src/modules/settlement/settlement.service';

/** Os serviços que somam dinheiro, como o app os monta. Sem `itemIds`, com o banco de teste conectado. */
export function createMoneyServices(
  prisma: PrismaService,
  userId: string,
  itemIds = [`item-${userId}`],
) {
  const reader = new BankInvestmentsReader(prisma, { userId, itemIds } as BankSyncSettings);
  const contributions = new ContributionsService(prisma, reader);
  const dashboard = new DashboardServiceImpl(new DashboardRepositoryImpl(prisma), contributions);

  return {
    contributions,
    dashboard,
    cycles: new CyclesService(prisma, contributions),
    settlement: new SettlementService(prisma, dashboard, contributions, reader),
    goals: new FinancialGoalsService(prisma, reader),
    investments: new InvestmentsService(
      new InvestmentsRepository(prisma),
      new InvestmentValidator(),
      {
        getAnnualRateForDate: async (referenceDate: Date) => ({
          annualRatePercent: '0.0000',
          referenceDate,
        }),
      },
      contributions,
      reader,
    ),
  };
}
