import { saoPauloDay, saoPauloDayStart, saoPauloMonthRange } from './sao-paulo-date.util';

describe('sao paulo dates', () => {
  it('uses the local day, not the UTC one', () => {
    expect(saoPauloDay(new Date('2027-01-01T01:00:00.000Z'))).toBe('2026-12-31');
    expect(saoPauloDay(new Date('2027-01-01T03:00:00.000Z'))).toBe('2027-01-01');
  });

  it('starts the day at 03:00 UTC', () => {
    expect(saoPauloDayStart('2026-10-23')).toEqual(new Date('2026-10-23T03:00:00.000Z'));
  });

  it('covers the local month, keeping the last night of the year in December', () => {
    const december = saoPauloMonthRange(2026, 12);

    expect(december).toEqual({
      gte: new Date('2026-12-01T03:00:00.000Z'),
      lt: new Date('2027-01-01T03:00:00.000Z'),
    });
    expect(new Date('2027-01-01T01:00:00.000Z') < december.lt).toBe(true);
  });
});
