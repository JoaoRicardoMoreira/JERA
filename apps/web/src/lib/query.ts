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

/** O extrato e o que já foi decidido sobre ele. */
export const bankKeys = {
  all: ['bank'] as const,
  status: ['bank', 'status'] as const,
  pending: ['bank', 'pending'] as const,
  activation: ['bank', 'activation'] as const,
  commitments: ['bank', 'commitments'] as const,
  bills: (movementId: string) => ['bank', 'bills', movementId] as const,
  movementPage: (params: BankMovementParams) => ['bank', 'movements', params] as const,
};

/** Lançamentos e extrato mudam um ao outro: a importação cria lançamentos, e editá-los muda o extrato. */
export function invalidateMoney(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: financeKeys.all });
  void queryClient.invalidateQueries({ queryKey: bankKeys.all });
}

export interface BankMovementParams {
  accountId: string;
  month: number;
  year: number;
  page: number;
}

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
