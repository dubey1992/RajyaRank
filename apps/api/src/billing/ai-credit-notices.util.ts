import type { AiCreditsOff } from '@rajyarank/contracts';

const IST = 330 * 60_000;

export const creditsOff = (row?: { offAt: Date | null; offReason: string | null } | null): AiCreditsOff | null =>
  row?.offAt ? { since: row.offAt.toISOString(), reason: row.offReason ?? '' } : null;

/** YYYY-MM in Indian time. */
export const istMonth = (at: Date) => new Date(at.getTime() + IST).toISOString().slice(0, 7);

/** YYYY-MM-DD in Indian time. */
export const istDay = (at: Date) => new Date(at.getTime() + IST).toISOString().slice(0, 10);

export const UNUSUAL_USE_DAYS = 14;
/** More than `times` the person's own daily average over the 14 days before,
 *  and at least `min` credits today. `before`: all credits in those days. */
export const usedUnusually = (today: number, before: number, { times, min }: { times: number; min: number }) =>
  today >= min && today * UNUSUAL_USE_DAYS > before * times;

/** The first moment of a month in Indian time, and of the month after it. */
export function monthRange(month: string): { gte: Date; lt: Date } {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return { gte: new Date(Date.UTC(year, m - 1, 1) - IST), lt: new Date(Date.UTC(year, m, 1) - IST) };
}

export const monthBefore = (month: string) => istMonth(new Date(monthRange(month).gte.getTime() - 1));

/** Whether to send a top-up link now. Once a month for each limit, and again
 *  at 0 if credits were bought since the last one and ran out too. */
export function shouldSendLink(reached: 80 | 100, month: string, last: { sentAt: Date; threshold: number } | null, boughtSince: boolean): boolean {
  if (!last || istMonth(last.sentAt) !== month) return true;
  return boughtSince ? reached === 100 : reached > last.threshold;
}

/** Which warning fits, as percent used: 100 when nothing is left, 80 when a
 *  fifth or less is. What the institute had this month is what is left plus
 *  what it used. Nothing used this month means nothing ran out this month. */
export function alertThreshold(balance: number, usedThisMonth: number): 80 | 100 | null {
  if (usedThisMonth <= 0) return null;
  if (balance <= 0) return 100;
  return balance * 4 <= usedThisMonth ? 80 : null;
}
