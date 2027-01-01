import { istDay, usedUnusually, alertThreshold, istMonth, monthBefore, monthRange, shouldSendLink } from './ai-credit-notices.util';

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

describe('shouldSendLink', () => {
  const sent = (threshold: number, day = '2031-03-10') => ({ threshold, sentAt: new Date(`${day}T06:00:00Z`) });
  it.each([
    ['the first one', 80, null, false, true],
    ['80 again this month', 80, sent(80), false, false],
    ['0 after 80', 100, sent(80), false, true],
    ['0 again', 100, sent(100), false, false],
    ['80 after 0', 80, sent(100), false, false],
    ['low right after buying', 80, sent(80), true, false],
    ['out again after buying', 100, sent(100), true, true],
    ['a new month', 80, sent(100, '2031-02-28'), false, true],
  ] as const)('%s', (_name, reached, last, bought, send) => {
    expect(shouldSendLink(reached, '2031-03', last, bought)).toBe(send);
  });
});

describe('unusual use', () => {
  const rule = { times: 3, min: 30 };
  it.each([
    [29, 0, false], // under the smallest amount, even for a new person
    [30, 0, true],
    [30, 140, false], // exactly 3 times their average of 10
    [31, 140, true],
    [100, 14 * 40, false],
  ])('%d credits today after %d in 14 days: %s', (today, before, unusual) => expect(usedUnusually(today, before, rule)).toBe(unusual));
  it('days are Indian days', () => expect([istDay(new Date('2031-03-05T18:29:00Z')), istDay(new Date('2031-03-05T18:30:00Z'))]).toEqual(['2031-03-05', '2031-03-06']));
});
