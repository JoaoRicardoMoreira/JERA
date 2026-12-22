import { Prisma } from '@prisma/client';

export interface MonthPeriod {
  year: number;
  month: number;
}

export interface ValuedPosition {
  /** Meta que segue este investimento; nulo quando ele conta em Investimentos. */
  goalId: string | null;
  months: (MonthPeriod & { balance: Prisma.Decimal })[];
}

const order = ({ year, month }: MonthPeriod) => year * 12 + month;

/** Saldo no mês, ou o último conhecido antes dele; nulo quando o banco ainda não tinha informado. */
export function balanceAt(position: ValuedPosition, period: MonthPeriod): Prisma.Decimal | null {
  const [latest] = position.months
    .filter((month) => order(month) <= order(period))
    .sort((a, b) => order(b) - order(a));

  return latest?.balance ?? null;
}

/** Soma dos saldos no mês; nulo quando nenhum era conhecido. */
export function totalAt(positions: ValuedPosition[], period: MonthPeriod): Prisma.Decimal | null {
  const known = positions.flatMap((position) => balanceAt(position, period) ?? []);

  return known.length
    ? known.reduce((total, balance) => total.plus(balance), new Prisma.Decimal(0))
    : null;
}

/**
 * Patrimônio investido no mês. Os aportes digitados quase sempre são o mesmo dinheiro que o banco
 * informa, então só somam a ele se a pessoa pedir. Antes do banco, valem sozinhos.
 */
export function investedAt(
  positions: ValuedPosition[],
  period: MonthPeriod,
  manual: Prisma.Decimal,
  includeManual: boolean,
): Prisma.Decimal {
  if (totalAt(positions, period) === null) {
    return manual;
  }

  const bank = totalAt(
    positions.filter(({ goalId }) => !goalId),
    period,
  );

  return (bank ?? new Prisma.Decimal(0)).plus(includeManual ? manual : 0);
}
