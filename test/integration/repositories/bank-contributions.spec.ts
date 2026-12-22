import { PrismaService } from '../../../src/database/prisma.service';
import { InvestmentData } from '../../../src/modules/bank-sync/investments/bank-investment.mapper';
import { BankInvestmentsRepository } from '../../../src/modules/bank-sync/investments/bank-investments.repository';
import { createTestBank, fakeDate } from '../helpers/bank';
import {
  cleanupDatabase,
  createPrismaService,
  createTestTransaction,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';
import { createMoneyServices } from '../helpers/services';

const NOW = '2027-01-20T15:00:00.000Z';
const JANUARY = { month: 1, year: 2027 };
const box = (name: string, balance: string): InvestmentData => ({
  key: `RESERVE|${name}`,
  kind: 'RESERVE',
  name,
  balance,
  investedAmount: null,
  rate: '120.00',
  rateType: 'CDI',
});
const saved = { outcome: 'IGNORED', reason: 'INVESTMENT' } as const;

describeWithTestDatabase('Contributions and balances from the bank', () => {
  let prisma: PrismaService;
  let userId: string;
  let bank: Awaited<ReturnType<typeof createTestBank>>;
  let repository: BankInvestmentsRepository;
  let services: ReturnType<typeof createMoneyServices>;
  let owner: { userId: string; itemIds: string[] };

  beforeAll(async () => {
    prisma = await createPrismaService();
    repository = new BankInvestmentsRepository(prisma);
  });

  beforeEach(async () => {
    fakeDate(NOW);
    userId = (await createTestUser(prisma)).id;
    bank = await createTestBank(prisma, userId);
    owner = { userId, itemIds: [`item-${userId}`] };
    services = createMoneyServices(prisma, userId);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  const save = (...items: InvestmentData[]) =>
    repository.save(owner, bank.connectionId, items, new Date(NOW), {
      reserves: true,
      investments: true,
    });
  const typed = (amount: string, day: string) =>
    prisma.investmentContribution.create({
      data: {
        userId,
        amount,
        contributedAt: new Date(`${day}T12:00:00.000Z`),
        month: Number(day.slice(5, 7)),
        year: Number(day.slice(0, 4)),
        selicAnnualRatePercent: 0,
        selicReferenceDate: new Date(`${day}T12:00:00.000Z`),
      },
    });
  const createGoal = (overrides = {}) =>
    prisma.financialGoal.create({
      data: {
        userId,
        name: 'Reserva',
        targetAmount: '1000.00',
        currentAmount: '200.00',
        category: 'EMERGENCY_RESERVE',
        createdAt: new Date('2026-12-01T12:00:00.000Z'),
        ...overrides,
      },
    });
  const link = async (name: string, goalId: string | null) => {
    const { id } = await prisma.bankInvestment.findFirstOrThrow({ where: { name } });
    await repository.linkGoal(owner, id, goalId);
  };
  const patrimony = async () => {
    const { investmentValue, goalReserveValue } = await services.settlement.getOverview(userId);
    return { investmentValue, goalReserveValue };
  };

  it('takes what was saved out of the month, and gives back what was withdrawn', async () => {
    await createTestTransaction(prisma, {
      userId,
      type: 'INCOME',
      amount: '1000.00',
      occurredAt: new Date('2027-01-05T12:00:00.000Z'),
    });
    await bank.add('in', { ...saved, amount: '-300.00', description: 'Dinheiro reservado Viagem' });
    await bank.add('out', { ...saved, amount: '100.00', description: 'Dinheiro retirado Viagem' });
    await bank.add('own', { amount: '-50.00', outcome: 'IGNORED', reason: 'OWN_TRANSFER' });
    await bank.add('user', { amount: '-70.00', outcome: 'IGNORED', reason: 'USER' });
    await bank.add('gone', { ...saved, amount: '-90.00', removedAt: new Date() });

    const summary = await services.dashboard.getMonthlySummary(userId, JANUARY);
    const { map, closing } = await services.cycles.getOverview(userId, JANUARY);

    expect(summary).toMatchObject({ totalInvestment: '200.00', balance: '800.00' });
    expect(map).toMatchObject({ totalInvestment: '200.00', projectedBalance: '800.00' });
    expect(closing.investedAmount).toBe('200.00');
  });

  it('dates a contribution by the day in Brazil', async () => {
    await bank.add('late', {
      ...saved,
      amount: '-10.00',
      occurredAt: new Date('2027-02-01T01:30:00.000Z'),
    });
    const total = async (month: number) =>
      (await services.dashboard.getMonthlySummary(userId, { month, year: 2027 })).totalInvestment;

    expect([await total(1), await total(2)]).toEqual(['10.00', '0.00']);
  });

  it('does not subtract the same contribution twice when it was also typed', async () => {
    await typed('300.00', '2027-01-10');
    await typed('80.00', '2026-12-10');
    await bank.add('in', { ...saved, amount: '-300.00' });
    const total = async (month: number, year: number) =>
      (await services.dashboard.getMonthlySummary(userId, { month, year })).totalInvestment;

    await save(box('Viagem', '300.00'));
    expect([await total(12, 2026), await total(1, 2027)]).toEqual(['80.00', '300.00']);

    await prisma.investmentConfig.create({ data: { userId, includeManual: true } });
    expect(await total(1, 2027)).toBe('300.00');
  });

  it('pairs a typed contribution with the statement even when the bank has no investments', async () => {
    await typed('300.00', '2027-01-31');
    await typed('300.00', '2027-01-10');
    await typed('45.00', '2027-01-10');
    await bank.add('in', {
      ...saved,
      amount: '-300.00',
      occurredAt: new Date('2027-02-01T15:00:00.000Z'),
    });
    const total = async (month: number) =>
      (await services.dashboard.getMonthlySummary(userId, { month, year: 2027 })).totalInvestment;

    // O aporte do dia 31 é o do extrato, no dia 1º; os outros dois só foram digitados.
    expect([await total(1), await total(2)]).toEqual(['345.00', '300.00']);
  });

  it('shows the balance of the bank, and the typed ones only for months before it', async () => {
    await typed('100.00', '2026-11-01');
    await save(box('Viagem', '500.00'), box('Reserva', '40.00'));

    const overview = await services.investments.getOverview(userId, JANUARY);

    expect(overview.patrimonioFinal).toBe('540.00');
    expect(overview.timeline.map(({ key, patrimonio }) => [key, patrimonio])).toEqual([
      ['2026-11', '100.00'],
      ['2026-12', '100.00'],
      ['2027-01', '540.00'],
    ]);
    expect(overview.manual).toEqual({ counted: false, included: false, value: '100.00' });
    expect(overview.bankPositions).toEqual([
      expect.objectContaining({ name: 'Viagem', balance: '500.00', institution: 'BANK' }),
      expect.objectContaining({ name: 'Reserva', balance: '40.00', financialGoalId: null }),
    ]);

    await services.investments.setIncludeManual(userId, true);
    expect((await services.investments.getOverview(userId, JANUARY)).patrimonioFinal).toBe(
      '640.00',
    );
  });

  it('still tells that typed contributions are left out when every balance is zero', async () => {
    await typed('100.00', '2026-11-01');
    await save(box('Viagem', '500.00'));
    await save(box('Viagem', '0.00'));
    const manual = async () => {
      const overview = await services.investments.getOverview(userId, JANUARY);
      return [overview.bankPositions.length, overview.manual.counted, overview.manual.included];
    };

    expect(await manual()).toEqual([0, false, false]);
    await services.investments.setIncludeManual(userId, true);
    expect(await manual()).toEqual([0, true, true]);

    const { investments } = createMoneyServices(prisma, userId, []);
    expect((await investments.getOverview(userId, JANUARY)).manual.included).toBe(false);
  });

  it('counts each investment in one place only', async () => {
    const goal = await createGoal();
    await typed('100.00', '2026-11-01');
    await save(box('Viagem', '500.00'), box('Reserva', '900.00'));
    expect(await patrimony()).toEqual({ investmentValue: '1400.00', goalReserveValue: '200.00' });

    await link('Reserva', goal.id);
    expect(await patrimony()).toEqual({ investmentValue: '500.00', goalReserveValue: '900.00' });
    expect(await services.goals.list(userId)).toEqual([
      expect.objectContaining({
        currentAmount: '900.00',
        remainingAmount: '100.00',
        progressPercentage: 90,
        bankSources: ['Reserva'],
      }),
    ]);

    await link('Viagem', goal.id);
    expect(await patrimony()).toEqual({ investmentValue: '0.00', goalReserveValue: '1400.00' });
    expect((await services.investments.getOverview(userId, JANUARY)).patrimonioFinal).toBe('0.00');
  });

  it('gives a contribution to the goal that follows it', async () => {
    const goal = await createGoal();
    await prisma.financialGoalContribution.create({
      data: {
        userId,
        financialGoalId: goal.id,
        amount: '60.00',
        contributedAt: new Date('2027-01-10T12:00:00.000Z'),
      },
    });
    await save(box('Reserva Extra', '500.00'));
    await bank.add('goal', {
      ...saved,
      amount: '-60.00',
      description: 'Dinheiro reservado  RESERVA extra',
    });
    await bank.add('other', {
      ...saved,
      amount: '-25.00',
      description: 'Dinheiro reservado Reserva',
    });
    const totals = async () => {
      const { totalInvestment, totalGoalContribution } = await services.dashboard.getMonthlySummary(
        userId,
        JANUARY,
      );
      return [totalInvestment, totalGoalContribution];
    };

    // Antes de ligar, o aporte digitado na meta já diz para onde foi o dinheiro do extrato.
    expect(await totals()).toEqual(['25.00', '60.00']);
    await link('Reserva Extra', goal.id);
    expect(await totals()).toEqual(['25.00', '60.00']);
  });

  it('does not take typed contributions in a goal that follows the bank', async () => {
    const goal = await createGoal();
    await save(box('Reserva', '500.00'));
    await link('Reserva', goal.id);

    await expect(
      services.goals.contribute(userId, goal.id, { amount: '10.00' }),
    ).rejects.toMatchObject({ status: 400 });
    expect((await services.goals.update(userId, goal.id, { targetAmount: '400.00' })).status).toBe(
      'COMPLETED',
    );
  });

  it.each([
    ['deleted', (id: string) => services.goals.remove(userId, id)],
    ['cancelled', (id: string) => services.goals.update(userId, id, { status: 'CANCELLED' })],
  ])('returns the money to investments when the goal is %s', async (_name, end) => {
    const goal = await createGoal();
    await save(box('Reserva', '500.00'));
    await link('Reserva', goal.id);

    await end(goal.id);

    expect(await patrimony()).toEqual({ investmentValue: '500.00', goalReserveValue: '0.00' });
  });

  it('forgets a bank that is no longer connected, and never shows it to someone else', async () => {
    await typed('100.00', '2026-11-01');
    await save(box('Viagem', '500.00'));
    const value = async (itemIds: string[]) =>
      (await createMoneyServices(prisma, userId, itemIds).investments.getOverview(userId, JANUARY))
        .patrimonioFinal;
    const other = (await createTestUser(prisma)).id;

    expect(await value(['another-item'])).toBe('100.00');
    expect((await services.investments.getOverview(other, JANUARY)).bankPositions).toEqual([]);
  });
});
