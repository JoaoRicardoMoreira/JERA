'use client';

import { useState } from 'react';
import { BankActivationModal } from '@/components/BankActivationModal';
import { BankDecisionModal, type BankDecisionTarget } from '@/components/BankDecisionModal';
import { BankMovements } from '@/components/BankMovements';
import { BankPending } from '@/components/BankPending';
import { BankWarnings } from '@/components/BankWarnings';
import { useFinance } from '@/components/FinanceProvider';
import { PageChrome } from '@/components/PageChrome';
import { useBankStatus, useBankSync } from '@/components/useBank';
import { date, errorMessage, money } from '@/lib/api';
import type { BankAccount, BankDecisionAction, BankMovement, BankStatus } from '@/lib/types';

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
  const [activating, setActivating] = useState(false);
  const [deciding, setDeciding] = useState<BankDecisionTarget | null>(null);
  const { accounts, entries } = status;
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
          {!entries.active && 'O extrato ainda não conta nos seus totais.'}
        </p>
        {!entries.active && accounts.length > 0 && (
          <div className="card bank-activation">
            <div>
              <h2>Lançamentos automáticos</h2>
              <p className="muted">
                A partir de {date(entries.startDate)}, suas compras e recebimentos entram sozinhos.
              </p>
            </div>
            <button className="button primary" onClick={() => setActivating(true)}>
              Ligar
            </button>
          </div>
        )}
        {entries.pendingCount > 0 && <BankPending entries={entries} onDecide={setDeciding} />}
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
            <BankMovements
              account={selected}
              onDecide={(movement) => setDeciding({ movement, action: currentAction(movement) })}
            />
          </>
        ) : (
          <p className="list-message">
            {syncing ? 'Buscando suas contas...' : 'Nenhuma conta encontrada ainda'}
          </p>
        )}
      </section>
      {activating && <BankActivationModal onClose={() => setActivating(false)} />}
      {deciding && <BankDecisionModal {...deciding} onClose={() => setDeciding(null)} />}
    </>
  );
}

/** O que já vale hoje; ligado a uma conta, a pessoa escolhe de novo para não desfazer sem querer. */
function currentAction({ outcome, linked }: BankMovement): BankDecisionAction | undefined {
  if (linked || outcome === 'HELD') return undefined;
  return outcome === 'IGNORED' ? 'IGNORE' : 'COUNT';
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
