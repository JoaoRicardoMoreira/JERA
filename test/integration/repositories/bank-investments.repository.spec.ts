import { FinancialGoalStatus } from '@prisma/client';

import { PrismaService } from '../../../src/database/prisma.service';
import { InvestmentData } from '../../../src/modules/bank-sync/investments/bank-investment.mapper';
import { BankInvestmentsRepository } from '../../../src/modules/bank-sync/investments/bank-investments.repository';
import { lockEntries } from '../../../src/modules/bank-sync/entries/entry-links';
import { createTestBank } from '../helpers/bank';
import {
  cleanupDatabase,
  createPrismaService,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

const DECEMBER = new Date('2026-12-22T15:00:00.000Z');
const NEXT_DAY = new Date('2026-12-23T15:00:00.000Z');
const JANUARY = new Date('2027-01-05T15:00:00.000Z');
const item = (key: string, balance: string, overrides: Partial<InvestmentData> = {}) => ({
  key,
  kind: 'RESERVE',
  name: `Cofrinho ${key}`,
  balance,
  investedAmount: null,
  rate: '120.00',
  rateType: 'CDI',
  ...overrides,
});

describeWithTestDatabase('BankInvestmentsRepository integration', () => {
  let prisma: PrismaService;
  let repository: BankInvestmentsRepository;
  let owner: { userId: string; itemIds: string[] };
  let connectionId: string;

  beforeAll(async () => {
    prisma = await createPrismaService();
    repository = new BankInvestmentsRepository(prisma);
  });

  beforeEach(async () => {
    const userId = (await createTestUser(prisma)).id;
    connectionId = (await createTestBank(prisma, userId)).connectionId;
    owner = { userId, itemIds: [`item-${userId}`] };
  });

  afterEach(async () => {
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  const ANSWERED = { reserves: true, investments: true };
  const save = (items: InvestmentData[], now = DECEMBER, answered = ANSWERED) =>
    repository.save(owner, connectionId, items, now, answered);
  const balances = async () =>
    Object.fromEntries(
      (await prisma.bankInvestment.findMany({ orderBy: { key: 'asc' } })).map((row) => [
        row.key,
        row.balance.toFixed(2),
      ]),
    );
  const idOf = async (key: string) =>
    (await prisma.bankInvestment.findFirstOrThrow({ where: { connectionId, key } })).id;
  const createGoal = (overrides = {}) =>
    prisma.financialGoal.create({
      data: {
        userId: owner.userId,
        name: 'Reserva',
        targetAmount: '1000.00',
        currentAmount: '200.00',
        ...overrides,
      },
    });
  const statusOf = async (id: string) =>
    (await prisma.financialGoal.findUniqueOrThrow({ where: { id } })).status;

  it('stores, updates without duplicating, and leaves out what was already withdrawn', async () => {
    await save([item('a', '100.00'), item('empty', '0.00')]);
    await save([item('a', '150.00', { name: 'Novo nome' }), item('b', '30.00')]);

    expect(await balances()).toEqual({ a: '150.00', b: '30.00' });
    expect(await prisma.bankInvestment.findFirst({ where: { key: 'a' } })).toMatchObject({
      name: 'Novo nome',
    });
  });

  it('keeps the last balance of each month', async () => {
    await save([item('a', '100.00')]);
    await save([item('a', '110.00')]);
    await save([item('a', '150.00')], JANUARY);

    const months = await prisma.bankInvestmentMonth.findMany({ orderBy: { year: 'asc' } });
    expect(months.map(({ year, month, balance }) => [year, month, balance.toFixed(2)])).toEqual([
      [2026, 12, '110.00'],
      [2027, 1, '150.00'],
    ]);
  });

  it('only takes a missing investment to zero when it is still missing on another day', async () => {
    await save([item('a', '100.00')]);
    await save([]);
    await save([]);
    expect(await balances()).toEqual({ a: '100.00' });

    await save([], NEXT_DAY);
    expect(await balances()).toEqual({ a: '0.00' });

    await save([item('a', '90.00')], NEXT_DAY);
    expect(await balances()).toEqual({ a: '90.00' });
    await save([], JANUARY);
    expect(await balances()).toEqual({ a: '90.00' });
  });

  it('keeps the balance of what the bank did not answer about, however many days pass', async () => {
    const stock = item('stock', '50.00', { kind: 'EQUITY' });
    const noReserves = { reserves: false, investments: true };
    await save([item('box', '100.00'), stock, item('empty', '10.00')]);
    await save([item('box', '100.00'), stock, item('empty', '0.00')]);

    expect(await save([], DECEMBER, noReserves)).toEqual({ unconfirmed: 1 });
    expect(await save([], NEXT_DAY, noReserves)).toEqual({ unconfirmed: 1 });
    expect(await balances()).toEqual({ box: '100.00', empty: '0.00', stock: '0.00' });

    // A ausência só começa a contar quando o banco volta a responder.
    expect(await save([], JANUARY)).toEqual({ unconfirmed: 0 });
    expect(await balances()).toMatchObject({ box: '100.00' });
  });

  it('waits for a running import instead of failing to link a goal', async () => {
    const goal = await createGoal();
    await save([item('a', '300.00')]);
    const id = await idOf('a');
    let linking: Promise<void> | undefined;

    await prisma.$transaction(
      async (tx) => {
        await lockEntries(tx, owner.userId);
        linking = repository.linkGoal(owner, id, goal.id);
        linking.catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 5_500));
      },
      { timeout: 10_000 },
    );

    await expect(linking).resolves.toBeUndefined();
  }, 15_000);

  it('completes and reopens the goal that follows it, and keeps the link on every sync', async () => {
    const goal = await createGoal();
    await save([item('a', '900.00')]);
    await repository.linkGoal(owner, await idOf('a'), goal.id);
    expect(await statusOf(goal.id)).toBe(FinancialGoalStatus.ACTIVE);

    await save([item('a', '1000.00')]);
    expect(await statusOf(goal.id)).toBe(FinancialGoalStatus.COMPLETED);

    await save([item('a', '700.00')]);
    expect(await statusOf(goal.id)).toBe(FinancialGoalStatus.ACTIVE);
    expect(Number((await createGoal()).currentAmount)).toBe(200);
  });

  it('gives the goal back its own value when unlinked', async () => {
    const goal = await createGoal({ currentAmount: '1000.00', status: 'COMPLETED' });
    await save([item('a', '300.00')]);
    const id = await idOf('a');

    await repository.linkGoal(owner, id, goal.id);
    expect(await statusOf(goal.id)).toBe(FinancialGoalStatus.ACTIVE);
    await repository.linkGoal(owner, id, null);
    expect(await statusOf(goal.id)).toBe(FinancialGoalStatus.COMPLETED);
  });

  it('refuses goals and investments that are not available to the person', async () => {
    await save([item('a', '300.00')]);
    const id = await idOf('a');
    const other = (await createTestUser(prisma)).id;
    const unavailable = [
      await createGoal({ userId: other }),
      await createGoal({ deletedAt: new Date() }),
      await createGoal({ status: 'CANCELLED' }),
    ];

    for (const goal of unavailable) {
      await expect(repository.linkGoal(owner, id, goal.id)).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      repository.linkGoal({ userId: other, itemIds: owner.itemIds }, id, null),
    ).rejects.toMatchObject({ status: 404 });
  });
});
