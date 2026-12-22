'use client';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { api, decimal, errorMessage, today } from '@/lib/api';
import { financeKeys } from '@/lib/query';
import type { FinanceData, FinancialGoalCategory, TransactionType } from '@/lib/types';

const empty: FinanceData = {
  categories: [],
  transactions: [],
  summary: {
    totalIncome: '0',
    totalExpense: '0',
    totalInvestment: '0',
    totalGoalContribution: '0',
    balance: '0',
    transactionCount: 0,
    goals: { totalGoalAmount: '0', progressPercentage: 0 },
  },
  budgets: [],
  financialGoals: [],
  payables: [],
  recurrences: [],
  charts: { spendingByCategory: [], goalsByCategory: [] },
  investment: null,
  previousSummary: null,
};
type Context = {
  data: FinanceData;
  month: number;
  year: number;
  loading: boolean;
  /** Os dados exibidos ainda não são os do período selecionado. */
  stale: boolean;
  error: string;
  setPeriod(m: number, y: number): void;
  refresh(): void;
  createTransaction(type: TransactionType, input: FormInput): Promise<void>;
  updateTransaction(id: string, input: FormInput): Promise<void>;
  createCategory(input: { name: string; type: TransactionType }): Promise<void>;
  renameCategory(id: string, name: string): Promise<void>;
  deleteCategory(id: string, replacementId?: string): Promise<void>;
  createRecurrence(input: FormInput & { type: TransactionType; day: number }): Promise<void>;
  /** Ações sem formulário mostram a falha no topo da página e retornam se deram certo. */
  remove(path: string): Promise<boolean>;
  processRecurrences(): Promise<boolean>;
  upsertGoal(categoryId: string, value: number): Promise<void>;
  createFinancialGoal(input: {
    name: string;
    targetAmount: number;
    targetDate?: string;
    category: FinancialGoalCategory;
  }): Promise<void>;
  updateFinancialGoal(
    id: string,
    input: Partial<{
      name: string;
      targetAmount: number;
      targetDate: string;
      category: FinancialGoalCategory;
    }>,
  ): Promise<void>;
  contributeToFinancialGoal(id: string, amount: number, contributedAt: string): Promise<void>;
  payPayable(id: string): Promise<boolean>;
  valuesVisible: boolean;
  toggleValues(): void;
};
export type FormInput = {
  description: string;
  amount: number;
  categoryId?: string;
  occurredAt?: string;
};
const FinanceContext = createContext<Context | null>(null);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const now = new Date();
  const queryClient = useQueryClient();
  const [period, setPeriodState] = useState({
    month: now.getMonth() + 1,
    year: now.getFullYear(),
  });
  const { month, year } = period;
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [valuesVisible, setValuesVisible] = useState(true);
  const overview = useQuery({
    queryKey: financeKeys.overview(month, year),
    queryFn: ({ signal }) => api<FinanceData>(`/overview?month=${month}&year=${year}`, { signal }),
    placeholderData: keepPreviousData,
  });
  const data = overview.data ?? empty;
  const loading = overview.isFetching || saving;
  const stale = overview.isPending || overview.isPlaceholderData;
  const error = actionError || (overview.error ? errorMessage(overview.error) : '');

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: financeKeys.all });
  }, [queryClient]);

  // Libera a tela assim que a gravação termina; os dados são atualizados em segundo plano.
  const mutate = useCallback(
    async (work: () => Promise<unknown>) => {
      setSaving(true);
      setActionError('');
      try {
        await work();
        refresh();
      } finally {
        setSaving(false);
      }
    },
    [refresh],
  );
  const act = useCallback(
    async (work: () => Promise<unknown>) => {
      try {
        await mutate(work);
        return true;
      } catch (reason) {
        setActionError(errorMessage(reason));
        return false;
      }
    },
    [mutate],
  );
  const value = useMemo<Context>(
    () => ({
      data,
      month,
      year,
      loading,
      stale,
      error,
      setPeriod(m, y) {
        setActionError('');
        setPeriodState({ month: m, year: y });
      },
      refresh,
      createTransaction: (type, v) =>
        mutate(() =>
          api(`/transactions/${type === 'INCOME' ? 'income' : 'expense'}`, {
            method: 'POST',
            body: JSON.stringify({
              amount: decimal(v.amount),
              categoryId: v.categoryId || undefined,
              description: v.description,
              occurredAt: `${v.occurredAt || today()}T12:00:00.000Z`,
            }),
          }),
        ),
      updateTransaction: (id, v) =>
        mutate(() =>
          api(`/transactions/${id}`, {
            method: 'PUT',
            body: JSON.stringify({
              amount: decimal(v.amount),
              categoryId: v.categoryId || null,
              description: v.description,
              occurredAt: `${v.occurredAt || today()}T12:00:00.000Z`,
            }),
          }),
        ),
      createCategory: (input) =>
        mutate(() => api('/categories', { method: 'POST', body: JSON.stringify(input) })),
      renameCategory: (id, name) =>
        mutate(() => api(`/categories/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) })),
      deleteCategory: (id, replacementId) =>
        mutate(() =>
          api(`/categories/${id}${replacementId ? `?replacementId=${replacementId}` : ''}`, {
            method: 'DELETE',
          }),
        ),
      createRecurrence: (v) =>
        mutate(() =>
          api('/recurrences', {
            method: 'POST',
            body: JSON.stringify({
              amount: decimal(v.amount),
              type: v.type,
              frequency: 'MONTHLY',
              categoryId: v.categoryId || undefined,
              description: v.description,
              startDate: `${year}-${String(month).padStart(2, '0')}-${String(v.day).padStart(2, '0')}T12:00:00.000Z`,
            }),
          }),
        ),
      remove: (path) => act(() => api(path, { method: 'DELETE' })),
      processRecurrences: () =>
        act(() =>
          api('/recurrences/process', { method: 'POST', body: JSON.stringify({ month, year }) }),
        ),
      upsertGoal: (categoryId, amount) =>
        mutate(() =>
          api('/budgets', {
            method: 'PUT',
            body: JSON.stringify({ categoryId, amount: decimal(amount), month, year }),
          }),
        ),
      createFinancialGoal: (input) =>
        mutate(() =>
          api('/goals', {
            method: 'POST',
            body: JSON.stringify({
              name: input.name,
              targetAmount: decimal(input.targetAmount),
              targetDate: input.targetDate || undefined,
              category: input.category,
            }),
          }),
        ),
      updateFinancialGoal: (id, input) =>
        mutate(() => {
          const body: Record<string, unknown> = { ...input };
          if (input.targetAmount !== undefined) body.targetAmount = decimal(input.targetAmount);
          return api(`/goals/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
        }),
      contributeToFinancialGoal: (id, amount, contributedAt) =>
        mutate(() =>
          api(`/goals/${id}/contributions`, {
            method: 'POST',
            body: JSON.stringify({
              amount: decimal(amount),
              contributedAt,
            }),
          }),
        ),
      payPayable: (id) => act(() => api(`/payables/${id}/pay`, { method: 'PATCH' })),
      valuesVisible,
      toggleValues: () => setValuesVisible((visible) => !visible),
    }),
    [data, month, year, loading, stale, error, refresh, mutate, act, valuesVisible],
  );
  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}
export function useFinance() {
  const value = useContext(FinanceContext);
  if (!value) throw new Error('FinanceProvider ausente');
  return value;
}
