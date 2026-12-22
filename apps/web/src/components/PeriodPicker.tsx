'use client';

import { useFinance } from './FinanceProvider';

const months = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

export function PeriodPicker() {
  const { month, year, setPeriod } = useFinance();
  const currentYear = new Date().getFullYear();
  const firstYear = Math.max(MIN_YEAR, Math.min(year, currentYear - 10));
  const lastYear = Math.min(MAX_YEAR, Math.max(year, currentYear + 5));
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index);

  function step(offset: 1 | -1) {
    const target = new Date(year, month - 1 + offset, 1);
    setPeriod(target.getMonth() + 1, target.getFullYear());
  }

  return (
    <div className="period-controls" role="group" aria-label="Período">
      <button
        type="button"
        className="period-step"
        aria-label="Mês anterior"
        disabled={year === MIN_YEAR && month === 1}
        onClick={() => step(-1)}
      >
        ‹
      </button>
      <select
        className="period-month"
        aria-label="Mês"
        value={month}
        onChange={(event) => setPeriod(Number(event.target.value), year)}
      >
        {months.map((label, index) => (
          <option value={index + 1} key={label}>
            {label}
          </option>
        ))}
      </select>
      <select
        className="period-year"
        aria-label="Ano"
        value={year}
        onChange={(event) => setPeriod(month, Number(event.target.value))}
      >
        {years.map((value) => (
          <option value={value} key={value}>
            {value}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="period-step"
        aria-label="Próximo mês"
        disabled={year === MAX_YEAR && month === 12}
        onClick={() => step(1)}
      >
        ›
      </button>
    </div>
  );
}
