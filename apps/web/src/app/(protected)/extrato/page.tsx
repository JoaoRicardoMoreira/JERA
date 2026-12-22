'use client';

import { useState } from 'react';
import { BankMovements } from '@/components/BankMovements';
import { BankWarnings } from '@/components/BankWarnings';
import { useFinance } from '@/components/FinanceProvider';
import { PageChrome } from '@/components/PageChrome';
import { useBankStatus, useBankSync } from '@/components/useBank';
import { date, errorMessage, money } from '@/lib/api';
import type { BankAccount, BankStatus } from '@/lib/types';

const moment = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export default function StatementPage() {
  const { status, isPending, error, refetch } = useBankStatus();

  if (status) return <Statement status={status} />;

  return (
    <>
      <PageChrome title="Extrato" subtitle="O que passou pelas suas contas e cartões." />
      <section className="content">
        {error ? (
          <div className="error" role="alert">
            {errorMessage(error)}{' '}
            <button className="text-button" onClick={() => void refetch()}>
              Tentar de novo
            </button>
          </div>
        ) : (
          <p className="list-message">
            {isPending ? 'Carregando extrato...' : 'Página não disponível'}
          </p>
        )}
      </section>
    </>
  );
}

function Statement({ status }: { status: BankStatus }) {
  const sync = useBankSync();
  const [selectedId, setSelectedId] = useState('');
  const { accounts } = status;
  const selected = accounts.find((account) => account.id === selectedId) ?? accounts[0];
  const syncing = status.syncing || sync.isPending;

  return (
    <>
      <PageChrome
        title="Extrato"
        subtitle="O que passou pelas suas contas e cartões."
        action={
          <button className="button secondary" disabled={syncing} onClick={() => sync.mutate()}>
            {syncing ? 'Atualizando...' : 'Atualizar'}
          </button>
        }
      />
      <section className="content statement-page">
        {sync.error && (
          <div className="error" role="alert">
            {errorMessage(sync.error)}
          </div>
        )}
        <BankWarnings status={status} />
        <p className="muted">
          {selected?.dataUpdatedAt &&
            `Dados do banco de ${moment.format(new Date(selected.dataUpdatedAt))}. `}
          O extrato ainda não conta nos seus totais.
        </p>
        {selected ? (
          <>
            <div className="bank-accounts" role="group" aria-label="Contas e cartões">
              {accounts.map((account) => (
                <AccountCard
                  key={account.id}
                  account={account}
                  selected={account.id === selected.id}
                  onSelect={() => setSelectedId(account.id)}
                />
              ))}
            </div>
            <BankMovements account={selected} />
          </>
        ) : (
          <p className="list-message">
            {syncing ? 'Buscando suas contas...' : 'Nenhuma conta encontrada ainda'}
          </p>
        )}
      </section>
    </>
  );
}

function AccountCard({
  account,
  selected,
  onSelect,
}: {
  account: BankAccount;
  selected: boolean;
  onSelect(): void;
}) {
  const { valuesVisible } = useFinance();
  const showMoney = (value: string) => (valuesVisible ? money(value) : 'R$ ••••••');
  const card = account.type === 'CREDIT';

  return (
    <button className="card bank-account" aria-pressed={selected} onClick={onSelect}>
      <small>{card ? 'Cartão' : 'Conta'}</small>
      <b>{account.name}</b>
      <strong>{showMoney(account.balance)}</strong>
      <span>{card ? 'em aberto' : 'saldo'}</span>
      {Number(account.reservedBalance) > 0 && (
        <span>{showMoney(account.reservedBalance)} reservado</span>
      )}
      {account.availableLimit && <span>{showMoney(account.availableLimit)} de limite livre</span>}
      {account.dueDate && <span>Vencimento em {date(account.dueDate)}</span>}
      {account.problem === 'MISSING' && (
        <em>
          Não veio na última busca.
          {account.dataUpdatedAt && ` Dados de ${moment.format(new Date(account.dataUpdatedAt))}.`}
        </em>
      )}
    </button>
  );
}
