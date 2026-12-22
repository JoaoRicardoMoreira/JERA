import { Candidate } from '../entries/match-existing';
import { EntryMovement, LearnedRule, planEntries, Verdict } from '../entries/plan-entries';

const from = new Date('2027-01-01T03:00:00.000Z');
const at = (day: string) => new Date(`${day}T15:00:00.000Z`);
const bank = (id: string, amount: string, overrides: Partial<EntryMovement> = {}) =>
  ({
    id,
    pluggyId: id,
    accountId: 'bank',
    accountType: 'BANK',
    occurredAt: at('2027-01-10'),
    description: 'Loja Exemplo',
    amount,
    status: 'POSTED',
    operationType: null,
    pluggyCategory: null,
    isOwnTransfer: false,
    isPersonTransfer: false,
    installmentNumber: null,
    totalInstallments: null,
    purchasedAt: null,
    billDate: null,
    outcome: null,
    needsReview: false,
    reason: null,
    decidedByUser: false,
    linked: false,
    ...overrides,
  }) satisfies EntryMovement as EntryMovement;
const card = (id: string, amount: string, overrides: Partial<EntryMovement> = {}) =>
  bank(id, amount, { accountId: 'card', accountType: 'CREDIT', ...overrides });
const rule = (overrides: Partial<LearnedRule> = {}): LearnedRule => ({
  merchantKey: 'loja exemplo',
  direction: 'OUT',
  action: 'COUNT',
  categoryId: 'learned-category',
  recurrenceId: null,
  ...overrides,
});
const bill = (overrides: Partial<Candidate> = {}): Candidate => ({
  kind: 'PAYABLE',
  id: 'bill',
  direction: 'OUT',
  amount: '100.00',
  date: at('2027-01-10'),
  recurrenceId: 'recurrence',
  fromBill: true,
  ...overrides,
});
const plan = (
  movements: EntryMovement[],
  candidates: Candidate[] = [],
  rules: LearnedRule[] = [],
) => planEntries({ movements, from, candidates, rules });
const byId = (verdicts: Verdict[]) =>
  Object.fromEntries(
    verdicts.map(({ movementId, outcome, needsReview, reason }) => [
      movementId,
      `${outcome} ${reason}${needsReview ? ' ?' : ''}`,
    ]),
  );
/** O movimento como ficaria guardado depois de aplicada a decisão. */
const applied = (movements: EntryMovement[], verdicts: Verdict[]) =>
  movements.map((movement) => {
    const verdict = verdicts.find(({ movementId }) => movementId === movement.id);
    return verdict
      ? {
          ...movement,
          outcome: verdict.outcome,
          needsReview: verdict.needsReview,
          reason: verdict.reason,
          linked: Boolean(verdict.link),
        }
      : movement;
  });

const invoice = { operationType: 'OPERACAO_CREDITO', description: 'Pagamento de fatura' };
const received = { operationType: 'PAGAMENTO_FATURA', description: 'Pagamento recebido' };

describe('planEntries', () => {
  it.each<[string, EntryMovement, string]>([
    ['2: payment received by the card', card('m', '500.00', received), 'IGNORED CARD_PAYMENT'],
    [
      '2: payment received, by category',
      card('m', '500.00', { pluggyCategory: 'Credit card payment' }),
      'IGNORED CARD_PAYMENT',
    ],
    ['4: card payment without a pair', bank('m', '-500.00', invoice), 'HELD CARD_UNMATCHED ?'],
    [
      '4: card paid by Pix',
      bank('m', '-500.00', { operationType: 'PIX', pluggyCategory: 'Credit card payment' }),
      'HELD CARD_UNMATCHED ?',
    ],
    [
      '5: reserve',
      bank('m', '-50.00', {
        operationType: 'TRANSFERENCIA_SALDO_RESERVADO',
        isOwnTransfer: true,
      }),
      'IGNORED INVESTMENT',
    ],
    [
      '5: withdrawal from the reserve',
      bank('m', '50.00', { operationType: 'TRANSFERENCIA_SALDO_RESERVADO' }),
      'IGNORED INVESTMENT',
    ],
    ['5: own transfer', bank('m', '900.00', { isOwnTransfer: true }), 'IGNORED OWN_TRANSFER'],
    [
      '5: investment',
      bank('m', '-900.00', { pluggyCategory: 'Fixed income' }),
      'IGNORED INVESTMENT',
    ],
    [
      '5: stocks that the bank files as shopping',
      bank('m', '-300.00', {
        operationType: 'RESGATE_APLIC_FINANCEIRA',
        pluggyCategory: 'Shopping',
      }),
      'IGNORED INVESTMENT',
    ],
    [
      '14: store card bill paid to a fund',
      bank('m', '-80.00', { operationType: 'BOLETO', pluggyCategory: 'Mutual funds' }),
      'COUNTED PURCHASE',
    ],
    [
      '14: card purchase filed as an investment',
      card('m', '-80.00', { pluggyCategory: 'Investments' }),
      'COUNTED PURCHASE',
    ],
    ['7: refund without a purchase', card('m', '30.00'), 'HELD REFUND ?'],
    [
      '10: yield',
      bank('m', '0.80', { operationType: 'RESGATE_APLIC_FINANCEIRA' }),
      'COUNTED YIELD',
    ],
    ['11: Pix from a person', bank('m', '50.00', { isPersonTransfer: true }), 'HELD PERSON ?'],
    ['12: Pix to a person', bank('m', '-50.00', { isPersonTransfer: true }), 'COUNTED PERSON ?'],
    ['13: other money in', bank('m', '3000.00'), 'COUNTED OTHER_INCOME ?'],
    ['14: purchase', card('m', '-25.00'), 'COUNTED PURCHASE'],
  ])('rule %s', (_name, movement, expected) => {
    expect(byId(plan([movement]))).toEqual({ m: expected });
  });

  it('rule 1: follows what was learned not to count', () => {
    const rules = [rule({ action: 'IGNORE', categoryId: null })];

    expect(byId(plan([bank('out', '-20.00'), bank('in', '20.00')], [], rules))).toEqual({
      out: 'IGNORED LEARNED',
      in: 'COUNTED OTHER_INCOME ?',
    });
  });

  it('rule 3: ignores a card payment that arrived at the card', () => {
    const pay = bank('pay', '-500.00', invoice);
    const arrived = card('arrived', '500.00', { ...received, occurredAt: at('2027-01-14') });
    const late = { ...arrived, occurredAt: at('2027-01-20') };

    expect(byId(plan([pay, arrived])).pay).toBe('IGNORED CARD_PAYMENT');
    expect(byId(plan([pay, late])).pay).toBe('HELD CARD_UNMATCHED ?');
  });

  it('pairs each payment received with one payment only', () => {
    const verdicts = plan([
      bank('first', '-500.00', invoice),
      bank('second', '-500.00', { ...invoice, occurredAt: at('2027-01-11') }),
      card('arrived', '500.00', received),
    ]);

    expect(byId(verdicts)).toMatchObject({
      first: 'IGNORED CARD_PAYMENT',
      second: 'HELD CARD_UNMATCHED ?',
    });
  });

  it('rule 6: cancels a purchase and its refund', () => {
    const purchase = card('purchase', '-30.00', { occurredAt: at('2027-01-05') });

    expect(byId(plan([purchase, card('refund', '30.00')]))).toEqual({
      purchase: 'IGNORED REFUND',
      refund: 'IGNORED REFUND',
    });
  });

  it('cancels a purchase that already counted', () => {
    const purchase = card('purchase', '-30.00', {
      occurredAt: at('2027-01-05'),
      outcome: 'COUNTED',
      reason: 'PURCHASE',
    });

    expect(byId(plan([purchase, card('refund', '30.00')]))).toEqual({
      purchase: 'IGNORED REFUND',
      refund: 'IGNORED REFUND',
    });
  });

  it('uses movements before the start date only as pairs', () => {
    const purchase = card('purchase', '-30.00', { occurredAt: at('2026-12-28') });

    expect(byId(plan([purchase, card('refund', '30.00')]))).toEqual({ refund: 'IGNORED REFUND' });
  });

  it.each<[string, EntryMovement[]]>([
    ['is linked to a bill', [card('a', '-30.00', { outcome: 'COUNTED', linked: true })]],
    ['was decided by the person', [card('a', '-30.00', { decidedByUser: true })]],
    ['is not the only one', [card('a', '-30.00'), card('b', '-30.00')]],
    ['came later', [card('a', '-30.00', { occurredAt: at('2027-01-12') })]],
    ['is from another shop', [card('a', '-30.00', { description: 'Outra Loja' })]],
  ])('leaves a refund for review when the purchase %s', (_name, purchases) => {
    const early = purchases.map((item) =>
      item.occurredAt > at('2027-01-10') ? item : { ...item, occurredAt: at('2027-01-05') },
    );

    expect(byId(plan([...early, card('refund', '30.00')])).refund).toBe('HELD REFUND ?');
  });

  it('rule 8: links a bill before using a learned category', () => {
    const [verdict] = plan([bank('m', '-100.00')], [bill()], [rule()]);

    expect(verdict).toMatchObject({ outcome: 'COUNTED', reason: 'LINKED', needsReview: false });
    expect(verdict.link?.id).toBe('bill');
  });

  it('uses each bill once', () => {
    const verdicts = plan([bank('first', '-100.00'), bank('second', '-100.00')], [bill()]);

    expect(byId(verdicts)).toEqual({ first: 'COUNTED LINKED', second: 'COUNTED PURCHASE' });
  });

  it('asks when two bills fit', () => {
    const verdicts = plan([bank('m', '-100.00')], [bill(), bill({ id: 'other' })]);

    expect(byId(verdicts)).toEqual({ m: 'HELD LINK_DOUBT ?' });
  });

  it('uses the bill learned for the merchant when the amount varies', () => {
    const learned = [rule({ action: null, categoryId: null, recurrenceId: 'recurrence' })];

    expect(byId(plan([bank('m', '-108.00')], [bill()], learned))).toEqual({
      m: 'COUNTED LINKED',
    });
  });

  it('rule 9: uses the learned category', () => {
    expect(plan([bank('m', '-20.00', { isPersonTransfer: true })], [], [rule()])).toEqual([
      {
        movementId: 'm',
        outcome: 'COUNTED',
        needsReview: false,
        reason: 'LEARNED',
        categoryId: 'learned-category',
      },
    ]);
  });

  it('suggests a category when the learned one no longer exists', () => {
    const movement = bank('m', '-20.00', { pluggyCategory: 'Pharmacy' });

    expect(plan([movement], [], [rule({ categoryId: null })])[0]).toMatchObject({
      reason: 'LEARNED',
      categoryKey: 'SAUDE',
    });
  });

  it('uses the learned answer for an unconnected card and for a refund', () => {
    const rules = [
      rule({ merchantKey: 'banco exemplo' }),
      rule({ merchantKey: 'loja exemplo', direction: 'IN' }),
    ];
    const pay = bank('pay', '-500.00', {
      description: 'Pagamento com Pix Banco Exemplo',
      pluggyCategory: 'Credit card payment',
    });

    expect(byId(plan([pay, card('refund', '30.00')], [], rules))).toEqual({
      pay: 'COUNTED LEARNED',
      refund: 'COUNTED LEARNED',
    });
  });

  it('suggests categories', () => {
    const verdicts = plan([
      bank('company', '-20.00', { operationType: 'PIX', pluggyCategory: 'Pharmacy' }),
      bank('person', '-20.00', { isPersonTransfer: true, pluggyCategory: 'Transfer - PIX' }),
      bank('salary', '3000.00', { pluggyCategory: 'Salary' }),
      bank('yield', '1.00', { pluggyCategory: 'Proceeds interests and dividends' }),
      bank('other', '10.00'),
    ]);

    expect(Object.fromEntries(verdicts.map((v) => [v.movementId, v.categoryKey]))).toEqual({
      company: 'SAUDE',
      person: 'OUTROS',
      salary: 'SALARIO',
      yield: 'INVESTIMENTOS',
      other: undefined,
    });
  });

  it('resolves a held card payment once the card side arrives', () => {
    const pay = bank('pay', '-500.00', {
      ...invoice,
      outcome: 'HELD',
      needsReview: true,
      reason: 'CARD_UNMATCHED',
    });

    expect(byId(plan([pay])).pay).toBeUndefined();
    expect(byId(plan([pay, card('arrived', '500.00', received)])).pay).toBe('IGNORED CARD_PAYMENT');
  });

  it('never revisits what the person decided or what is settled', () => {
    const decided = bank('decided', '-20.00', { decidedByUser: true, outcome: 'IGNORED' });
    const settled = bank('settled', '-20.00', { outcome: 'COUNTED', reason: 'PURCHASE' });

    expect(plan([decided, settled], [], [rule({ action: 'IGNORE' })])).toEqual([]);
  });

  it('ignores movements before the start date', () => {
    expect(plan([bank('m', '-20.00', { occurredAt: new Date('2027-01-01T02:59:59Z') })])).toEqual(
      [],
    );
    expect(plan([bank('m', '-20.00', { occurredAt: from })])).toHaveLength(1);
  });

  it('uses the invoice, not the day of the purchase, to know if a card movement counts', () => {
    const purchase = (id: string, day: string, bill: string) =>
      card(id, '-20.00', { occurredAt: at(day), billDate: at(bill) });

    expect(
      byId(
        plan([
          purchase('january-bill', '2026-12-22', '2027-01-04'),
          purchase('december-bill', '2026-11-28', '2026-12-04'),
        ]),
      ),
    ).toEqual({ 'january-bill': 'COUNTED PURCHASE' });
  });

  it('returns nothing when run again over its own result', () => {
    const movements = [
      bank('pay', '-500.00', invoice),
      card('arrived', '500.00', received),
      bank('unpaired', '-700.00', invoice),
      card('purchase', '-30.00', { occurredAt: at('2027-01-05') }),
      card('refund', '30.00'),
      card('odd-refund', '31.00'),
      bank('person', '-40.00', { isPersonTransfer: true }),
      bank('bill', '-100.00'),
      bank('income', '3000.00'),
    ];
    const first = plan(movements, [bill()]);

    expect(first).toHaveLength(movements.length);
    expect(plan(applied(movements, first))).toEqual([]);
  });

  describe('card payment already counted when the card side arrives', () => {
    const arrived = card('arrived', '500.00', {
      operationType: 'PAGAMENTO_FATURA',
      occurredAt: at('2027-01-12'),
    });
    const payment = (overrides: Partial<EntryMovement>) =>
      bank('pay', '-500.00', {
        description: 'Pagamento de fatura',
        operationType: 'OPERACAO_CREDITO',
        outcome: 'COUNTED',
        ...overrides,
      });

    it.each([
      ['a learned rule', { reason: 'LEARNED' }],
      ['the person', { reason: 'USER', decidedByUser: true }],
    ])('stops counting what %s had counted', (_name, overrides) => {
      expect(byId(plan([payment(overrides), arrived])).pay).toBe('IGNORED CARD_PAYMENT');
    });

    it('keeps what is linked to a bill or is from before the start', () => {
      expect(byId(plan([payment({ linked: true }), arrived])).pay).toBeUndefined();
      expect(
        byId(
          plan([
            payment({ occurredAt: at('2026-12-31') }),
            { ...arrived, occurredAt: at('2027-01-02') },
          ]),
        ).pay,
      ).toBeUndefined();
    });
  });

  describe('decisions made before investments were recognised', () => {
    const stocks = { operationType: 'RESGATE_APLIC_FINANCEIRA', pluggyCategory: 'Shopping' };
    const spent = { ...stocks, outcome: 'COUNTED', reason: 'PURCHASE' } as const;

    it('stops counting stocks as an expense', () => {
      expect(byId(plan([bank('m', '-300.00', spent)]))).toEqual({ m: 'IGNORED INVESTMENT' });
    });

    it('gives saved money its own reason', () => {
      const saved = bank('m', '-50.00', {
        operationType: 'TRANSFERENCIA_SALDO_RESERVADO',
        outcome: 'IGNORED',
        reason: 'OWN_TRANSFER',
      });

      expect(byId(plan([saved]))).toEqual({ m: 'IGNORED INVESTMENT' });
    });

    it('counts a bill that had been taken for an investment', () => {
      const paid = bank('m', '-80.00', {
        operationType: 'BOLETO',
        pluggyCategory: 'Mutual funds',
        outcome: 'IGNORED',
        reason: 'OWN_TRANSFER',
      });

      expect(byId(plan([paid]))).toEqual({ m: 'COUNTED PURCHASE' });
    });

    it.each<[string, Partial<EntryMovement>]>([
      ['what the person decided', { decidedByUser: true }],
      ['what is linked to a bill', { linked: true }],
      ['what is before the start', { occurredAt: at('2026-12-20') }],
      ['what was learned not to count', { outcome: 'IGNORED', reason: 'LEARNED' }],
    ])('keeps %s', (_name, overrides) => {
      expect(plan([bank('m', '-300.00', { ...spent, ...overrides })])).toEqual([]);
    });
  });
});
