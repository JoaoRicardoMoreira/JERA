import { Logger } from '@nestjs/common';

import { BankSyncRepository } from '../bank-sync.repository';
import { BankSyncService } from '../bank-sync.service';
import { BankSyncSettings } from '../bank-sync.settings';
import { EntriesService } from '../entries/entries.service';
import { BankInvestmentsRepository } from '../investments/bank-investments.repository';
import { PluggyClient, PluggyError } from '../pluggy/pluggy.client';

const NOW = new Date('2026-12-22T15:00:00.000Z');
const settings: BankSyncSettings = {
  userId: 'user-1',
  clientId: 'client-id',
  clientSecret: 'client-secret',
  itemIds: ['item-1'],
  secretExpiresOn: null,
  startDate: '2027-01-01',
};
const account = { id: 'acc-1', type: 'BANK', name: 'Conta Exemplo', balance: 1234.56 };
const transaction = {
  id: 'tx-1',
  date: '2026-12-10T14:30:00.000Z',
  description: 'Pix Fulano',
  amount: -98.76,
  type: 'DEBIT',
};

describe('BankSyncService', () => {
  const session = {
    getItem: jest.fn(),
    getAccounts: jest.fn(),
    getTransactions: jest.fn(),
    getInvestments: jest.fn(),
  };
  const client = { authenticate: jest.fn() };
  const repository = {
    claim: jest.fn(),
    release: jest.fn(),
    saveConnection: jest.fn(),
    findAccountSync: jest.fn(),
    saveAccount: jest.fn(),
  };
  const entries = { importEntries: jest.fn() };
  const investments = { save: jest.fn() };
  const service = new BankSyncService(
    client as unknown as PluggyClient,
    repository as unknown as BankSyncRepository,
    entries as unknown as EntriesService,
    investments as unknown as BankInvestmentsRepository,
  );
  const logs: unknown[] = [];

  beforeEach(() => {
    jest.resetAllMocks();
    jest.useFakeTimers({ now: NOW });
    logs.length = 0;
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logs.push(...args);
      });
    }
    client.authenticate.mockResolvedValue(session);
    session.getItem.mockResolvedValue({
      status: 'UPDATED',
      executionStatus: 'SUCCESS',
      lastUpdatedAt: '2026-12-22T11:31:00.000Z',
    });
    session.getAccounts.mockResolvedValue([account]);
    session.getTransactions.mockResolvedValue([transaction]);
    session.getInvestments.mockResolvedValue([]);
    investments.save.mockResolvedValue({ unconfirmed: 0 });
    repository.claim.mockResolvedValue(true);
    repository.saveConnection.mockResolvedValue({ id: 'connection-1' });
    repository.findAccountSync.mockResolvedValue(null);
    repository.saveAccount.mockResolvedValue({ created: 1, updated: 0, removed: 0 });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const lastSaved = (itemId: string) =>
    repository.saveConnection.mock.calls.filter(([, id]) => id === itemId).at(-1)?.[2];

  it.each([
    ['12 months the first time', null, '2025-12-22'],
    ['60 days after', new Date('2026-12-22T09:00:00.000Z'), '2026-10-23'],
    [
      '60 days before the last sync after a long pause',
      new Date('2026-09-22T15:00:00Z'),
      '2026-07-24',
    ],
    ['never more than 12 months', new Date('2025-06-01T15:00:00.000Z'), '2025-12-22'],
  ])('fetches %s', async (_name, lastSyncedAt, from) => {
    repository.findAccountSync.mockResolvedValue(lastSyncedAt && { lastSyncedAt });

    await service.run(settings);

    expect(session.getTransactions).toHaveBeenCalledWith('acc-1', from);
    expect(repository.saveAccount).toHaveBeenCalledWith(
      'connection-1',
      expect.objectContaining({ pluggyId: 'acc-1' }),
      [expect.objectContaining({ pluggyId: 'tx-1', amount: '-98.76' })],
      new Date(`${from}T03:00:00.000Z`),
      NOW,
    );
  });

  it('records the date of the data only when every account was saved', async () => {
    await service.run(settings);

    expect(lastSaved('item-1')).toEqual({
      errorCode: null,
      dataUpdatedAt: new Date('2026-12-22T11:31:00.000Z'),
      syncedAt: NOW,
    });
    expect(repository.release).toHaveBeenCalledWith('user-1', null);
  });

  it('imports entries once, after every account', async () => {
    session.getAccounts.mockResolvedValue([account, { ...account, id: 'acc-2' }]);

    await service.run(settings);

    expect(entries.importEntries).toHaveBeenCalledTimes(1);
    expect(entries.importEntries).toHaveBeenCalledWith('user-1');
    expect(entries.importEntries.mock.invocationCallOrder[0]).toBeGreaterThan(
      repository.saveAccount.mock.invocationCallOrder[1],
    );
  });

  it('keeps the statement and reports when entries fail', async () => {
    entries.importEntries.mockRejectedValue(new Error('Pix Fulano 98.76'));

    await service.run(settings);

    expect(lastSaved('item-1')).toMatchObject({ errorCode: null, syncedAt: NOW });
    expect(repository.release).toHaveBeenCalledWith('user-1', 'ENTRIES_FAILED');
    expect(JSON.stringify(logs)).not.toMatch(/Fulano|98\.76/);
  });

  it('does not import when the keys are rejected', async () => {
    client.authenticate.mockRejectedValue(new PluggyError('KEYS_REJECTED'));

    await service.run(settings);

    expect(entries.importEntries).not.toHaveBeenCalled();
  });

  it('dates every account of a complete sync like the bank itself', async () => {
    session.getAccounts.mockResolvedValue([account, { ...account, id: 'acc-2' }]);
    repository.saveAccount.mockImplementation(async () => {
      jest.setSystemTime(Date.now() + 5_000);
      return { created: 0, updated: 0, removed: 0 };
    });

    await service.run(settings);

    const dates = repository.saveAccount.mock.calls.map((call) => call[4]);
    expect(dates).toEqual([NOW, NOW]);
    expect(lastSaved('item-1').syncedAt).toEqual(NOW);
  });

  describe('when the bank delivered only part of the data', () => {
    const partial = (statusDetail: object) =>
      session.getItem.mockResolvedValue({
        status: 'UPDATED',
        executionStatus: 'PARTIAL_SUCCESS',
        lastUpdatedAt: '2026-12-22T11:31:00.000Z',
        statusDetail,
      });
    const updated = { isUpdated: true, lastUpdatedAt: '2026-12-22T11:31:00.000Z' };

    it('saves what came, warns and uses the date of the oldest part', async () => {
      partial({
        accounts: { isUpdated: false, lastUpdatedAt: '2026-12-10T10:00:00.000Z' },
        transactions: { isUpdated: false, lastUpdatedAt: '2026-12-01T10:00:00.000Z' },
      });

      await service.run(settings);

      expect(repository.saveAccount).toHaveBeenCalledTimes(1);
      expect(lastSaved('item-1')).toEqual({
        errorCode: 'PARTIAL',
        dataUpdatedAt: new Date('2026-12-01T10:00:00.000Z'),
        syncedAt: NOW,
      });
    });

    it('does not invent a date for a part that never came', async () => {
      partial({ accounts: updated, transactions: { isUpdated: false, lastUpdatedAt: null } });

      await service.run(settings);

      expect(lastSaved('item-1')).toEqual({
        errorCode: 'PARTIAL',
        dataUpdatedAt: undefined,
        syncedAt: NOW,
      });
    });

    it('ignores parts the statement does not show', async () => {
      const failed = { isUpdated: false, lastUpdatedAt: null };
      partial({
        accounts: updated,
        transactions: updated,
        investments: failed,
        creditCards: failed,
      });

      await service.run(settings);

      expect(lastSaved('item-1')).toMatchObject({ errorCode: null });
    });

    it('warns about cards when the bank has one', async () => {
      session.getAccounts.mockResolvedValue([account, { ...account, id: 'card', type: 'CREDIT' }]);
      partial({
        accounts: updated,
        creditCards: { isUpdated: false, lastUpdatedAt: '2026-12-02T10:00:00.000Z' },
      });

      await service.run(settings);

      expect(lastSaved('item-1')).toMatchObject({
        errorCode: 'PARTIAL',
        dataUpdatedAt: new Date('2026-12-02T10:00:00.000Z'),
      });
    });
  });

  it('does not take an answer without accounts for a complete sync', async () => {
    session.getAccounts.mockResolvedValue([]);

    await service.run(settings);

    expect(lastSaved('item-1')).toEqual({ errorCode: 'UNAVAILABLE' });
  });

  it('continues with the other accounts when one fails, without marking the bank as synced', async () => {
    session.getAccounts.mockResolvedValue([account, { ...account, id: 'acc-2' }]);
    session.getTransactions
      .mockRejectedValueOnce(new PluggyError('UNAVAILABLE'))
      .mockResolvedValueOnce([transaction]);

    await service.run(settings);

    expect(repository.saveAccount).toHaveBeenCalledTimes(1);
    expect(lastSaved('item-1')).toEqual({ errorCode: 'UNAVAILABLE' });
  });

  it('continues when one bank fails', async () => {
    session.getItem.mockRejectedValueOnce(new PluggyError('ITEM_NOT_FOUND'));

    await service.run({ ...settings, itemIds: ['missing', 'item-1'] });

    expect(lastSaved('missing')).toEqual({ errorCode: 'ITEM_NOT_FOUND' });
    expect(lastSaved('item-1')).toMatchObject({ errorCode: null, syncedAt: NOW });
    expect(repository.release).toHaveBeenCalledWith('user-1', null);
  });

  it.each([
    [
      { status: 'LOGIN_ERROR', executionStatus: 'USER_AUTHORIZATION_REVOKED' },
      'NEEDS_AUTHORIZATION',
    ],
    [{ status: 'WAITING_USER_INPUT' }, 'NEEDS_AUTHORIZATION'],
    [{ status: 'WAITING_USER_ACTION' }, 'NEEDS_AUTHORIZATION'],
    [{ status: 'OUTDATED', executionStatus: 'USER_AUTHORIZATION_EXPIRED' }, 'NEEDS_AUTHORIZATION'],
    [{ status: 'OUTDATED', executionStatus: 'SITE_NOT_AVAILABLE' }, 'UNAVAILABLE'],
    [{ status: 'UPDATING', executionStatus: 'ACCOUNTS_IN_PROGRESS' }, 'UPDATING'],
  ])('does not fetch when the bank is %p', async (item, errorCode) => {
    session.getItem.mockResolvedValue(item);

    await service.run(settings);

    expect(lastSaved('item-1')).toEqual({ errorCode });
    expect(session.getAccounts).not.toHaveBeenCalled();
  });

  it('records rejected keys and releases the lock', async () => {
    client.authenticate.mockRejectedValue(new PluggyError('KEYS_REJECTED'));

    await service.run(settings);

    expect(repository.release).toHaveBeenCalledWith('user-1', 'KEYS_REJECTED');
    expect(repository.saveConnection).not.toHaveBeenCalled();
  });

  it('releases the lock on an unexpected error and never rejects', async () => {
    repository.saveConnection.mockRejectedValue(new Error('database is down'));
    repository.release.mockRejectedValue(new Error('database is down'));

    await expect(service.run(settings)).resolves.toBeUndefined();

    expect(repository.release).toHaveBeenCalledWith('user-1', 'UNAVAILABLE');
  });

  it('answers before the sync ends and does not start a second one', async () => {
    client.authenticate.mockReturnValue(new Promise(() => undefined));
    await expect(service.start(settings)).resolves.toEqual({ started: true });

    repository.claim.mockResolvedValue(false);
    await expect(service.start(settings)).resolves.toEqual({ started: false });
    expect(client.authenticate).toHaveBeenCalledTimes(1);
  });

  it('logs counts and codes only', async () => {
    session.getItem.mockRejectedValueOnce(new Error('item-0 client-secret'));
    repository.saveAccount
      .mockRejectedValueOnce(new Error('Pix Fulano 98.76'))
      .mockResolvedValue({ created: 1, updated: 0, removed: 0 });
    session.getAccounts.mockResolvedValue([account, account]);

    await service.run({ ...settings, itemIds: ['item-0', 'item-1'] });

    expect(logs.length).toBeGreaterThan(0);
    expect(logs.map(String).join(' ')).not.toMatch(
      /item-|acc-|tx-|Fulano|Conta Exemplo|98\.76|1234|client-/,
    );
  });

  describe('investments', () => {
    const cdb = { id: 'cdb', type: 'FIXED_INCOME', name: 'CDB', balance: 50, amountOriginal: 40 };

    it('saves savings boxes and investments together, after the accounts', async () => {
      session.getAccounts.mockResolvedValue([
        {
          ...account,
          bankData: { reservedBalances: [{ name: 'Viagem', availableAmounts: [{ amount: 10 }] }] },
        },
      ]);
      session.getInvestments.mockResolvedValue([cdb]);

      await service.run(settings);

      expect(investments.save).toHaveBeenCalledTimes(1);
      expect(investments.save).toHaveBeenCalledWith(
        settings,
        'connection-1',
        [
          expect.objectContaining({ kind: 'RESERVE', balance: '10.00' }),
          expect.objectContaining({ kind: 'FIXED_INCOME', balance: '50.00' }),
        ],
        NOW,
        { reserves: true, investments: true },
      );
    });

    it('warns when the bank stops talking about money it had shown', async () => {
      investments.save.mockResolvedValueOnce({ unconfirmed: 1 });

      await service.run(settings);

      expect(investments.save.mock.calls[0][4]).toEqual({ reserves: false, investments: false });
      expect(lastSaved('item-1')).toEqual({ errorCode: 'UNAVAILABLE' });
    });

    it('keeps the statement and the previous balances when the bank does not answer', async () => {
      session.getInvestments.mockRejectedValue(new PluggyError('UNAVAILABLE'));

      await service.run(settings);

      expect(investments.save).not.toHaveBeenCalled();
      expect(repository.saveAccount).toHaveBeenCalled();
      expect(entries.importEntries).toHaveBeenCalled();
      expect(lastSaved('item-1')).toEqual({ errorCode: 'UNAVAILABLE' });
    });

    const outdated = (lastUpdatedAt: string | null) =>
      session.getItem.mockResolvedValue({
        status: 'UPDATED',
        lastUpdatedAt: '2026-12-22T11:31:00.000Z',
        statusDetail: { investments: { isUpdated: false, lastUpdatedAt } },
      });

    it('tells the date of investments that the bank could not update', async () => {
      outdated('2026-12-20T11:31:00.000Z');

      await service.run(settings);

      expect(investments.save).toHaveBeenCalled();
      expect(lastSaved('item-1')).toMatchObject({
        errorCode: 'PARTIAL',
        dataUpdatedAt: new Date('2026-12-20T11:31:00.000Z'),
      });
    });

    it('does not warn about a bank that never delivered investments', async () => {
      outdated(null);

      await service.run(settings);

      expect(lastSaved('item-1')).toMatchObject({ errorCode: null });
    });
  });
});
