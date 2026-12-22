import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { bankKeys, invalidateMoney, type BankMovementParams } from '@/lib/query';
import type {
  BankActivation,
  BankBill,
  BankCommitments,
  BankMovementPage,
  BankPendingMovement,
  BankStatus,
} from '@/lib/types';

export const BANK_PAGE_SIZE = 50;
const SYNC_POLL_INTERVAL = 3_000;
const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });

/** O dia do movimento no horário do banco. */
export const bankDay = (value: string) => day.format(new Date(value));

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

export const useBankPending = () =>
  useQuery({
    queryKey: bankKeys.pending,
    queryFn: ({ signal }) => api<BankPendingMovement[]>('/bank/pending', { signal }),
  });

export const useBankActivation = () =>
  useQuery({
    queryKey: bankKeys.activation,
    queryFn: ({ signal }) => api<BankActivation>('/bank/activation', { signal }),
    // As contas podem ter mudado desde a última vez que a janela abriu.
    gcTime: 0,
  });

export const useBankBills = (movementId: string, enabled: boolean) =>
  useQuery({
    queryKey: bankKeys.bills(movementId),
    queryFn: ({ signal }) => api<BankBill[]>(`/bank/movements/${movementId}/bills`, { signal }),
    enabled,
  });

export function useBankCommitments() {
  const { enabled } = useBankStatus();

  return useQuery({
    queryKey: bankKeys.commitments,
    queryFn: ({ signal }) => api<BankCommitments>('/bank/commitments', { signal }),
    enabled,
  });
}

/** Grava uma escolha sobre o extrato e atualiza tudo que depende dela. */
export function useBankAction() {
  const queryClient = useQueryClient();

  return async (path: string, method: 'POST' | 'PATCH', body: unknown) => {
    await api(path, { method, body: JSON.stringify(body) });
    invalidateMoney(queryClient);
  };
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
