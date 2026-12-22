'use client';

import { date, money } from '@/lib/api';
import type { Transaction, TransactionType } from '@/lib/types';
import { useFinance } from './FinanceProvider';
import { bankDay } from './useBank';

export function TransactionTable({
  type,
  items,
  onEdit,
}: {
  type: TransactionType;
  items: Transaction[];
  onEdit(transaction: Transaction): void;
}) {
  const { remove, valuesVisible } = useFinance();
  const income = type === 'INCOME';

  return (
    <div className={`table-shell ${income ? 'income-table' : 'expense-table'}`}>
      <table>
        <thead>
          <tr>
            <th>Data</th>
            <th>Descrição</th>
            <th>Categoria</th>
            <th className="right">Valor</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id}>
              <td>{date(t.occurredAt)}</td>
              <td>
                <b>{t.description || 'Sem descrição'}</b>
                {t.totalInstallments && (
                  <span className="installment">
                    {t.installmentNumber} de {t.totalInstallments}
                  </span>
                )}
                {t.purchasedAt && (
                  <span className="installment">compra em {bankDay(t.purchasedAt)}</span>
                )}
              </td>
              <td>
                <span className="pill">{t.categoryName || 'Sem categoria'}</span>
              </td>
              <td className={`right ${income ? 'income' : ''}`}>
                {income ? '+' : '-'} {valuesVisible ? money(t.amount) : 'R$ ••••••'}
              </td>
              <td>
                <div className="table-actions">
                  <button className="text-button" onClick={() => onEdit(t)}>
                    Editar
                  </button>
                  <button
                    className="text-button delete"
                    onClick={() =>
                      confirm('Excluir este lançamento?') && remove(`/transactions/${t.id}`)
                    }
                  >
                    Excluir
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
