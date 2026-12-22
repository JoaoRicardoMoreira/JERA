import { Injectable } from '@nestjs/common';

import { PluggyAccount, PluggyInvestment, PluggyItem, PluggyTransaction } from './pluggy.types';

const API_URL = 'https://api.pluggy.ai';
const REQUEST_TIMEOUT_MS = 20_000;

export type PluggyErrorCode = 'KEYS_REJECTED' | 'ITEM_NOT_FOUND' | 'UNAVAILABLE';

/** A mensagem leva só o código: endereço e resposta podem conter ids e chaves. */
export class PluggyError extends Error {
  constructor(readonly code: PluggyErrorCode) {
    super(`Pluggy: ${code}`);
    this.name = 'PluggyError';
  }
}

export interface PluggySession {
  getItem(itemId: string): Promise<PluggyItem>;
  getAccounts(itemId: string): Promise<PluggyAccount[]>;
  getInvestments(itemId: string): Promise<PluggyInvestment[]>;
  /** Tudo a partir de `dateFrom` (AAAA-MM-DD), inclusive o que tem data futura. */
  getTransactions(accountId: string, dateFrom: string): Promise<PluggyTransaction[]>;
}

type StatusMap = Partial<Record<number, PluggyErrorCode>>;

const AUTH_ERRORS: StatusMap = {
  400: 'KEYS_REJECTED',
  401: 'KEYS_REJECTED',
  403: 'KEYS_REJECTED',
};
const ITEM_ERRORS: StatusMap = {
  400: 'ITEM_NOT_FOUND',
  403: 'ITEM_NOT_FOUND',
  404: 'ITEM_NOT_FOUND',
};

@Injectable()
export class PluggyClient {
  async authenticate(credentials: {
    clientId: string;
    clientSecret: string;
  }): Promise<PluggySession> {
    const { clientId, clientSecret } = credentials;
    const { apiKey } = await this.request<{ apiKey: string }>('/auth', AUTH_ERRORS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, clientSecret }),
    });
    const get = <T>(path: string, errors: StatusMap = {}) =>
      this.request<T>(path, errors, { headers: { 'X-API-KEY': apiKey } });

    return {
      getItem: (itemId) => get<PluggyItem>(`/items/${encodeURIComponent(itemId)}`, ITEM_ERRORS),
      getAccounts: async (itemId) => {
        const query = new URLSearchParams({ itemId });
        return (await get<{ results: PluggyAccount[] }>(`/accounts?${query}`)).results;
      },
      getInvestments: async (itemId) => {
        const investments: PluggyInvestment[] = [];
        let page = 1;
        let totalPages = 1;

        while (page <= totalPages) {
          const query = new URLSearchParams({ itemId, page: String(page) });
          const body = await get<{ results: PluggyInvestment[]; totalPages?: number }>(
            `/investments?${query}`,
          );
          investments.push(...body.results);
          totalPages = body.totalPages ?? 1;
          page += 1;
        }

        return investments;
      },
      getTransactions: async (accountId, dateFrom) => {
        const transactions: PluggyTransaction[] = [];
        const visited = new Set<string>();
        let query: string | null = `?${new URLSearchParams({ accountId, dateFrom })}`;

        while (query) {
          if (!query.startsWith('?') || visited.has(query)) {
            throw new PluggyError('UNAVAILABLE');
          }

          visited.add(query);
          const page: { results: PluggyTransaction[]; next?: string | null } = await get(
            `/v2/transactions${query}`,
          );
          transactions.push(...page.results);
          query = page.next ?? null;
        }

        return transactions;
      },
    };
  }

  private async request<T>(path: string, errors: StatusMap, init: RequestInit): Promise<T> {
    let response: Response;

    try {
      response = await fetch(`${API_URL}${path}`, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.ok) {
        return (await response.json()) as T;
      }
    } catch {
      // A causa original fica de fora porque pode citar o endereço, que leva ids.
      throw new PluggyError('UNAVAILABLE');
    }

    throw new PluggyError(errors[response.status] ?? 'UNAVAILABLE');
  }
}
