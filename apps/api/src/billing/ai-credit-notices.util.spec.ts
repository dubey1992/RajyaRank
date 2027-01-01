import { alertThreshold, istMonth, monthBefore, monthRange } from './ai-credit-notices.util';

describe('alertThreshold', () => {
  it.each([
    [21, 79, null],
    [20, 80, 80],
    [1, 99, 80],
    [0, 100, 100],
    [0, 1, 100],
    [0, 0, null], // ran out in an earlier month, or never had any
    [500, 0, null],
  ])('%i left and %i used: %s', (balance, used, expected) => expect(alertThreshold(balance, used)).toBe(expected));
});

describe('months in Indian time', () => {
  it('starts at midnight in India, 18:30 UTC the day before', () => {
    expect(istMonth(new Date('2026-12-31T18:29:59.999Z'))).toBe('2026-12');
    expect(istMonth(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01');
    expect(monthRange('2026-12')).toEqual({ gte: new Date('2026-11-30T18:30:00Z'), lt: new Date('2026-12-31T18:30:00Z') });
  });
  it('goes back over a new year', () => expect(monthBefore('2027-01')).toBe('2026-12'));
});
