export const BANK_SYNC_SETTINGS = Symbol('BANK_SYNC_SETTINGS');

export interface BankSyncSettings {
  userId: string;
  clientId: string;
  clientSecret: string;
  itemIds: string[];
  secretExpiresOn: Date | null;
  /** Primeiro dia (AAAA-MM-DD) cujos movimentos viram lançamentos, quando a pessoa ligar. */
  startDate: string;
}

const REQUIRED = [
  'PLUGGY_CLIENT_ID',
  'PLUGGY_CLIENT_SECRET',
  'PLUGGY_ITEM_IDS',
  'BANK_SYNC_USER_ID',
] as const;
const SECRET_LIFETIME_DAYS = 180;
const DEFAULT_START_DATE = '2027-01-01';

/** Sem as variáveis, a função fica desligada; `missing` traz só nomes, nunca valores. */
export function readBankSyncSettings(env: Record<string, string | undefined>): {
  settings: BankSyncSettings | null;
  missing: string[];
} {
  const read = (name: string) => env[name]?.trim() ?? '';
  const missing = REQUIRED.filter((name) => !read(name));

  if (missing.length) {
    return { settings: null, missing: missing.length === REQUIRED.length ? [] : missing };
  }

  return {
    settings: {
      userId: read('BANK_SYNC_USER_ID'),
      clientId: read('PLUGGY_CLIENT_ID'),
      clientSecret: read('PLUGGY_CLIENT_SECRET'),
      itemIds: [
        ...new Set(
          read('PLUGGY_ITEM_IDS')
            .split(',')
            .map((id) => id.trim()),
        ),
      ].filter(Boolean),
      secretExpiresOn: secretExpiry(read('PLUGGY_SECRET_CREATED_ON')),
      startDate: read('BANK_SYNC_START_DATE') || DEFAULT_START_DATE,
    },
    missing: [],
  };
}

function secretExpiry(createdOn: string): Date | null {
  if (!createdOn) {
    return null;
  }

  const expiresOn = new Date(`${createdOn.slice(0, 10)}T00:00:00.000Z`);
  expiresOn.setUTCDate(expiresOn.getUTCDate() + SECRET_LIFETIME_DAYS);

  return expiresOn;
}
