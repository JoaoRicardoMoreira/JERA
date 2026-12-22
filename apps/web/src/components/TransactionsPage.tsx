'use client';
import Image from 'next/image';
import { useState } from 'react';
import { errorMessage, money } from '@/lib/api';
import { useFinance } from './FinanceProvider';
import { PageChrome } from './PageChrome';
import { TransactionList } from './TransactionList';
import { TransactionModal } from './TransactionModal';
import { useTransactionTotals } from './useTransactions';
import type { Transaction, TransactionType } from '@/lib/types';
export function TransactionsPage({ type }: { type: TransactionType }) {
  const { valuesVisible } = useFinance();
  const totals = useTransactionTotals(type);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  // Enquanto a resposta não chega, os números exibidos ainda são os do mês anterior.
  const stale = totals.isPending || totals.isPlaceholderData || undefined;
  const total = totals.data?.total ?? '0';
  const count = totals.data?.count ?? 0;
  const breakdown = (totals.data?.categories ?? []).map((category) => ({
    name: category.categoryName || 'Sem categoria',
    value: Number(category.total),
  }));
  const showMoney = (value: string | number) => (valuesVisible ? money(value) : 'R$ ••••••');
  const showTotal = () => (totals.data ? showMoney(total) : '—');
  return (
    <>
      <PageChrome
        title={type === 'INCOME' ? 'Receitas' : 'Despesas'}
        subtitle={
          type === 'INCOME'
            ? 'Recursos que impulsionam sua jornada.'
            : 'Clareza para decidir onde seus recursos devem ir.'
        }
        action={
          <button
            className={type === 'INCOME' ? 'button primary' : 'button secondary'}
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            + {type === 'INCOME' ? 'Nova Receita' : 'Nova Despesa'}
          </button>
        }
      />
      <section
        className={`content transactions-page ${
          type === 'INCOME' ? 'income-page' : 'expense-page'
        }`}
      >
        {totals.error && (
          <div className="error" role="alert">
            {errorMessage(totals.error)}{' '}
            <button className="text-button" onClick={() => void totals.refetch()}>
              Tentar de novo
            </button>
          </div>
        )}
        {type === 'INCOME' ? (
          <section className="income-hero" data-stale={stale}>
            <div className="income-hero-art" aria-hidden="true">
              <Image
                src="/brand/jera-card-income.jpg"
                fill
                priority
                sizes="(max-width: 800px) 140vw, 80vw"
                quality={92}
                alt=""
              />
            </div>
            <div className="income-hero-copy">
              <span className="eyebrow">Recursos recebidos</span>
              <h1>+ {showTotal()}</h1>
              {totals.data && (
                <p>
                  <strong>{count}</strong>{' '}
                  {count === 1 ? 'entrada registrada' : 'entradas registradas'}
                  <span aria-hidden="true">·</span>
                  <strong>{breakdown.length}</strong>{' '}
                  {breakdown.length === 1 ? 'categoria' : 'categorias'}
                </p>
              )}
              <button
                className="button glass"
                onClick={() => {
                  setEditing(null);
                  setOpen(true);
                }}
              >
                Registrar receita <span>→</span>
              </button>
            </div>
          </section>
        ) : (
          <section className="expense-hero" data-stale={stale}>
            <div className="expense-hero-art" aria-hidden="true">
              <Image
                src="/brand/jera-card-expenses.jpg"
                fill
                priority
                sizes="(max-width: 800px) 140vw, 80vw"
                quality={92}
                alt=""
              />
            </div>
            <div className="expense-hero-copy">
              <span className="eyebrow">Recursos utilizados</span>
              <h1>- {showTotal()}</h1>
              {totals.data && (
                <p>
                  <strong>{count}</strong> {count === 1 ? 'saída registrada' : 'saídas registradas'}
                  <span aria-hidden="true">·</span>
                  <strong>{breakdown.length}</strong>{' '}
                  {breakdown.length === 1 ? 'categoria' : 'categorias'}
                </p>
              )}
              <button
                className="button expense-glass"
                onClick={() => {
                  setEditing(null);
                  setOpen(true);
                }}
              >
                Registrar despesa <span>→</span>
              </button>
            </div>
          </section>
        )}
        {type === 'EXPENSE' && (
          <section className="expense-breakdown-section" data-stale={stale}>
            <div className="transactions-list-heading expense-heading">
              <div>
                <span className="eyebrow">Distribuição</span>
                <h2>Despesas por categoria</h2>
              </div>
              <span>
                {breakdown.length} {breakdown.length === 1 ? 'categoria' : 'categorias'}
              </span>
            </div>
            <div className="breakdown">
              {breakdown.map((b) => (
                <div className="progress-card expense-progress-card" key={b.name}>
                  <span>
                    <b>{b.name}</b>
                    <em>
                      {showMoney(b.value)} ·{' '}
                      {Number(total) ? Math.round((b.value / Number(total)) * 100) : 0}%
                    </em>
                  </span>
                  <i>
                    <b
                      style={{ width: `${Number(total) ? (b.value / Number(total)) * 100 : 0}%` }}
                    />
                  </i>
                </div>
              ))}
            </div>
          </section>
        )}
        <TransactionList
          type={type}
          onEdit={(transaction) => {
            setEditing(transaction);
            setOpen(true);
          }}
        />
      </section>
      {open && (
        <TransactionModal
          type={type}
          transaction={editing}
          onClose={() => {
            setOpen(false);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
