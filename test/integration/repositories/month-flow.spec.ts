import { TransactionType } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { BankSyncRepository } from '../../../src/modules/bank-sync/bank-sync.repository';
import { BankSyncService } from '../../../src/modules/bank-sync/bank-sync.service';
import { BankSyncSettings } from '../../../src/modules/bank-sync/bank-sync.settings';
import { ActivationRepository } from '../../../src/modules/bank-sync/entries/activation.repository';
import { EntriesRepository } from '../../../src/modules/bank-sync/entries/entries.repository';
import { EntriesService } from '../../../src/modules/bank-sync/entries/entries.service';
import { PluggyTransaction } from '../../../src/modules/bank-sync/pluggy/pluggy.types';
import { CyclesService } from '../../../src/modules/cycles/cycles.service';
import { DashboardRepositoryImpl } from '../../../src/modules/dashboard/dashboard.repository';
import { DashboardServiceImpl } from '../../../src/modules/dashboard/dashboard.service';
import { SettlementService } from '../../../src/modules/settlement/settlement.service';
import { fakeDate } from '../helpers/bank';
import {
  cleanupDatabase,
  createPrismaService,
  createTestRecurrence,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

let nextId = 0;
const transaction = (
  date: string,
  type: 'CREDIT' | 'DEBIT',
  amount: number,
  overrides: Partial<PluggyTransaction> = {},
): PluggyTransaction => ({
  id: `tx-${(nextId += 1)}`,
  date: `${date}T15:00:00.000Z`,
  description: `Movimento ${nextId}`,
  amount,
  type,
  status: 'POSTED',
  ...overrides,
});
const installment = (date: string, number: number) =>
  transaction(date, 'DEBIT', 300, {
    description: 'Loja Parcelada',
    category: 'Electronics',
    creditCardMetadata: {
      installmentNumber: number,
      totalInstallments: 4,
      purchaseDate: '2026-11-03T15:00:00.000Z',
    },
  });
const account = { id: 'account', type: 'BANK', name: 'Conta', balance: 100 } as const;
const card = { id: 'card', type: 'CREDIT', name: 'Cartão', balance: 100 } as const;
const movements: Record<string, PluggyTransaction[]> = {
  account: [
    transaction('2027-01-02', 'DEBIT', -1200, { operationType: 'PIX' }),
    transaction('2027-01-05', 'CREDIT', 5000, { category: 'Salary' }),
    transaction('2027-01-08', 'DEBIT', -1500, {
      description: 'Pagamento de fatura',
      operationType: 'OPERACAO_CREDITO',
      category: 'Services',
    }),
    transaction('2027-01-09', 'DEBIT', -100, { category: 'Internet' }),
    transaction('2027-01-12', 'DEBIT', -400, { category: 'Same person transfer' }),
    // O aluguel de fevereiro, pago antes de o mês virar.
    transaction('2027-01-29', 'DEBIT', -1200, { operationType: 'PIX' }),
  ],
  card: [
    installment('2027-01-03', 3),
    installment('2027-02-03', 4),
    transaction('2027-01-08', 'CREDIT', -1500, { operationType: 'PAGAMENTO_FATURA' }),
    transaction('2027-01-15', 'DEBIT', 250, { category: 'Groceries' }),
  ],
};

describeWithTestDatabase('A month of bank entries', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = await createPrismaService();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('shows the same totals everywhere, without counting anything twice', async () => {
    fakeDate('2027-01-31T15:00:00.000Z');
    const userId = (await createTestUser(prisma)).id;
    const settings: BankSyncSettings = {
      userId,
      clientId: 'client',
      clientSecret: 'secret',
      itemIds: ['item'],
      secretExpiresOn: null,
      startDate: '2027-01-01',
    };
    const monthly = (description: string, amount: string, day: string, type?: TransactionType) =>
      createTestRecurrence(prisma, {
        userId,
        description,
        amount,
        type,
        startDate: new Date(`2026-06-${day}T12:00:00.000Z`),
      });
    await monthly('Salário', '5000.00', '05', TransactionType.INCOME);
    await monthly('Aluguel', '1200.00', '02');
    await monthly('Internet', '100.00', '10');
    const invoice = await monthly('Fatura do cartão', '1500.00', '08');
    const market = await prisma.category.create({
      data: { userId, name: 'Mercado', type: TransactionType.EXPENSE },
    });
    await prisma.goal.create({
      data: { userId, categoryId: market.id, amount: '300.00', month: 1, year: 2027 },
    });

    const session = {
      getItem: async () => ({
        status: 'UPDATED',
        executionStatus: 'SUCCESS',
        lastUpdatedAt: '2027-01-31T10:00:00.000Z',
      }),
      getAccounts: async () => [account, card],
      getTransactions: async (accountId: string) => movements[accountId],
    };
    const sync = new BankSyncService(
      { authenticate: async () => session } as never,
      new BankSyncRepository(prisma),
      new EntriesService(new EntriesRepository(prisma)),
    );
    const dashboard = new DashboardServiceImpl(new DashboardRepositoryImpl(prisma));
    const cycles = new CyclesService(prisma);
    const settlement = new SettlementService(prisma, dashboard);
    const totals = async (month: number) => {
      const period = { month, year: 2027 };
      const [summary, cycle] = await Promise.all([
        dashboard.getMonthlySummary(userId, period),
        cycles.getOverview(userId, period),
      ]);
      return {
        dashboard: [Number(summary.totalIncome), Number(summary.totalExpense)],
        cycle: [Number(cycle.map.projectedIncome), Number(cycle.map.projectedExpense)],
      };
    };
    const january = [5000, 3050]; // aluguel 2×, internet, parcela 3 e mercado
    const february = [5000, 400]; // salário e internet previstos, e parcela 4

    await new ActivationRepository(prisma).activate(settings, {
      recurrenceIds: [invoice.id],
      payableIds: [],
    });
    await sync.run(settings);
    await sync.run(settings);

    expect(await totals(1)).toEqual({ dashboard: january, cycle: january });
    expect(await totals(2)).toEqual({ dashboard: february, cycle: february });
    expect(await prisma.bankMovement.count({ where: { needsReview: true } })).toBe(0);

    const charts = await dashboard.getCharts(userId, { month: 1, year: 2027 });
    expect(JSON.stringify(charts)).toContain('250.00');

    const snapshot = async () => {
      await settlement.getOverview(userId);
      const row = await prisma.settlementMonthlySnapshot.findFirstOrThrow({
        where: { userId, month: 1, year: 2027 },
      });
      return [Number(row.totalIncome), Number(row.totalExpense)];
    };
    expect(await snapshot()).toEqual(january);
    fakeDate('2027-02-06T15:00:00.000Z');
    expect(await snapshot()).toEqual(january);
  });
});
