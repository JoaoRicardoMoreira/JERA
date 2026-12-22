'use client';

import { useRef, useState } from 'react';
import { errorMessage, money } from '@/lib/api';
import type { BankAccount, BankMovement } from '@/lib/types';
import { useFinance } from './FinanceProvider';
import { BANK_PAGE_SIZE, useBankMovements } from './useBank';

const day = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' });

export function BankMovements({ account }: { account: BankAccount }) {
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
      {waiting && <p className="list-message">Carregando movimentos...</p>}
      {count === 0 && !waiting && !query.error && (
        <p className="list-message">Nenhum movimento neste mês</p>
      )}
      {Boolean(count) && (
        <div className="transaction-results" aria-busy={query.isPlaceholderData}>
          <ul className="bank-movements">
            {query.data?.items.map((movement) => (
              <MovementRow key={movement.id} movement={movement} />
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

function MovementRow({ movement }: { movement: BankMovement }) {
  const { valuesVisible } = useFinance();
  const amount = Number(movement.amount);

  return (
    <li>
      <time dateTime={movement.occurredAt}>{day.format(new Date(movement.occurredAt))}</time>
      <strong>{movement.description}</strong>
      <span className={`bank-amount ${amount > 0 ? 'income' : ''}`}>
        {amount > 0 ? '+' : '-'} {valuesVisible ? money(Math.abs(amount)) : 'R$ ••••••'}
      </span>
      {(movement.totalInstallments || movement.status === 'PENDING') && (
        <small>
          {movement.totalInstallments && (
            <span className="pill">
              {movement.installmentNumber} de {movement.totalInstallments}
            </span>
          )}
          {movement.status === 'PENDING' && <span className="pill">Pendente</span>}
        </small>
      )}
    </li>
  );
}
