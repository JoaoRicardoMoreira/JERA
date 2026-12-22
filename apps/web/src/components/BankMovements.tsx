'use client';

import { useRef, useState } from 'react';
import { errorMessage, money } from '@/lib/api';
import type { BankAccount, BankMovement, BankMovementPage } from '@/lib/types';
import { useFinance } from './FinanceProvider';
import { BANK_PAGE_SIZE, bankDay, useBankMovements } from './useBank';

export function BankMovements({
  account,
  onDecide,
}: {
  account: BankAccount;
  onDecide(movement: BankMovement): void;
}) {
  const { month, year } = useFinance();

  // A página vale só para a conta e o mês em que foi escolhida; ao mudar algum, volta à 1.
  const scope = JSON.stringify([account.id, year, month]);
  const [paging, setPaging] = useState({ scope, page: 1 });
  const page = paging.scope === scope ? paging.page : 1;
  const heading = useRef<HTMLHeadingElement>(null);
  const query = useBankMovements({ accountId: account.id, month, year, page });
  const meta = query.data?.meta;
  const count = meta?.totalItems;
  // Um vazio que veio do mês anterior não diz nada sobre o atual.
  const waiting = query.isPending || (query.isPlaceholderData && !count);

  function goTo(next: number) {
    setPaging({ scope, page: next });
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }

  return (
    <section>
      <div className="transactions-list-heading">
        <div>
          <span className="eyebrow">Movimentos</span>
          <h2 ref={heading} tabIndex={-1}>
            {account.name}
          </h2>
          {account.type === 'CREDIT' && (
            <p className="muted">Compras da fatura que vence neste mês</p>
          )}
        </div>
        {count !== undefined && (
          <span role="status">
            {count} {count === 1 ? 'movimento' : 'movimentos'}
          </span>
        )}
      </div>
      {query.error && (
        <div className="error" role="alert">
          {errorMessage(query.error)}{' '}
          <button className="text-button" onClick={() => void query.refetch()}>
            Tentar de novo
          </button>
        </div>
      )}
      {Boolean(count) && query.data?.totals && (
        <MonthTotals
          account={account}
          totals={query.data.totals}
          upcoming={isUpcoming(month, year)}
          busy={query.isPlaceholderData}
        />
      )}
      {waiting && <p className="list-message">Carregando movimentos...</p>}
      {count === 0 && !waiting && !query.error && (
        <p className="list-message">
          {account.type === 'CREDIT'
            ? 'Nenhuma compra na fatura deste mês'
            : 'Nenhum movimento neste mês'}
        </p>
      )}
      {Boolean(count) && (
        <div className="transaction-results" aria-busy={query.isPlaceholderData}>
          <ul className="bank-movements">
            {query.data?.items.map((movement) => (
              <MovementRow
                key={movement.id}
                movement={movement}
                onDecide={() => onDecide(movement)}
              />
            ))}
          </ul>
        </div>
      )}
      {meta && meta.totalPages > 1 && (
        <nav className="pagination" aria-label="Páginas de movimentos">
          <button className="button secondary" disabled={page <= 1} onClick={() => goTo(page - 1)}>
            Anterior
          </button>
          <span>
            {(meta.page - 1) * BANK_PAGE_SIZE + 1}–
            {Math.min(meta.page * BANK_PAGE_SIZE, meta.totalItems)} de {meta.totalItems}
          </span>
          <button
            className="button secondary"
            disabled={page >= meta.totalPages}
            onClick={() => goTo(page + 1)}
          >
            Próxima
          </button>
        </nav>
      )}
    </section>
  );
}

function isUpcoming(month: number, year: number) {
  const today = new Date();
  return year * 12 + month > today.getFullYear() * 12 + today.getMonth() + 1;
}

function MonthTotals({
  account,
  totals: { received, spent },
  upcoming,
  busy,
}: {
  account: BankAccount;
  totals: BankMovementPage['totals'];
  upcoming: boolean;
  busy: boolean;
}) {
  const { valuesVisible } = useFinance();
  const card = account.type === 'CREDIT';
  const invoice = Number(spent) - Number(received);
  const rows: [string, number][] = card
    ? [
        [upcoming ? 'Fatura até agora' : 'Total da fatura', invoice],
        ...(Number(received) > 0
          ? ([
              ['Compras', Number(spent)],
              ['Estornos', -Number(received)],
            ] as [string, number][])
          : []),
      ]
    : [
        ['Entrou', Number(received)],
        ['Saiu', Number(spent)],
      ];

  return (
    <dl className="bank-totals transaction-results" aria-busy={busy}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{valuesVisible ? money(value) : 'R$ ••••••'}</dd>
        </div>
      ))}
    </dl>
  );
}

const ignoredReasons: Record<string, string> = {
  CARD_PAYMENT: 'fatura',
  OWN_TRANSFER: 'entre suas contas',
  INVESTMENT: 'investimento',
  REFUND: 'estorno',
  LEARNED: 'regra sua',
};

function destination(movement: BankMovement): string | null {
  const { outcome, needsReview, categoryName, reason } = movement;
  if (!outcome) return null;
  if (needsReview) return 'Para resolver';
  if (outcome === 'COUNTED') return categoryName ?? 'Sem categoria';
  const why = reason && ignoredReasons[reason];
  return why ? `Não conta · ${why}` : 'Não conta';
}

function MovementRow({ movement, onDecide }: { movement: BankMovement; onDecide(): void }) {
  const { valuesVisible } = useFinance();
  const amount = Number(movement.amount);
  const label = destination(movement);

  return (
    <li>
      <time dateTime={movement.occurredAt}>{bankDay(movement.occurredAt)}</time>
      <strong>{movement.description}</strong>
      <span className={`bank-amount ${amount > 0 ? 'income' : ''}`}>
        {amount > 0 ? '+' : '-'} {valuesVisible ? money(Math.abs(amount)) : 'R$ ••••••'}
      </span>
      {(label || movement.totalInstallments || movement.status === 'PENDING') && (
        <small>
          {movement.totalInstallments && (
            <span className="pill">
              {movement.installmentNumber} de {movement.totalInstallments}
            </span>
          )}
          {movement.status === 'PENDING' && <span className="pill">Pendente</span>}
          {label && (
            <button
              className={`pill ${movement.needsReview ? 'attention' : ''}`}
              aria-label={`${label}. Mudar ${movement.description}`}
              onClick={onDecide}
            >
              {label}
            </button>
          )}
        </small>
      )}
    </li>
  );
}
