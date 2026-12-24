import type { Request } from 'express';
import type { ApiEnv } from '@rajyarank/config/env';
import { accessCookieName } from './cookies';

/**
 * COOKIE_DOMAIN is deliberately shared (e.g. `.rajyarank.com`) so a staff
 * login on the web app's staff tab can hand off an already-authenticated
 * session to the admin portal (see AuthController). The side effect: a
 * browser that has EVER logged into the admin portal keeps a live STAFF
 * cookie, which — with a fixed `STAFF ?? STUDENT` lookup order — silently
 * shadowed every student-only endpoint for that browser (e.g. a Content
 * Admin who is also an enrolled student got 403s on /student/* forever,
 * with no obvious cause). Origin tells us which app is actually asking:
 * the web app never needs the STAFF cookie for itself (it only ever
 * captures one to immediately redirect to ADMIN_PUBLIC_URL), so prefer
 * STUDENT there; keep the original STAFF-first order for the admin origin
 * and for anything without a recognizable Origin (same-origin/non-browser
 * callers), where the old behavior was never actually wrong.
 */
export function accessTokenFrom(req: Request & { cookies?: Record<string, string> }, env: ApiEnv): string | null {
  const auth = req.header('authorization');
  if (auth?.startsWith('Bearer ')) return auth.slice(7);
  const staff = req.cookies?.[accessCookieName('STAFF')] ?? null;
  const student = req.cookies?.[accessCookieName('STUDENT')] ?? null;
  if (req.header('origin') === env.WEB_PUBLIC_URL) return student ?? staff;
  return staff ?? student;
}
