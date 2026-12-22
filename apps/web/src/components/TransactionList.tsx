'use client';

import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '@/lib/api';
import type { Transaction, TransactionType } from '@/lib/types';
import { useFinance } from './FinanceProvider';
import { TransactionGroups } from './TransactionGroups';
import { TransactionTable } from './TransactionTable';
import { useBankStatus } from './useBank';
import {
  NO_ACCOUNT,
  NO_CATEGORY,
  PAGE_SIZE,
  useTransactionGroups,
  useTransactionPage,
} from './useTransactions';

const SEARCH_DELAY = 300;

export function TransactionList({
  type,
  onEdit,
}: {
  type: TransactionType;
  onEdit(transaction: Transaction): void;
}) {
  const { data, month, year } = useFinance();
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const { status: bank } = useBankStatus();
  const [grouped, setGrouped] = useState(false);

  // A página vale só para o mês e os filtros em que foi escolhida; ao mudar algum, volta à 1.
  const scope = JSON.stringify([year, month, search, categoryId, accountId]);
  const [paging, setPaging] = useState({ scope, page: 1 });
  const page = paging.scope === scope ? paging.page : 1;
  if (paging.scope !== scope) setPaging({ scope, page: 1 });
  const heading = useRef<HTMLHeadingElement>(null);

  function goTo(next: number) {
    setPaging({ scope, page: next });
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: 'start' });
  }

  const filters = { search, categoryId, accountId };
  const pageQuery = useTransactionPage(type, filters, page, !grouped);
  const groupsQuery = useTransactionGroups(type, filters, grouped);
  const query = grouped ? groupsQuery : pageQuery;
  const meta = pageQuery.data?.meta;
  const lastPage = Math.max(meta?.totalPages ?? 1, 1);
  const count = grouped
    ? groupsQuery.data?.reduce((sum, group) => sum + group.count, 0)
    : meta?.totalItems;
  const filtered = Boolean(search || categoryId || accountId);
  // Um vazio que veio da consulta anterior não diz nada sobre a atual.
  const waiting = query.isPending || (query.isPlaceholderData && !count);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Excluir o último item da última página deixaria a lista vazia.
  useEffect(() => {
    if (!pageQuery.isPlaceholderData && meta && page > lastPage) {
      setPaging({ scope, page: lastPage });
    }
  }, [pageQuery.isPlaceholderData, meta, page, lastPage, scope]);

  return (
    <>
      <div className="transactions-list-heading">
        <div>
          <span className="eyebrow">Histórico</span>
          <h2 ref={heading} tabIndex={-1}>
            {type === 'INCOME' ? 'Entradas do período' : 'Saídas do período'}
          </h2>
        </div>
        {count !== undefined && (
          <span role="status">
            {count} {count === 1 ? 'lançamento' : 'lançamentos'}
          </span>
        )}
      </div>
      <div className="transaction-filters">
        <input
          type="search"
          aria-label="Buscar por descrição"
          placeholder="Buscar por descrição"
          maxLength={100}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <select
          aria-label="Filtrar por categoria"
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
        >
          <option value="">Todas as categorias</option>
          {data.categories
            .filter((category) => category.type === type)
            .map((category) => (
              <option value={category.id} key={category.id}>
                {category.name}
              </option>
            ))}
          <option value={NO_CATEGORY}>Sem categoria</option>
        </select>
        {bank?.entries.active && (
          <select
            aria-label="Filtrar por conta"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          >
            <option value="">Todas as contas</option>
            {bank.accounts.map((account) => (
              <option value={account.id} key={account.id}>
                {account.name}
              </option>
            ))}
            <option value={NO_ACCOUNT}>Lançado à mão</option>
          </select>
        )}
        <label className="check-label">
          <input
            type="checkbox"
            checked={grouped}
            onChange={(event) => setGrouped(event.target.checked)}
          />
          Agrupar por estabelecimento
        </label>
      </div>

      {query.error && (
        <div className="error" role="alert">
          {errorMessage(query.error)}{' '}
          <button className="text-button" onClick={() => void query.refetch()}>
            Tentar de novo
          </button>
        </div>
      )}
      {waiting && <p className="list-message">Carregando lançamentos...</p>}
      {count === 0 && !waiting && !query.error && (
        <div className="list-message">
          <p>
            {filtered
              ? 'Nenhum lançamento encontrado'
              : `Nenhuma ${type === 'INCOME' ? 'receita' : 'despesa'} neste período`}
          </p>
          {filtered && (
            <button
              className="button secondary"
              onClick={() => {
                setSearchInput('');
                setSearch('');
                setCategoryId('');
                setAccountId('');
              }}
            >
              Limpar filtros
            </button>
          )}
        </div>
      )}
      {Boolean(count) && (
        <div className="transaction-results" aria-busy={query.isPlaceholderData}>
          {grouped ? (
            <TransactionGroups type={type} groups={groupsQuery.data ?? []} onEdit={onEdit} />
          ) : (
            <TransactionTable type={type} items={pageQuery.data?.items ?? []} onEdit={onEdit} />
          )}
        </div>
      )}
      {!grouped && meta && meta.totalPages > 1 && (
        <nav className="pagination" aria-label="Páginas de lançamentos">
          <button className="button secondary" disabled={page <= 1} onClick={() => goTo(page - 1)}>
            Anterior
          </button>
          <span>
            {(meta.page - 1) * PAGE_SIZE + 1}–{Math.min(meta.page * PAGE_SIZE, meta.totalItems)} de{' '}
            {meta.totalItems}
          </span>
          <button
            className="button secondary"
            disabled={page >= lastPage}
            onClick={() => goTo(page + 1)}
          >
            Próxima
          </button>
        </nav>
      )}
    </>
  );
}
