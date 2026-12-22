'use client';

import { money } from '@/lib/api';
import { useFinance } from './FinanceProvider';
import { useBankCommitments } from './useBank';

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

/** Parcelas que já foram compradas e ainda vão vencer. */
export function CycleCommitments() {
  const { valuesVisible } = useFinance();
  const { data } = useBankCommitments();
  const showMoney = (value: string) => (valuesVisible ? money(value) : 'R$ ••••••');

  if (!data || Number(data.remainingTotal) === 0) return null;

  return (
    <section className="cycle-commitments">
      <header>
        <div>
          <span className="eyebrow">Parcelas do cartão</span>
          <h2>Já comprometido</h2>
        </div>
        <span>{showMoney(data.remainingTotal)} no total</span>
      </header>
      <dl>
        {data.months.map(({ month, year, total }) => (
          <div key={`${year}-${month}`}>
            <dt>{monthName.format(new Date(year, month - 1, 1))}</dt>
            <dd>{showMoney(total)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
