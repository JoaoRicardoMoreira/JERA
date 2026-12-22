import { toAccountData, toMovementData } from '../pluggy/pluggy.mapper';
import { PluggyAccount, PluggyTransaction } from '../pluggy/pluggy.types';

const bank: PluggyAccount = {
  id: 'bank-1',
  type: 'BANK',
  name: 'Conta Exemplo',
  balance: 100.1,
  taxNumber: '111.222.333-44',
};
const card: PluggyAccount = { id: 'card-1', type: 'CREDIT', name: 'Cartão', balance: 900 };
const transaction = (overrides: Partial<PluggyTransaction> = {}): PluggyTransaction => ({
  id: 'transaction-1',
  date: '2026-12-10T14:30:00.000Z',
  description: 'Padaria Exemplo',
  amount: -50,
  type: 'DEBIT',
  status: 'POSTED',
  ...overrides,
});
const party = (value: string, type?: string) => ({ documentNumber: { value, type } });

describe('toMovementData', () => {
  it('translates a movement', () => {
    expect(
      toMovementData(transaction({ operationType: 'PIX', category: 'Groceries' }), bank),
    ).toEqual({
      pluggyId: 'transaction-1',
      occurredAt: new Date('2026-12-10T14:30:00.000Z'),
      description: 'Padaria Exemplo',
      amount: '-50.00',
      status: 'POSTED',
      operationType: 'PIX',
      pluggyCategory: 'Groceries',
      isOwnTransfer: false,
      isPersonTransfer: true,
      installmentNumber: null,
      totalInstallments: null,
      purchasedAt: null,
      billDate: null,
    });
  });

  describe('invoice of a card purchase', () => {
    const billDate = (
      billForecastDate: string | null | undefined,
      dueDate: string | null = '2026-12-04T00:00:00.000Z',
      account = card,
    ) =>
      toMovementData(transaction({ creditCardMetadata: { billForecastDate } }), {
        ...account,
        creditData: { balanceDueDate: dueDate },
      }).billDate;

    it('falls on the due day of the month the bank forecasts', () => {
      expect(billDate('2027-01')).toEqual(new Date('2027-01-04T12:00:00.000Z'));
      expect(billDate('2027-02', '2026-12-31T00:00:00.000Z')).toEqual(
        new Date('2027-02-28T12:00:00.000Z'),
      );
      expect(billDate('2027-01', null)).toEqual(new Date('2027-01-01T12:00:00.000Z'));
    });

    it('is unknown without a valid forecast or outside a card', () => {
      expect(billDate(null)).toBeNull();
      expect(billDate(undefined)).toBeNull();
      expect(billDate('2027-13')).toBeNull();
      expect(billDate('soon')).toBeNull();
      expect(billDate('2027-01', '2026-12-04T00:00:00.000Z', bank)).toBeNull();
    });
  });

  it.each([
    ['money out of the account', bank, { type: 'DEBIT', amount: -50 }, '-50.00'],
    ['money into the account', bank, { type: 'CREDIT', amount: 20 }, '20.00'],
    ['card purchase', card, { type: 'DEBIT', amount: 104.94 }, '-104.94'],
    ['card payment', card, { type: 'CREDIT', amount: -752.23 }, '752.23'],
    [
      'purchase in another currency',
      card,
      { type: 'DEBIT', amount: 10, amountInAccountCurrency: 55.3 },
      '-55.30',
    ],
  ] as const)('uses one sign for %s', (_name, account, overrides, expected) => {
    expect(toMovementData(transaction(overrides), account).amount).toBe(expected);
  });

  it('keeps installment data only when there is more than one', () => {
    const purchaseDate = '2026-11-02T12:00:00.000Z';
    const read = (installmentNumber: number, totalInstallments: number) => {
      const data = toMovementData(
        transaction({
          creditCardMetadata: { installmentNumber, totalInstallments, purchaseDate },
        }),
        card,
      );
      return [data.installmentNumber, data.totalInstallments, data.purchasedAt];
    };

    expect(read(3, 10)).toEqual([3, 10, new Date(purchaseDate)]);
    expect(read(1, 1)).toEqual([null, null, null]);
  });

  it.each([
    ['category', bank, { category: 'Same person transfer' }, true],
    [
      'receiver of money out',
      bank,
      { type: 'DEBIT', paymentData: { receiver: party('11122233344') } },
      true,
    ],
    [
      'payer of money in',
      bank,
      { type: 'CREDIT', paymentData: { payer: party('111.222.333-44') } },
      true,
    ],
    [
      'own document on the wrong side',
      bank,
      { type: 'DEBIT', paymentData: { payer: party('11122233344') } },
      false,
    ],
    ['someone else', bank, { paymentData: { receiver: party('999.888.777-66') } }, false],
    [
      'no documents at all',
      { ...bank, taxNumber: null },
      { paymentData: { receiver: party('') } },
      false,
    ],
  ] as const)('detects own transfer: %s', (_name, account, overrides, expected) => {
    expect(toMovementData(transaction(overrides), account).isOwnTransfer).toBe(expected);
  });

  it.each([
    ['PIX', 'CPF', true],
    ['OUTROS', 'CPF', true],
    ['PIX', 'CNPJ', false],
    ['PIX', undefined, true],
    ['TED', undefined, true],
    ['OUTROS', undefined, false],
  ])('reads %s to %s as person transfer = %s', (operationType, type, expected) => {
    const paymentData = type ? { receiver: party('99988877766', type) } : null;

    expect(toMovementData(transaction({ operationType, paymentData }), bank).isPersonTransfer).toBe(
      expected,
    );
  });

  it('does not call an own transfer a person transfer', () => {
    const paymentData = { receiver: party('11122233344', 'CPF') };
    const data = toMovementData(transaction({ operationType: 'PIX', paymentData }), bank);

    expect([data.isOwnTransfer, data.isPersonTransfer]).toEqual([true, false]);
  });

  it('fits long texts and names an empty description', () => {
    const long = toMovementData(
      transaction({
        description: 'á'.repeat(300),
        operationType: 'o'.repeat(90),
        category: 'c'.repeat(90),
      }),
      bank,
    );

    expect(
      [long.description, long.operationType, long.pluggyCategory].map((t) => t?.length),
    ).toEqual([255, 60, 80]);
    expect(toMovementData(transaction({ description: ' ' }), bank).description).toBe(
      'Sem descrição',
    );
  });

  it('never carries documents or account numbers', () => {
    const account = {
      ...bank,
      number: '0001/12345-6',
      bankData: { transferNumber: '077/0001/12345-6' },
    } as PluggyAccount;
    const result = JSON.stringify([
      toAccountData(account),
      toMovementData(
        transaction({
          paymentData: { payer: party('11122233344'), receiver: party('55566677788') },
        }),
        account,
      ),
    ]);

    expect(result).not.toMatch(/11122233344|111\.222|55566677788|12345-6/);
  });
});

describe('toAccountData', () => {
  it('translates a bank account, adding up what is reserved', () => {
    const account = {
      ...bank,
      bankData: {
        reservedBalances: [
          { availableAmounts: [{ amount: 10.1 }, { amount: 0.2 }] },
          { availableAmounts: [{ amount: 5 }] },
          { availableAmounts: null },
        ],
      },
    };

    expect(toAccountData(account)).toEqual({
      pluggyId: 'bank-1',
      type: 'BANK',
      name: 'Conta Exemplo',
      balance: '100.10',
      reservedBalance: '15.30',
      creditLimit: null,
      availableLimit: null,
      dueDate: null,
    });
    expect(toAccountData(bank).reservedBalance).toBe('0.00');
  });

  it('translates a card', () => {
    const creditData = {
      creditLimit: 5000,
      availableCreditLimit: 0,
      balanceDueDate: '2027-01-06T00:00:00.000Z',
    };

    expect(toAccountData({ ...card, creditData })).toMatchObject({
      type: 'CREDIT',
      balance: '900.00',
      creditLimit: '5000.00',
      availableLimit: '0.00',
      dueDate: new Date('2027-01-06T00:00:00.000Z'),
    });
  });
});
