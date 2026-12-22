import { Candidate, matchExisting } from '../entries/match-existing';

const movement = (amount: string, day = '2027-01-10') => ({
  amount,
  occurredAt: new Date(`${day}T15:00:00.000Z`),
});
const bill = (overrides: Partial<Candidate> = {}): Candidate => ({
  kind: 'PAYABLE',
  id: 'bill',
  direction: 'OUT',
  amount: '100.00',
  date: new Date('2027-01-10T12:00:00.000Z'),
  recurrenceId: 'recurrence',
  fromBill: true,
  ...overrides,
});
const linked = (result: ReturnType<typeof matchExisting>) =>
  result && 'link' in result ? result.link.id : result;

describe('matchExisting', () => {
  it('links the only bill with the same amount', () => {
    expect(linked(matchExisting(movement('-100.00'), [bill()], null))).toBe('bill');
  });

  it.each([
    ['2027-01-05', 'bill'],
    ['2027-01-15', 'bill'],
    ['2027-01-04', null],
    ['2027-01-16', null],
  ])('accepts a bill up to 5 days away: %s', (day, expected) => {
    expect(linked(matchExisting(movement('-100.00', day), [bill()], null))).toBe(expected);
  });

  it('counts days in São Paulo', () => {
    const night = { amount: '-100.00', occurredAt: new Date('2027-01-16T01:00:00.000Z') };

    expect(linked(matchExisting(night, [bill()], null))).toBe('bill');
  });

  it('accepts a manual entry up to 3 days away, and one from a bill up to 5', () => {
    const entry = bill({ kind: 'TRANSACTION', recurrenceId: null });
    const manual = { ...entry, fromBill: false };

    expect(linked(matchExisting(movement('-100.00', '2027-01-13'), [manual], null))).toBe('bill');
    expect(matchExisting(movement('-100.00', '2027-01-14'), [manual], null)).toBeNull();
    expect(linked(matchExisting(movement('-100.00', '2027-01-14'), [entry], null))).toBe('bill');
  });

  it('never crosses money in with money out', () => {
    expect(matchExisting(movement('100.00'), [bill()], null)).toBeNull();
  });

  it.each([
    ['-108.00', 'bill'],
    ['-110.00', 'bill'],
    ['-125.00', { doubt: true }],
    ['-75.00', { doubt: true }],
    ['-131.00', null],
  ])('with a known merchant, reads %s', (amount, expected) => {
    expect(linked(matchExisting(movement(amount), [bill()], 'recurrence'))).toEqual(expected);
  });

  it('needs the same amount from an unknown merchant', () => {
    expect(matchExisting(movement('-101.00'), [bill()], null)).toBeNull();
    expect(matchExisting(movement('-101.00'), [bill({ recurrenceId: null })], null)).toBeNull();
  });

  it('asks when two fit, unless the merchant is known for one of them', () => {
    const both = [bill(), bill({ id: 'other', recurrenceId: 'other-recurrence' })];

    expect(matchExisting(movement('-100.00'), both, null)).toEqual({ doubt: true });
    expect(linked(matchExisting(movement('-100.00'), both, 'other-recurrence'))).toBe('other');
  });
});
