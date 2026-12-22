import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { financeKeys } from '@/lib/query';
import type {
  TransactionGroup,
  TransactionPage,
  TransactionTotals,
  TransactionType,
} from '@/lib/types';
import { useFinance } from './FinanceProvider';

export const PAGE_SIZE = 50;
export const NO_CATEGORY = 'none';
export const NO_ACCOUNT = 'manual';

export interface TransactionFilters {
  search: string;
  /** Vazio traz todas; `NO_CATEGORY`, só as sem categoria. */
  categoryId: string;
  /** Conta ou cartão conectado; `NO_ACCOUNT`, só os lançados à mão. */
  accountId: string;
}

function useMonthQuery<T>(
  kind: 'page' | 'totals' | 'groups',
  path: string,
  filters: Record<string, string | number>,
  enabled = true,
) {
  const { month, year } = useFinance();
  const params: Record<string, string | number> = { month, year, ...filters };

  return useQuery({
    queryKey: financeKeys.transactions(kind, params),
    queryFn: ({ signal }) => {
      const query = new URLSearchParams(
        Object.entries(params)
          .filter(([, value]) => value !== '')
          .map(([name, value]) => [name, String(value)]),
      );
      return api<T>(`/transactions/${path}?${query}`, { signal });
    },
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Soma e contagem do mês inteiro, sem filtros. */
export const useTransactionTotals = (type: TransactionType) =>
  useMonthQuery<TransactionTotals>('totals', 'totals', { type });

export const useTransactionPage = (
  type: TransactionType,
  filters: TransactionFilters,
  page: number,
  enabled: boolean,
) =>
  useMonthQuery<TransactionPage>(
    'page',
    'history',
    { type, ...filters, page, limit: PAGE_SIZE },
    enabled,
  );

export const useTransactionGroups = (
  type: TransactionType,
  filters: TransactionFilters,
  enabled: boolean,
) => useMonthQuery<TransactionGroup[]>('groups', 'groups', { type, ...filters }, enabled);
