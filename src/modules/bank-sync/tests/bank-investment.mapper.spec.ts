import { findAnswered, toInvestments } from '../investments/bank-investment.mapper';
import { PluggyAccount, PluggyInvestment } from '../pluggy/pluggy.types';

const reserve = (name: string, amounts: number[], index?: number) => ({
  name,
  availableAmounts: amounts.map((amount) => ({
    amount,
    remuneration: { indexer: 'CDI', postFixedIndexerPercentage: index },
  })),
});
const account = (reservedBalances: ReturnType<typeof reserve>[]): PluggyAccount => ({
  id: 'acc-1',
  type: 'BANK',
  name: 'Conta Exemplo',
  balance: 10,
  bankData: { reservedBalances },
});
const cdb = (id: string, overrides: Partial<PluggyInvestment> = {}): PluggyInvestment => ({
  id,
  name: 'CDB - Banco Exemplo',
  type: 'FIXED_INCOME',
  subtype: 'CDB',
  balance: 100,
  amountOriginal: 90,
  rate: 100,
  rateType: 'CDI',
  status: 'ACTIVE',
  ...overrides,
});

describe('findAnswered', () => {
  const box = account([reserve('Viagem', [10])]);
  const silent = { ...box, bankData: { reservedBalances: null } };

  it('tells an empty list from no answer', () => {
    expect(findAnswered([account([])], [cdb('a')])).toEqual({ reserves: true, investments: true });
    expect(findAnswered([silent], [])).toEqual({ reserves: false, investments: false });
  });

  it('does not trust a savings box without its balance, nor late data', () => {
    const late = { isUpdated: false };

    expect(findAnswered([account([reserve('Viagem', [])])], []).reserves).toBe(false);
    expect(findAnswered([box], [cdb('a')], { accounts: late, investments: late })).toEqual({
      reserves: false,
      investments: false,
    });
  });
});

describe('toInvestments', () => {
  it('leaves out a savings box that came without its balance', () => {
    expect(toInvestments([account([reserve('Viagem', [])])], [])).toEqual([]);
  });

  it('reads a savings box inside the account, without guessing what was invested', () => {
    expect(toInvestments([account([reserve('Viagem', [150.1, 0.2], 1.2)])], [])).toEqual([
      {
        key: 'RESERVE|acc-1|viagem',
        kind: 'RESERVE',
        name: 'Viagem',
        balance: '150.30',
        investedAmount: null,
        rate: '120.00',
        rateType: 'CDI',
      },
    ]);
  });

  it('adds up deposits with the same name and rate, whatever their ids', () => {
    const items = toInvestments([], [cdb('a'), cdb('b', { balance: 50.5, amountOriginal: 50 })]);

    expect(items).toEqual([
      expect.objectContaining({
        kind: 'FIXED_INCOME',
        balance: '150.50',
        investedAmount: '140.00',
      }),
    ]);
    expect(toInvestments([], [cdb('c')])[0].key).toBe(items[0].key);
  });

  it('keeps different rates apart', () => {
    expect(toInvestments([], [cdb('a'), cdb('b', { rate: 115 })])).toHaveLength(2);
  });

  it('tells stocks apart by code and does not invent the invested amount', () => {
    const stock = { type: 'EQUITY', subtype: 'STOCK', amountOriginal: null, rate: null };
    const items = toInvestments(
      [],
      [
        cdb('a', { ...stock, name: 'Empresa', code: 'ABCD3', rateType: null }),
        cdb('b', { ...stock, name: 'Empresa', code: 'ABCD4', rateType: null }),
      ],
    );

    expect(items.map(({ key }) => key)).toEqual([
      expect.stringContaining('abcd3'),
      expect.stringContaining('abcd4'),
    ]);
    expect(items[0]).toMatchObject({ investedAmount: null, rate: null, rateType: null });
  });

  it('counts a withdrawn investment as zero and leaves its past out of the invested amount', () => {
    const withdrawn = cdb('b', { status: 'TOTAL_WITHDRAWAL', balance: 70, amountOriginal: 60 });

    expect(toInvestments([], [cdb('a'), withdrawn])).toEqual([
      expect.objectContaining({ balance: '100.00', investedAmount: '90.00' }),
    ]);
    expect(toInvestments([], [withdrawn])).toEqual([expect.objectContaining({ balance: '0.00' })]);
  });

  it('has no invested amount when one of the deposits does not tell it', () => {
    expect(toInvestments([], [cdb('a'), cdb('b', { amountOriginal: null })])[0]).toMatchObject({
      investedAmount: null,
    });
  });

  it('leaves out other currencies and fits long names', () => {
    const [item, ...others] = toInvestments(
      [],
      [cdb('a', { currencyCode: 'USD' }), cdb('b', { name: 'N'.repeat(400) })],
    );

    expect(others).toEqual([]);
    expect(item.name).toHaveLength(160);
    expect(item.key.length).toBeLessThanOrEqual(255);
  });
});
