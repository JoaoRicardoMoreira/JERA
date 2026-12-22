'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { bankKeys } from '@/lib/query';
import { useBankStatus, useBankSync } from './useBank';

/** Busca os dados do banco quando ficam velhos e atualiza o extrato quando a busca termina. */
export function BankAutoSync() {
  const queryClient = useQueryClient();
  const { status } = useBankStatus();
  const { mutate: sync } = useBankSync();
  const syncDue = status?.syncDue ?? false;
  const syncing = status?.syncing ?? false;
  const wasSyncing = useRef(false);

  // Uma falha aqui fica em silêncio: a tela Extrato mostra o estado e tem o botão Atualizar.
  useEffect(() => {
    if (syncDue) sync();
  }, [syncDue, sync]);

  useEffect(() => {
    if (wasSyncing.current && !syncing) {
      void queryClient.invalidateQueries({ queryKey: bankKeys.movements });
    }
    wasSyncing.current = syncing;
  }, [syncing, queryClient]);

  return null;
}
