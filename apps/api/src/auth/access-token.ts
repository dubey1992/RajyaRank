import type { Request } from 'express';
import type { ApiEnv } from '@rajyarank/config/env';
import { accessCookieName, refreshCookieName } from './cookies';

type Kind = 'STUDENT' | 'STAFF';
type CookieRequest = Request & { cookies?: Record<string, string> };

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
function kindsInOrder(req: CookieRequest, env: ApiEnv): [Kind, Kind] {
  return req.header('origin') === env.WEB_PUBLIC_URL ? ['STUDENT', 'STAFF'] : ['STAFF', 'STUDENT'];
}

/** The session to renew: the one belonging to the site that asks. */
export function refreshCookieFrom(req: CookieRequest, env: ApiEnv): { kind: Kind; token: string } | null {
  for (const kind of kindsInOrder(req, env)) {
    const token = req.cookies?.[refreshCookieName(kind)];
    if (token) return { kind, token };
  }
  return null;
}

/** Access cookies last about 10 minutes. When this site's own one has run out
 *  but can be renewed, the answer is "none", so the caller gets a 401 and
 *  renews it. Using the other site's session instead gave a student who is
 *  also signed in as staff "Student account required". */
export function accessTokenFrom(req: CookieRequest, env: ApiEnv): string | null {
  const auth = req.header('authorization');
  if (auth?.startsWith('Bearer ')) return auth.slice(7);
  const [own, other] = kindsInOrder(req, env);
  const token = req.cookies?.[accessCookieName(own)];
  if (token) return token;
  if (req.cookies?.[refreshCookieName(own)]) return null;
  return req.cookies?.[accessCookieName(other)] ?? null;
}
