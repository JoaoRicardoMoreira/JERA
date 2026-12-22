'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useFinance } from '@/components/FinanceProvider';
import { useBankAction } from '@/components/useBank';
import { errorMessage, money } from '@/lib/api';
import type { BankPosition, FinancialGoal } from '@/lib/types';

const kinds: Record<string, string> = {
  RESERVE: 'Cofrinho',
  FIXED_INCOME: 'Renda fixa',
  EQUITY: 'Ações',
  ETF: 'ETF',
  MUTUAL_FUND: 'Fundo',
  SECURITY: 'Previdência',
  COE: 'COE',
};
const rateNames: Record<string, string> = { CDI: 'do CDI', SELIC: 'da Selic' };
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** O que o banco informou, e em que lugar do Jera cada valor conta. */
export function BankPositions({
  positions,
  goals,
}: {
  positions: BankPosition[];
  goals: FinancialGoal[];
}) {
  const institutions = [...new Set(positions.map((position) => position.institution))];

  return (
    <section className="contribution-section">
      <header>
        <div>
          <span className="eyebrow">Nos bancos</span>
          <h2>Seus cofrinhos e investimentos</h2>
        </div>
      </header>
      <p className="muted bank-positions-hint">
        {goals.length ? (
          'O dinheiro de uma meta está em um destes? Escolha a meta: ela passa a acompanhar o saldo do banco, e o valor digitado deixa de somar.'
        ) : (
          <>
            Para um cofrinho contar em uma meta, <Link href="/metas">crie a meta</Link> primeiro.
          </>
        )}
      </p>
      {institutions.map((institution) => (
        <div key={institution}>
          <h3 className="bank-positions-title">{institution}</h3>
          <div className="contribution-list">
            {positions
              .filter((position) => position.institution === institution)
              .map((position) => (
                <PositionRow key={position.id} position={position} goals={goals} />
              ))}
          </div>
        </div>
      ))}
    </section>
  );
}

function PositionRow({ position, goals }: { position: BankPosition; goals: FinancialGoal[] }) {
  const { valuesVisible } = useFinance();
  const act = useBankAction();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const { name, balance, investedAmount, financialGoalId } = position;
  const showMoney = (value: string | number) => (valuesVisible ? money(value) : 'R$ ••••••');
  const profit = Number(balance) - Number(investedAmount);

  // Mostra a escolha até os dados novos chegarem, para ela não parecer desfeita.
  useEffect(() => setChosen(null), [financialGoalId]);

  async function choose(goalId: string) {
    setSaving(true);
    setChosen(goalId);
    setError('');
    try {
      await act(`/bank/investments/${position.id}`, 'PATCH', { financialGoalId: goalId || null });
    } catch (reason) {
      setChosen(null);
      setError(errorMessage(reason, 'Não foi possível salvar sua escolha.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="contribution-row bank-position">
      <div>
        <strong>{name}</strong>
        <small>{describe(position)}</small>
      </div>
      <div>
        <strong>{showMoney(balance)}</strong>
        {investedAmount !== null && (
          <small>
            {profit < 0 ? 'Perdeu' : 'Rendeu'} {showMoney(Math.abs(profit))}
          </small>
        )}
      </div>
      <label>
        <small>Conta em</small>
        <select
          aria-label={`Onde ${name} conta`}
          value={chosen ?? financialGoalId ?? ''}
          disabled={saving}
          onChange={(event) => void choose(event.target.value)}
        >
          <option value="">Investimentos</option>
          {goals.map((goal) => (
            <option value={goal.id} key={goal.id}>
              Meta: {goal.name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function describe({ kind, rate, rateType }: BankPosition): string {
  const reference = rateType && rateNames[rateType];
  return [
    kinds[kind] ?? 'Investimento',
    rate && reference && `${number.format(Number(rate))}% ${reference}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
