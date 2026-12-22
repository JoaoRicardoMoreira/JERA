import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { BankStatementRepository } from '../bank-statement.repository';
import { BankStatementService } from '../bank-statement.service';
import { BankSyncSettings } from '../bank-sync.settings';

const NOW = new Date('2026-12-22T15:00:00.000Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);
const hours = (count: number) => ago(count * 60);
const settings: BankSyncSettings = {
  userId: 'user-1',
  clientId: 'client-id',
  clientSecret: 'client-secret',
  itemIds: ['item-1', 'item-2'],
  secretExpiresOn: null,
  startDate: '2027-01-01',
};
const account = (name: string, overrides = {}) => ({
  id: `id-${name}`,
  pluggyId: `pluggy-${name}`,
  type: 'BANK',
  name,
  balance: new Prisma.Decimal('100.5'),
  reservedBalance: new Prisma.Decimal(0),
  creditLimit: null,
  availableLimit: null,
  dueDate: null,
  lastSyncedAt: hours(1),
  ...overrides,
});
const connection = (itemId: string, overrides = {}) => ({
  itemId,
  errorCode: null,
  dataUpdatedAt: hours(3),
  lastSyncedAt: hours(1),
  accounts: [account(`Conta ${itemId.at(-1)}`)],
  ...overrides,
});

describe('BankStatementService', () => {
  const repository = {
    findSync: jest.fn(),
    findConnections: jest.fn(),
    findAccount: jest.fn(),
    findMovements: jest.fn(),
    findPending: jest.fn(),
  };
  const service = new BankStatementService(repository as unknown as BankStatementRepository);

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: NOW });
    repository.findSync.mockResolvedValue({
      runningSince: null,
      lastAttemptAt: hours(2),
      errorCode: null,
    });
    repository.findConnections.mockResolvedValue([connection('item-1'), connection('item-2')]);
    repository.findPending.mockResolvedValue([]);
  });

  afterEach(() => jest.useRealTimers());

  const status = (overrides: Partial<BankSyncSettings> = {}) =>
    service.getStatus({ ...settings, ...overrides });

  describe('entries', () => {
    it('starts on the configured date until turned on, then keeps its own', async () => {
      const sync = { runningSince: null, lastAttemptAt: null, errorCode: null };
      repository.findSync.mockResolvedValue({ ...sync, entriesFrom: null });
      expect((await status({ startDate: '2027-03-01' })).entries).toMatchObject({
        active: false,
        startDate: '2027-03-01',
      });

      repository.findSync.mockResolvedValue({
        ...sync,
        entriesFrom: new Date('2027-01-01T03:00:00.000Z'),
      });
      expect((await status({ startDate: '2027-03-01' })).entries).toMatchObject({
        active: true,
        startDate: '2027-01-01',
      });
    });

    it('tells when entries failed without blaming the bank', async () => {
      repository.findSync.mockResolvedValue({
        runningSince: null,
        lastAttemptAt: hours(2),
        errorCode: 'ENTRIES_FAILED',
      });

      const result = await status();

      expect(result.entries.failed).toBe(true);
      expect(result.problems).toEqual([]);
      expect(result.keys).toBe('OK');
    });
  });

  describe('sync', () => {
    const connections = (first: Date | null, second: Date | null) => [
      connection('item-1', { lastSyncedAt: first }),
      connection('item-2', { lastSyncedAt: second }),
    ];

    it.each([
      ['every bank is fresh', connections(hours(11), hours(11)), {}, false],
      ['one bank is old', connections(hours(1), hours(13)), {}, true],
      ['one bank never synced', connections(hours(1), null), {}, true],
      ['a configured bank has no connection yet', [connection('item-1')], {}, true],
      [
        'it was tried less than an hour ago',
        connections(hours(13), null),
        { lastAttemptAt: ago(30) },
        false,
      ],
      ['it is running', connections(hours(13), null), { runningSince: ago(1) }, false],
      ['the running one got stuck', connections(hours(13), null), { runningSince: ago(11) }, true],
    ])('tells whether it is due when %s', async (_name, found, sync, expected) => {
      repository.findConnections.mockResolvedValue(found);
      repository.findSync.mockResolvedValue({
        runningSince: null,
        lastAttemptAt: hours(2),
        errorCode: null,
        ...sync,
      });

      expect((await status()).syncDue).toBe(expected);
    });

    it('is due before the first sync', async () => {
      repository.findSync.mockResolvedValue(null);
      repository.findConnections.mockResolvedValue([]);

      expect(await status()).toMatchObject({
        syncing: false,
        syncDue: true,
        lastSyncedAt: null,
        accounts: [],
        problems: [],
      });
    });

    it('reports the oldest successful sync', async () => {
      repository.findConnections.mockResolvedValue(connections(hours(1), hours(5)));

      expect((await status()).lastSyncedAt).toEqual(hours(5));
    });
  });

  describe('keys', () => {
    it.each([
      [null, 'OK', null],
      ['2027-01-07', 'OK', '2027-01-07'],
      ['2027-01-06', 'EXPIRING', '2027-01-06'],
      ['2026-12-23', 'EXPIRING', '2026-12-23'],
      ['2026-12-22', 'EXPIRED', '2026-12-22'],
      ['2026-12-01', 'EXPIRED', '2026-12-01'],
    ])('expiring on %s is %s', async (day, keys, keysExpireOn) => {
      const secretExpiresOn = day ? new Date(`${day}T00:00:00.000Z`) : null;

      expect(await status({ secretExpiresOn })).toMatchObject({ keys, keysExpireOn });
    });

    it('reports keys refused in the last sync', async () => {
      repository.findSync.mockResolvedValue({
        runningSince: null,
        lastAttemptAt: hours(2),
        errorCode: 'KEYS_REJECTED',
      });

      expect((await status()).keys).toBe('REJECTED');
    });
  });

  it('groups problems by kind, naming each account once', async () => {
    repository.findConnections.mockResolvedValue([
      connection('item-1', {
        errorCode: 'NEEDS_AUTHORIZATION',
        accounts: [account('Banco A'), account('Banco A', { id: 'card', type: 'CREDIT' })],
      }),
      connection('item-2', { errorCode: 'ITEM_NOT_FOUND', accounts: [] }),
    ]);

    const result = await status();

    expect(result.problems).toEqual([
      { code: 'NEEDS_AUTHORIZATION', accountNames: ['Banco A'] },
      { code: 'ITEM_NOT_FOUND', accountNames: [] },
    ]);
    expect(result.accounts.map((item) => item.problem)).toEqual([
      'NEEDS_AUTHORIZATION',
      'NEEDS_AUTHORIZATION',
    ]);
  });

  it('warns about every account when Pluggy itself did not answer', async () => {
    repository.findSync.mockResolvedValue({
      runningSince: null,
      lastAttemptAt: hours(2),
      errorCode: 'UNAVAILABLE',
    });
    repository.findConnections.mockResolvedValue([
      connection('item-1', { errorCode: 'UNAVAILABLE' }),
      connection('item-2'),
    ]);

    expect((await status()).problems).toEqual([
      { code: 'UNAVAILABLE', accountNames: ['Conta 1', 'Conta 2'] },
    ]);
  });

  it('returns accounts with money as text and nothing internal', async () => {
    const result = await status();

    expect(result.accounts[0]).toEqual({
      id: 'id-Conta 1',
      type: 'BANK',
      name: 'Conta 1',
      balance: '100.50',
      reservedBalance: '0.00',
      creditLimit: null,
      availableLimit: null,
      dueDate: null,
      dataUpdatedAt: hours(3),
      problem: null,
    });
    expect(JSON.stringify(result)).not.toMatch(/item-|pluggy|client-/i);
  });

  it('marks an account that stopped coming, with its own date and after the others', async () => {
    const old = hours(48);
    repository.findConnections.mockResolvedValue([
      connection('item-1', {
        accounts: [account('Cartão antigo', { lastSyncedAt: old }), account('Conta atual')],
      }),
      connection('item-2'),
    ]);

    const { accounts, problems } = await status();

    expect(accounts.map((item) => [item.name, item.problem, item.dataUpdatedAt])).toEqual([
      ['Conta atual', null, hours(3)],
      ['Conta 2', null, hours(3)],
      ['Cartão antigo', 'MISSING', old],
    ]);
    expect(problems).toEqual([]);
  });

  it('does not mark accounts when the last sync of the bank was incomplete', async () => {
    repository.findConnections.mockResolvedValue([
      connection('item-1', {
        errorCode: 'UNAVAILABLE',
        lastSyncedAt: hours(5),
        accounts: [
          account('Falhou', { lastSyncedAt: hours(5) }),
          account('Atualizou', { lastSyncedAt: hours(1) }),
        ],
      }),
    ]);

    expect((await status()).accounts.map((item) => item.problem)).toEqual([
      'UNAVAILABLE',
      'UNAVAILABLE',
    ]);
  });

  describe('movements', () => {
    const query = { accountId: 'account-1', month: 12, year: 2026, page: 2, limit: 50 };

    it('lists the local month without internal fields', async () => {
      const meta = { page: 2 };
      const totals = { received: '0.00', spent: '20.00' };
      repository.findAccount.mockResolvedValue({ id: 'account-1' });
      repository.findMovements.mockResolvedValue({
        items: [
          {
            id: 'movement-1',
            pluggyId: 'pluggy-1',
            occurredAt: NOW,
            description: 'Loja Exemplo',
            amount: new Prisma.Decimal('-20'),
            status: 'POSTED',
            installmentNumber: 3,
            totalInstallments: 10,
            outcome: 'COUNTED',
            needsReview: false,
            reason: 'PURCHASE',
            transactionId: 'entry-1',
            createdEntry: true,
            decidedByUser: false,
            account: { name: 'Conta 1' },
            transaction: { categoryId: 'category-1', category: { name: 'Mercado' } },
          },
        ],
        meta,
        totals,
      });

      await expect(service.getMovements(settings, query)).resolves.toEqual({
        items: [
          {
            id: 'movement-1',
            occurredAt: NOW,
            description: 'Loja Exemplo',
            amount: '-20.00',
            status: 'POSTED',
            installmentNumber: 3,
            totalInstallments: 10,
            outcome: 'COUNTED',
            needsReview: false,
            reason: 'PURCHASE',
            transactionId: 'entry-1',
            categoryId: 'category-1',
            categoryName: 'Mercado',
            linked: false,
            merchantKey: 'loja exemplo',
          },
        ],
        meta,
        totals,
      });
      expect(repository.findAccount).toHaveBeenCalledWith(
        'user-1',
        ['item-1', 'item-2'],
        'account-1',
      );
      expect(repository.findMovements).toHaveBeenCalledWith(
        'account-1',
        {
          gte: new Date('2026-12-01T03:00:00.000Z'),
          lt: new Date('2027-01-01T03:00:00.000Z'),
        },
        { page: 2, limit: 50 },
      );
    });

    it('refuses an account that is not visible', async () => {
      repository.findAccount.mockResolvedValue(null);

      await expect(service.getMovements(settings, query)).rejects.toThrow(NotFoundException);
      expect(repository.findMovements).not.toHaveBeenCalled();
    });
  });
});
