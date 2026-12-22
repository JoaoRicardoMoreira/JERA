import { MovementData } from '../pluggy/pluggy.mapper';
import { reconcileMovements, StoredMovement } from '../reconcile-movements';

const movement = (pluggyId: string, overrides: Partial<MovementData> = {}): MovementData => ({
  pluggyId,
  occurredAt: new Date('2026-12-10T14:30:00.000Z'),
  description: 'Corrida Exemplo',
  amount: '-20.00',
  status: 'POSTED',
  operationType: null,
  pluggyCategory: null,
  isOwnTransfer: false,
  isPersonTransfer: false,
  installmentNumber: null,
  totalInstallments: null,
  purchasedAt: null,
  billDate: null,
  ...overrides,
});
const stored = (data: MovementData, overrides: Partial<StoredMovement> = {}): StoredMovement => ({
  ...data,
  id: `row-${data.pluggyId}`,
  missingSince: null,
  removedAt: null,
  ...overrides,
});
const installment = (
  pluggyId: string,
  installmentNumber: number,
  purchasedAt = '2026-11-02T12:00:00.000Z',
  overrides: Partial<MovementData> = {},
) =>
  movement(pluggyId, {
    installmentNumber,
    totalInstallments: 10,
    purchasedAt: new Date(purchasedAt),
    ...overrides,
  });
const summary = (before: StoredMovement[], now: MovementData[]) => {
  const { matched, created, missing } = reconcileMovements(before, now);
  return {
    matched: matched.map((pair) => `${pair.stored.pluggyId}>${pair.incoming.pluggyId}`).sort(),
    created: created.map((item) => item.pluggyId),
    missing: missing.map((item) => item.pluggyId),
  };
};

describe('reconcileMovements', () => {
  it('matches everything by id on a repeated sync', () => {
    const now = [movement('a'), movement('b'), installment('c', 1)];

    expect(
      summary(
        now.map((item) => stored(item)),
        now,
      ),
    ).toEqual({ matched: ['a>a', 'b>b', 'c>c'], created: [], missing: [] });
  });

  it('matches by id even when date and amount changed', () => {
    const changed = movement('a', {
      amount: '-25.00',
      occurredAt: new Date('2026-12-11T10:00:00.000Z'),
    });

    expect(summary([stored(movement('a'))], [changed]).matched).toEqual(['a>a']);
  });

  it('keeps tied identical installments in place when ids change', () => {
    const cheap = { amount: '-10.00' };
    const expensive = { amount: '-20.00' };
    const before = [
      stored(installment('old-cheap', 1, undefined, cheap)),
      stored(installment('old-expensive', 1, undefined, expensive)),
    ];
    const now = [
      installment('new-expensive', 1, undefined, expensive),
      installment('new-cheap', 1, undefined, cheap),
    ];

    expect(summary(before, now).matched).toEqual([
      'old-cheap>new-cheap',
      'old-expensive>new-expensive',
    ]);
  });

  it('matches an installment whose id, date and description changed', () => {
    const before = installment('old', 3, undefined, { description: 'LOJA*AB' });
    const now = installment('new', 3, undefined, {
      description: 'LOJA*ABCDEF',
      occurredAt: new Date('2027-01-10T14:30:00.000Z'),
    });

    expect(summary([stored(before)], [now])).toEqual({
      matched: ['old>new'],
      created: [],
      missing: [],
    });
  });

  it('does not mix installments of two purchases', () => {
    const other = '2026-11-02T12:05:00.000Z';

    expect(
      summary(
        [stored(installment('a3', 3)), stored(installment('b3', 3, other))],
        [installment('b3-new', 3, other), installment('b4-new', 4, other)],
      ),
    ).toEqual({ matched: ['b3>b3-new'], created: ['b4-new'], missing: ['a3'] });
  });

  it('matches a single purchase whose id changed', () => {
    expect(summary([stored(movement('old'))], [movement('new')])).toEqual({
      matched: ['old>new'],
      created: [],
      missing: [],
    });
  });

  it('keeps two equal rides at different times', () => {
    const later = { occurredAt: new Date('2026-12-10T18:00:00.000Z') };

    expect(
      summary(
        [stored(movement('go')), stored(movement('back', later))],
        [movement('back-new', later), movement('go-new')],
      ),
    ).toEqual({ matched: ['back>back-new', 'go>go-new'], created: [], missing: [] });
  });

  it('pairs identical candidates by closest description', () => {
    const named = (id: string, description: string) => movement(id, { description });

    expect(
      summary(
        [stored(named('1', 'Loja A')), stored(named('2', 'Mercado B'))],
        [named('3', 'MERCADO B2'), named('4', 'loja á')],
      ).matched,
    ).toEqual(['1>4', '2>3']);
  });

  it('keeps the extra one as new', () => {
    expect(summary([stored(movement('a'))], [movement('b'), movement('c')])).toEqual({
      matched: ['a>b'],
      created: ['c'],
      missing: [],
    });
  });

  it('does not reuse by value a movement already matched by id', () => {
    expect(summary([stored(movement('a'))], [movement('b'), movement('a')])).toEqual({
      matched: ['a>a'],
      created: ['b'],
      missing: [],
    });
  });

  it('counts once a movement repeated in the answer', () => {
    expect(summary([], [movement('a'), movement('a')]).created).toEqual(['a']);
  });

  it('reports what did not come, except what was already removed', () => {
    const removed = stored(movement('gone', { amount: '-9.00' }), { removedAt: new Date() });

    expect(summary([stored(movement('a')), removed], []).missing).toEqual(['a']);
  });

  it('matches a removed movement that came back, preferring a live one', () => {
    const removed = stored(movement('removed'), { removedAt: new Date() });

    expect(summary([removed], [movement('new')]).matched).toEqual(['removed>new']);
    expect(summary([removed, stored(movement('live'))], [movement('new')])).toEqual({
      matched: ['live>new'],
      created: [],
      missing: [],
    });
  });
});
