import { saoPauloDay, saoPauloDayStart } from './sao-paulo-date.util';

describe('sao paulo dates', () => {
  it('uses the local day, not the UTC one', () => {
    expect(saoPauloDay(new Date('2027-01-01T01:00:00.000Z'))).toBe('2026-12-31');
    expect(saoPauloDay(new Date('2027-01-01T03:00:00.000Z'))).toBe('2027-01-01');
  });

  it('starts the day at 03:00 UTC', () => {
    expect(saoPauloDayStart('2026-10-23')).toEqual(new Date('2026-10-23T03:00:00.000Z'));
  });
});
