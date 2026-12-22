'use client';

import { money } from '@/lib/api';
import type { Transaction, TransactionGroup, TransactionType } from '@/lib/types';
import { useFinance } from './FinanceProvider';
import { TransactionTable } from './TransactionTable';

export function TransactionGroups({
  type,
  groups,
  onEdit,
}: {
  type: TransactionType;
  groups: TransactionGroup[];
  onEdit(transaction: Transaction): void;
}) {
  const { valuesVisible } = useFinance();

  return (
    <div className="transaction-groups">
      {groups.map((group) => (
        <details key={group.key}>
          <summary>
            <strong>{group.name}</strong>
            <small>
              {group.count} {group.count === 1 ? 'lançamento' : 'lançamentos'}
            </small>
            <span className={type === 'INCOME' ? 'income' : ''}>
              {valuesVisible ? money(group.total) : 'R$ ••••••'}
            </span>
          </summary>
          <TransactionTable type={type} items={group.items} onEdit={onEdit} />
        </details>
      ))}
    </div>
  );
}
