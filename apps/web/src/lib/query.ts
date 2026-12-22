import { QueryClient } from '@tanstack/react-query';

import { ApiError } from './api';

const STALE_TIME = 30_000;
const MAX_RETRIES = 2;

/** Tudo que muda quando um lançamento, meta, orçamento ou aporte é alterado. */
export const financeKeys = {
  all: ['finance'] as const,
  overview: (month: number, year: number) => ['finance', 'overview', year, month] as const,
  cycle: (month: number, year: number) => ['finance', 'cycle', year, month] as const,
  transactions: (kind: 'page' | 'totals' | 'groups', params: Record<string, unknown>) =>
    ['finance', 'transactions', kind, params] as const,
  settlement: ['finance', 'settlement'] as const,
};

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: STALE_TIME,
        retry: (failures, error) =>
          failures < MAX_RETRIES &&
          !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
    },
  });
}
