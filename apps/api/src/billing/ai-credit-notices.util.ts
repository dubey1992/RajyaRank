const IST = 330 * 60_000;

/** YYYY-MM in Indian time. */
export const istMonth = (at: Date) => new Date(at.getTime() + IST).toISOString().slice(0, 7);

/** The first moment of a month in Indian time, and of the month after it. */
export function monthRange(month: string): { gte: Date; lt: Date } {
  const [year, m] = month.split('-').map(Number) as [number, number];
  return { gte: new Date(Date.UTC(year, m - 1, 1) - IST), lt: new Date(Date.UTC(year, m, 1) - IST) };
}

export const monthBefore = (month: string) => istMonth(new Date(monthRange(month).gte.getTime() - 1));

/** Which warning fits, as percent used: 100 when nothing is left, 80 when a
 *  fifth or less is. What the institute had this month is what is left plus
 *  what it used. Nothing used this month means nothing ran out this month. */
export function alertThreshold(balance: number, usedThisMonth: number): 80 | 100 | null {
  if (usedThisMonth <= 0) return null;
  if (balance <= 0) return 100;
  return balance * 4 <= usedThisMonth ? 80 : null;
}
