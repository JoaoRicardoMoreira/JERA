import { Prisma } from '@prisma/client';

import { balanceAt, investedAt, ValuedPosition } from '../investments/bank-values';

const position = (
  goalId: string | null,
  ...months: [year: number, month: number, balance: string][]
): ValuedPosition => ({
  goalId,
  months: months.map(([year, month, balance]) => ({
    year,
    month,
    balance: new Prisma.Decimal(balance),
  })),
});
const manual = new Prisma.Decimal('1000');
const january = { year: 2027, month: 1 };
const invested = (positions: ValuedPosition[], includeManual = false, period = january) =>
  investedAt(positions, period, manual, includeManual).toFixed(2);

describe('balanceAt', () => {
  const box = position(null, [2027, 2, '30'], [2026, 11, '10']);

  it('uses the last known month up to the period', () => {
    expect(balanceAt(box, { year: 2026, month: 10 })).toBeNull();
    expect(balanceAt(box, { year: 2026, month: 11 })?.toFixed(2)).toBe('10.00');
    expect(balanceAt(box, january)?.toFixed(2)).toBe('10.00');
    expect(balanceAt(box, { year: 2028, month: 1 })?.toFixed(2)).toBe('30.00');
  });
});

describe('investedAt', () => {
  const box = position(null, [2026, 12, '300']);

  it('keeps the typed contributions for who has nothing from the bank', () => {
    expect(invested([])).toBe('1000.00');
  });

  it('uses the bank instead of the typed contributions, unless the person wants both', () => {
    expect(invested([box])).toBe('300.00');
    expect(invested([box], true)).toBe('1300.00');
  });

  it('uses the typed contributions for months before the bank', () => {
    expect(invested([box], false, { year: 2026, month: 11 })).toBe('1000.00');
  });

  it('leaves out what follows a goal, without bringing the typed contributions back', () => {
    expect(invested([box, position('goal', [2026, 12, '500'])])).toBe('300.00');
    expect(invested([position('goal', [2026, 12, '500'])])).toBe('0.00');
  });
});
