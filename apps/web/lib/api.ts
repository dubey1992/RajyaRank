const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export interface ApiError {
  code: string;
  message: string;
  fieldErrors?: { path: string; message: string }[];
}

/** Reads the double-submit CSRF cookie (see apps/api/src/authz/csrf.guard.ts)
 *  — deliberately non-httpOnly so it can be read here and echoed back as a
 *  header on state-changing requests. */
function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|; )rr_csrf=([^;]+)/);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

/** For a request that can't go through apiFetch. */
export function csrfHeader(): Record<string, string> {
  const csrf = readCsrfCookie();
  return csrf ? { 'x-csrf-token': csrf } : {};
}

function rawFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(`${API_URL}/api/v1${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      // For a file the browser sets this itself, with the part boundary.
      ...(init?.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...csrfHeader(),
      ...(init?.headers ?? {}),
    },
  });
}

/** Refresh tokens are single-use (rotation + reuse detection server-side), so
 *  two parallel 401s must NOT each fire their own /auth/refresh — the second
 *  would present the already-rotated token and be treated as theft, revoking
 *  the whole session. All concurrent callers share one in-flight refresh. */
let refreshInFlight: Promise<Response> | null = null;
function refreshOnce(): Promise<Response> {
  refreshInFlight ??= rawFetch('/auth/refresh', { method: 'POST' }).finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/** Browser fetch wrapper: forwards cookies, refreshes once on 401, unwraps the envelope. */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let res = await rawFetch(path, init);
  if (res.status === 401 && path !== '/auth/refresh') {
    const refreshed = await refreshOnce();
    if (refreshed.ok) res = await rawFetch(path, init);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (body as { error?: ApiError }).error ?? { code: 'INTERNAL_ERROR', message: 'Request failed' };
    throw err;
  }
  return (body as { data: T }).data;
}

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — must be build-time inlined,
// not read from the SSR runtime's process.env (Amplify's WEB_COMPUTE platform
// doesn't reliably propagate app-level env vars into the SSR compute layer
// for monorepo builds). This one matters beyond SEO: the Origin header set
// below is what makes AccessGuard's STUDENT-preferred cookie logic trigger
// for SSR requests (see the "shared cookie precedence" fix) — reading the
// localhost fallback here means that Origin never matches the API's
// configured WEB_PUBLIC_URL, silently reverting every server-rendered page
// to the STAFF-first fallback for any browser holding both cookie kinds.
const OWN_PUBLIC_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** Server-side fetch that forwards the incoming cookie header. A real browser
 *  request always carries an `Origin` header, which the API uses to prefer
 *  the STUDENT cookie over a STAFF one when a browser has both (e.g. a staff
 *  member who is also an enrolled student) — a plain server-to-server fetch
 *  has no Origin at all, so without this the API falls back to STAFF-first
 *  and silently 403s student-only data for that exact case. This call site
 *  only ever proxies requests on behalf of this app's own student users, so
 *  declaring its own public URL here is accurate, not spoofing. */
export async function apiFetchServer<T>(path: string, cookie: string): Promise<T | null> {
  if (!SESSION_COOKIE.test(cookie)) return fetchPublic<T>(path);
  return (await fetchFromServer<T>(path, cookie)).value;
}

/** Any student or staff access cookie. Other cookies (language, analytics)
 *  don't change what the API answers. */
const SESSION_COOKIE = /(?:^|;\s*)rr_(?:admin_)?at=/;

const PUBLIC_FRESH_MS = 60_000;
const PUBLIC_STALE_MS = 10 * 60_000;
const PUBLIC_MAX_ENTRIES = 300;
interface PublicEntry { at: number; value: unknown }
// On globalThis because Next bundles this module separately for each page.
const store = globalThis as typeof globalThis & { __rrPublic?: { done: Map<string, PublicEntry>; pending: Map<string, Promise<unknown>> } };

/** Signed-out requests get the same answer for every visitor (for /auth/me,
 *  "not signed in"), so one answer is reused for a minute rather than asking
 *  the API on each page view. If the API then fails, an answer up to 10
 *  minutes old beats an error page. Never call this with a session cookie. */
async function fetchPublic<T>(path: string): Promise<T | null> {
  const { done, pending } = (store.__rrPublic ??= { done: new Map(), pending: new Map() });
  const hit = done.get(path);
  if (hit && Date.now() - hit.at < PUBLIC_FRESH_MS) return hit.value as T;
  let request = pending.get(path);
  if (!request) {
    request = fetchFromServer<T>(path, '')
      .then(({ value, answered }) => {
        if (answered) {
          done.delete(path);
          done.set(path, { at: Date.now(), value });
          if (done.size > PUBLIC_MAX_ENTRIES) done.delete(done.keys().next().value!);
        }
        return value;
      })
      .finally(() => pending.delete(path));
    pending.set(path, request);
  }
  try {
    return (await request) as T | null;
  } catch (e) {
    if (hit && Date.now() - hit.at < PUBLIC_STALE_MS) return hit.value as T;
    throw e;
  }
}

/** `answered` is false when the API could not be reached at all, as opposed to
 *  replying "no" (401, 403, 404), which also gives a null value. */
async function fetchFromServer<T>(path: string, cookie: string): Promise<{ value: T | null; answered: boolean }> {
  const attempt = async () =>
    fetch(`${API_URL}/api/v1${path}`, { headers: { cookie, origin: OWN_PUBLIC_URL }, cache: 'no-store' });
  let res: Response;
  try {
    res = await attempt();
  } catch {
    // Retry once — a transient network blip (e.g. a cold compute container's
    // first DNS lookup failing) shouldn't bounce an otherwise-valid session
    // to login; see the identical comment in apps/admin/lib/api.ts.
    try {
      res = await attempt();
    } catch {
      return { value: null, answered: false };
    }
  }
  // A 5xx (e.g. the ALB returning 502/503/504 while swapping task targets
  // mid-deploy) must NOT resolve to null the way a genuine 401 does — null
  // reads as "not logged in" to every caller, which bounced every student
  // to the login page for the brief window a production deploy takes, even
  // though their session/cookies were completely intact. Retry once more;
  // a 5xx that persists past that is a real outage, surfaced as a thrown
  // error (caught by error.tsx) rather than a fake "please log in".
  if (res.status >= 500) {
    res = await attempt();
    if (res.status >= 500) throw new Error(`API ${path} returned ${res.status}`);
  }
  // Too many requests is temporary. As null it would read as "not found" (and
  // tell Google the page is gone) or as "not logged in".
  if (res.status === 429) throw new Error(`API ${path} returned 429`);
  if (!res.ok) return { value: null, answered: true };
  const body = await res.json();
  return { value: (body as { data: T }).data, answered: true };
}

export const API_BASE = API_URL;
