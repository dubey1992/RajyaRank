import { startOfDay } from './study-plan.service';

it('uses the Asia/Kolkata calendar day, not UTC, for a late-evening UTC instant', () => {
  // 2026-12-29T20:00:00Z is 2026-12-30T01:30 IST — already tomorrow in IST
  // while still today in UTC. The dashboard reads "today" via
  // Intl.DateTimeFormat(..., {timeZone: 'Asia/Kolkata'}), so the plan's own
  // day boundary must agree, not fall back a day as the old UTC-only
  // Date.UTC(d.getUTCFullYear(), ...) implementation did.
  const result = startOfDay(new Date('2026-12-29T20:00:00.000Z'));
  expect(result.toISOString()).toBe('2026-12-30T00:00:00.000Z');
});

it('uses the Asia/Kolkata calendar day for a daytime UTC instant too', () => {
  // 2026-06-15T09:00:00Z is 2026-06-15T14:30 IST — same calendar day in both.
  const result = startOfDay(new Date('2026-06-15T09:00:00.000Z'));
  expect(result.toISOString()).toBe('2026-06-15T00:00:00.000Z');
});
