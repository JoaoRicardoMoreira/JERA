import { PrismaService } from '../../../src/database/prisma.service';
import { BankSyncRepository } from '../../../src/modules/bank-sync/bank-sync.repository';
import { AccountData, MovementData } from '../../../src/modules/bank-sync/pluggy/pluggy.mapper';
import {
  cleanupDatabase,
  createPrismaService,
  createTestUser,
  describeWithTestDatabase,
} from '../helpers/database';

const FROM = new Date('2026-10-23T03:00:00.000Z');
const NOW = new Date('2026-12-22T15:00:00.000Z');
const account: AccountData = {
  pluggyId: 'acc-1',
  type: 'BANK',
  name: 'Conta Exemplo',
  balance: '100.00',
  reservedBalance: '10.00',
  creditLimit: null,
  availableLimit: null,
  dueDate: null,
};
const movement = (pluggyId: string, overrides: Partial<MovementData> = {}): MovementData => ({
  pluggyId,
  occurredAt: new Date('2026-12-10T14:30:00.000Z'),
  description: `Compra ${pluggyId}`,
  amount: '-20.00',
  status: 'POSTED',
  operationType: 'PIX',
  pluggyCategory: null,
  isOwnTransfer: false,
  isPersonTransfer: false,
  installmentNumber: null,
  totalInstallments: null,
  purchasedAt: null,
  billDate: null,
  ...overrides,
});

describeWithTestDatabase('BankSyncRepository integration', () => {
  let prisma: PrismaService;
  let repository: BankSyncRepository;
  let userId: string;
  let connectionId: string;

  beforeAll(async () => {
    prisma = await createPrismaService();
    repository = new BankSyncRepository(prisma);
  });

  beforeEach(async () => {
    userId = (await createTestUser(prisma)).id;
    connectionId = (await repository.saveConnection(userId, 'item-1', { errorCode: null })).id;
  });

  afterEach(async () => {
    await cleanupDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  const save = (movements: MovementData[], now = NOW, data = account) =>
    repository.saveAccount(connectionId, data, movements, FROM, now);
  const rows = () => prisma.bankMovement.findMany({ orderBy: { pluggyId: 'asc' } });

  it('lets only one sync run at a time', async () => {
    const claims = await Promise.all([
      repository.claim(userId, NOW),
      repository.claim(userId, NOW),
      repository.claim(userId, NOW),
    ]);
    expect(claims.filter(Boolean)).toHaveLength(1);

    await repository.release(userId, 'KEYS_REJECTED');
    expect(await prisma.bankSync.findUnique({ where: { userId } })).toMatchObject({
      runningSince: null,
      lastAttemptAt: NOW,
      errorCode: 'KEYS_REJECTED',
    });
    expect(await repository.claim(userId, NOW)).toBe(true);
  });

  it('takes over a lock older than 10 minutes', async () => {
    const after = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    await repository.claim(userId, NOW);

    expect(await repository.claim(userId, after(9))).toBe(false);
    expect(await repository.claim(userId, after(11))).toBe(true);
  });

  it('keeps the last good dates when a later sync of the bank fails', async () => {
    const dates = { dataUpdatedAt: new Date('2026-12-22T11:31:00.000Z'), syncedAt: NOW };
    await repository.saveConnection(userId, 'item-1', { errorCode: null, ...dates });
    await repository.saveConnection(userId, 'item-1', { errorCode: 'NEEDS_AUTHORIZATION' });

    expect(await prisma.bankConnection.findMany()).toEqual([
      expect.objectContaining({
        id: connectionId,
        errorCode: 'NEEDS_AUTHORIZATION',
        dataUpdatedAt: dates.dataUpdatedAt,
        lastSyncedAt: NOW,
      }),
    ]);
  });

  it('saves the same data twice without changing anything', async () => {
    const data = [
      movement('a'),
      movement('b', {
        installmentNumber: 2,
        totalInstallments: 10,
        purchasedAt: new Date('2026-11-02T12:00:00.000Z'),
      }),
    ];

    expect(await save(data)).toEqual({ created: 2, updated: 0, removed: 0 });
    const before = await rows();
    expect(await save(data)).toEqual({ created: 0, updated: 0, removed: 0 });

    expect(await rows()).toEqual(before);
    expect(await repository.findAccountSync('acc-1')).toEqual({ lastSyncedAt: NOW });
    expect(await repository.findAccountSync('unknown')).toBeNull();
  });

  it('keeps the row when the pluggy id changes', async () => {
    await save([movement('old', { description: 'LOJA*AB', status: 'PENDING' })]);
    const [before] = await rows();

    expect(await save([movement('new', { description: 'LOJA*ABCDEF' })])).toEqual({
      created: 0,
      updated: 1,
      removed: 0,
    });

    expect(await rows()).toEqual([
      expect.objectContaining({
        id: before.id,
        pluggyId: 'new',
        description: 'LOJA*ABCDEF',
        status: 'POSTED',
      }),
    ]);
  });

  it('removes only after missing on two different days, and brings back what returns', async () => {
    const other = movement('other', { amount: '-1.00' });
    const gone = async () => (await rows()).find((row) => row.pluggyId === 'gone');
    await save([movement('gone'), other]);

    const firstMiss = new Date('2026-12-23T15:00:00.000Z');
    expect((await save([other], firstMiss)).removed).toBe(0);
    // 02:00 UTC do dia 24 ainda é dia 23 em São Paulo.
    expect((await save([other], new Date('2026-12-24T02:00:00.000Z'))).removed).toBe(0);
    expect(await gone()).toMatchObject({ missingSince: firstMiss, removedAt: null });

    const secondMiss = new Date('2026-12-24T15:00:00.000Z');
    expect((await save([other], secondMiss)).removed).toBe(1);
    expect(await gone()).toMatchObject({ removedAt: secondMiss });

    await save([movement('gone'), other], new Date('2026-12-25T15:00:00.000Z'));
    expect(await gone()).toMatchObject({ missingSince: null, removedAt: null });
  });

  it('ignores missing movements before the window', async () => {
    const old = movement('old', { occurredAt: new Date('2026-10-22T20:00:00.000Z') });
    await save([old, movement('a')]);
    await save([movement('a')], new Date('2026-12-23T15:00:00.000Z'));

    expect(await rows()).toEqual([
      expect.objectContaining({ pluggyId: 'a' }),
      expect.objectContaining({ pluggyId: 'old', missingSince: null }),
    ]);
  });

  it('saves nothing when part of the account fails', async () => {
    await save([movement('a')]);
    const before = await rows();

    await expect(
      save(
        [movement('a', { description: 'Outro nome' }), movement('b', { amount: '9'.repeat(20) })],
        new Date('2026-12-23T15:00:00.000Z'),
        { ...account, balance: '999.00' },
      ),
    ).rejects.toThrow();

    expect(await rows()).toEqual(before);
    const saved = await prisma.bankAccount.findUniqueOrThrow({ where: { pluggyId: 'acc-1' } });
    expect(saved.balance.toFixed(2)).toBe('100.00');
    expect(saved.lastSyncedAt).toEqual(NOW);
  });

  it('refuses an empty list for an account with movements in the window', async () => {
    expect(await save([])).toEqual({ created: 0, updated: 0, removed: 0 });
    await save([movement('a')]);

    await expect(save([], new Date('2026-12-23T15:00:00.000Z'))).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(await rows()).toEqual([expect.objectContaining({ missingSince: null })]);
  });
});
