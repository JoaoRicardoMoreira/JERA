import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { bankKeys, type BankMovementParams } from '@/lib/query';
import type { BankMovementPage, BankStatus } from '@/lib/types';

export const BANK_PAGE_SIZE = 50;
const SYNC_POLL_INTERVAL = 3_000;

/** `enabled` só é verdadeiro para a conta que tem o extrato; para as demais a API responde 404. */
export function useBankStatus() {
  const query = useQuery({
    queryKey: bankKeys.status,
    queryFn: async ({ signal }) => {
      try {
        return await api<BankStatus>('/bank/status', { signal });
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 404) return null;
        throw reason;
      }
    },
    refetchInterval: ({ state }) => (state.data?.syncing ? SYNC_POLL_INTERVAL : false),
  });

  return { ...query, status: query.data ?? null, enabled: Boolean(query.data) };
}

export function useBankMovements(params: BankMovementParams) {
  return useQuery({
    queryKey: bankKeys.movementPage(params),
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({
        accountId: params.accountId,
        month: String(params.month),
        year: String(params.year),
        page: String(params.page),
        limit: String(BANK_PAGE_SIZE),
      });
      return api<BankMovementPage>(`/bank/movements?${query}`, { signal });
    },
    // Movimentos de outra conta não podem aparecer sob o nome desta enquanto a resposta não chega.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2].accountId === params.accountId ? previous : undefined,
  });
}

export function useBankSync() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api<{ started: boolean }>('/bank/sync', { method: 'POST' }),
    onSuccess: () => {
      // Uma busca rápida pode terminar antes da próxima consulta; assim o fim dela é percebido.
      queryClient.setQueryData<BankStatus | null>(
        bankKeys.status,
        (current) => current && { ...current, syncing: true, syncDue: false },
      );
      void queryClient.invalidateQueries({ queryKey: bankKeys.status });
    },
  });
}
