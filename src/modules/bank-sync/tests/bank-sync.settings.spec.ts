import { envValidationSchema } from '../../../config/env.validation';
import { readBankSyncSettings } from '../bank-sync.settings';

describe('readBankSyncSettings', () => {
  const env = {
    PLUGGY_CLIENT_ID: 'client',
    PLUGGY_CLIENT_SECRET: 'secret-value',
    PLUGGY_ITEM_IDS: ' a , b ,a',
    BANK_SYNC_USER_ID: '2e3c3c78-26dc-4a97-8c6c-cc3b8f4e8f4c',
  };

  it('is off without variables', () => {
    expect(readBankSyncSettings({})).toEqual({ settings: null, missing: [] });
    expect(readBankSyncSettings({ PLUGGY_CLIENT_ID: '' })).toEqual({ settings: null, missing: [] });
  });

  it('reports only the names of what is missing when partial', () => {
    const result = readBankSyncSettings({ PLUGGY_CLIENT_SECRET: 'secret-value' });

    expect(result).toEqual({
      settings: null,
      missing: ['PLUGGY_CLIENT_ID', 'PLUGGY_ITEM_IDS', 'BANK_SYNC_USER_ID'],
    });
  });

  it('reads the settings, splitting, trimming and deduplicating item ids', () => {
    expect(readBankSyncSettings(env)).toEqual({
      settings: {
        userId: env.BANK_SYNC_USER_ID,
        clientId: 'client',
        clientSecret: 'secret-value',
        itemIds: ['a', 'b'],
        secretExpiresOn: null,
        startDate: '2027-01-01',
      },
      missing: [],
    });
  });

  it('expires the secret 180 days after creation', () => {
    const { settings } = readBankSyncSettings({ ...env, PLUGGY_SECRET_CREATED_ON: '2026-12-22' });

    expect(settings?.secretExpiresOn).toEqual(new Date('2027-06-20T00:00:00.000Z'));
  });
});

describe('entries start date', () => {
  it('reads BANK_SYNC_START_DATE', () => {
    const { settings } = readBankSyncSettings({
      PLUGGY_CLIENT_ID: 'client',
      PLUGGY_CLIENT_SECRET: 'secret-value',
      PLUGGY_ITEM_IDS: 'a',
      BANK_SYNC_USER_ID: '2e3c3c78-26dc-4a97-8c6c-cc3b8f4e8f4c',
      BANK_SYNC_START_DATE: '2027-02-01',
    });

    expect(settings?.startDate).toBe('2027-02-01');
  });
});

describe('bank sync environment validation', () => {
  const errorsFor = (env: Record<string, string>) =>
    (
      envValidationSchema.validate(env, { abortEarly: false, allowUnknown: true }).error?.details ??
      []
    )
      .map((detail) => String(detail.path[0]))
      .filter((name) => /PLUGGY|BANK_SYNC/.test(name));

  it.each([
    [{}, []],
    [{ PLUGGY_CLIENT_ID: '', BANK_SYNC_USER_ID: '', PLUGGY_SECRET_CREATED_ON: '' }, []],
    [{ BANK_SYNC_USER_ID: 'x' }, ['BANK_SYNC_USER_ID']],
    [{ PLUGGY_SECRET_CREATED_ON: 'ontem' }, ['PLUGGY_SECRET_CREATED_ON']],
    [{ PLUGGY_SECRET_CREATED_ON: '2026-12-22' }, []],
    [{ BANK_SYNC_START_DATE: '' }, []],
    [{ BANK_SYNC_START_DATE: '2027-02-01' }, []],
    [{ BANK_SYNC_START_DATE: '2027-02-15' }, ['BANK_SYNC_START_DATE']],
  ])('validates %p', (env, expected) => {
    expect(errorsFor(env as Record<string, string>)).toEqual(expected);
  });
});
