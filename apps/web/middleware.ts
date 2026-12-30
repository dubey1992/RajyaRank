import { NextRequest, NextResponse } from 'next/server';

const LOCALES = ['hi', 'en'];
const DEFAULT = 'en';

const IS_DEV = process.env.NODE_ENV !== 'production';
// Distinct from IS_DEV: `next build && next start` (CI's e2e job, and this
// file's own request-time env read, not build-time inlined) always forces
// NODE_ENV=production even when APP_ENV=local — so IS_DEV alone never fires
// there. APP_ENV=local is this codebase's own "never real" convention (same
// one '555555' sign-in and the SMS/Redis/MFA stand-ins already key off, see
// apps/api/src/auth/otp.service.ts) and staging/production never set it, so
// this never widens what a real deployment allows.
const ALLOW_LOCAL_S3 = process.env.APP_ENV === 'local';

/** Per-request nonce CSP: in production, scripts run only via the nonce
 *  (+ strict-dynamic) — no 'unsafe-inline'. In development we must allow
 *  'unsafe-eval'/'unsafe-inline' because Next's HMR + React Refresh rely on
 *  eval; a strict policy there blocks hydration and kills all interactivity. */
function buildCsp(nonce: string): string {
  const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
  const scriptSrc = IS_DEV
    ? "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://checkout.razorpay.com https://www.googletagmanager.com https://connect.facebook.net"
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://checkout.razorpay.com https://www.googletagmanager.com https://connect.facebook.net`;
  return [
    "default-src 'self'",
    // https: (not just 'self'/data:/blob:) because blog cover images are a
    // free-text URL an editor can point at any host (BlogManager.tsx) — same
    // reasoning as media-src below. Also covers GA4's rare image-pixel
    // fallback beacon when sendBeacon/fetch aren't available.
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    scriptSrc,
    // Student PYQ-paper upload (MyPapersList.tsx) PUTs the file straight to
    // S3 via a presigned URL, client-side — connect-src needs the storage
    // origin for that fetch() to succeed, same origin frame-src below already
    // trusts for *reading* presigned PDFs back. Caught live: without this,
    // the browser silently blocks the PUT with "Failed to fetch" and no
    // hint it was CSP, not a network/S3 problem. Gated on ALLOW_LOCAL_S3, not
    // IS_DEV — a CI/e2e run against a built app needs this too.
    `connect-src 'self' ${api} https://*.s3.ap-south-1.amazonaws.com${ALLOW_LOCAL_S3 ? ' http://localhost:9000' : ''} https://api.razorpay.com https://*.google-analytics.com https://*.analytics.google.com https://www.facebook.com https://connect.facebook.net`,
    // Lesson playback renders VIDEO-embed and PDF-notes assets in an <iframe>
    // (LessonPlayer.tsx) — those need their own frame-src entries or the
    // browser silently blocks the frame with no visible error beyond the
    // console, which read exactly like a broken embed URL even once the URL
    // itself was fixed. YouTube embeds are the only supported external embed
    // provider (createEmbedAsset normalizes to youtube.com/embed); PDF notes
    // load from a short-lived presigned S3 URL, always on this AWS account's
    // region — safe to allow broadly since every URL is individually signed
    // and expiring, not a standing grant to arbitrary bucket content.
    `frame-src https://api.razorpay.com https://checkout.razorpay.com https://www.youtube.com https://www.youtube-nocookie.com https://*.s3.ap-south-1.amazonaws.com${ALLOW_LOCAL_S3 ? ' http://localhost:9000' : ''}`,
    "media-src 'self' blob: https:",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
const ACCESS_COOKIE = 'rr_at';
const REFRESH_COOKIE = 'rr_rt';

// Institute referral attribution (?ref=<their accessCode> on any page).
// First-touch: only set if this browser has no referral cookie yet, so the
// first institute link a visitor clicks keeps credit even if they later
// land on a different institute's link. 30-day attribution window, matching
// typical exam-prep consideration windows (not a hard requirement, just a
// reasonable default — easy to tune later).
const REF_COOKIE = 'rr_ref';
const REF_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

// Site-wide maintenance mode — set MAINTENANCE_MODE=true (a plain env var,
// redeploy to flip; there is no DB-backed/admin-toggle version of this) to
// redirect all traffic to /[locale]/maintenance. Checked before the
// token-refresh fetch below so a maintenance window (where the API is
// plausibly down too) never depends on the API responding.
const MAINTENANCE_MODE = process.env.MAINTENANCE_MODE === 'true';

const SYLLABUS_PAGE = /^\/(hi|en)\/exams\/[^/]+\/syllabus\/?$/;
let syllabusPaused = { at: 0, value: false };

/** Asks the API at most every 15 seconds. If it can't answer, the last known
 *  answer stands, so an API problem never pauses the pages by itself. */
async function isSyllabusPaused(): Promise<boolean> {
  if (Date.now() - syllabusPaused.at < 15_000) return syllabusPaused.value;
  let value = syllabusPaused.value;
  try {
    const r = await fetch(`${API}/api/v1/features`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (r.ok) value = ((await r.json()) as { data: { paused: string[] } }).data.paused.includes('public_syllabus');
  } catch {
    // keep the last known answer
  }
  syllabusPaused = { at: Date.now(), value };
  return value;
}

/** Silent server-side refresh when the access cookie expired but the refresh
 *  cookie remains — keeps SSR pages authenticated instead of redirecting. */
async function maybeRefresh(req: NextRequest): Promise<{ setCookies: string[]; cookieHeader: string | null }> {
  const hasAccess = !!req.cookies.get(ACCESS_COOKIE)?.value;
  const hasRefresh = !!req.cookies.get(REFRESH_COOKIE)?.value;
  if (hasAccess || !hasRefresh) return { setCookies: [], cookieHeader: null };
  try {
    // See apps/admin/middleware.ts's identical comment: the API's CsrfGuard
    // 403s any POST that doesn't echo the rr_csrf cookie as x-csrf-token,
    // so without this header the silent refresh always failed and an idle
    // session (~10 min) logged the student out on the next SSR navigation.
    const csrf = req.cookies.get('rr_csrf')?.value;
    const r = await fetch(`${API}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: {
        cookie: req.headers.get('cookie') ?? '',
        // Tells the API to renew the student's session, not a staff one that
        // the same browser may hold (see apps/api/src/auth/access-token.ts).
        origin: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000',
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
      },
    });
    if (!r.ok) return { setCookies: [], cookieHeader: null };
    const setCookies = r.headers.getSetCookie?.() ?? [];
    const fresh = new Map(setCookies.map((c) => c.split(';')[0]!.split('=') as [string, string]));
    const existing = (req.headers.get('cookie') ?? '')
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean)
      .filter((p) => !fresh.has(p.split('=')[0]!));
    const merged = [...existing, ...[...fresh].map(([k, v]) => `${k}=${v}`)].join('; ');
    return { setCookies, cookieHeader: merged };
  } catch {
    return { setCookies: [], cookieHeader: null };
  }
}

/**
 * Locale routing (explicit NEXT_LOCALE cookie / default en) + per-request nonce
 * CSP + silent token refresh.
 */
export async function middleware(req: NextRequest) {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const csp = buildCsp(nonce);
  const { pathname } = req.nextUrl;

  // Collapse www -> bare apex and add the missing locale prefix in the SAME
  // redirect, not two sequential ones. Both rajyarank.com and
  // www.rajyarank.com serve the full site live today with no redirect
  // between them (see apps/api/src/main.ts's withWwwVariants — added for
  // CORS, since Amplify serves both hosts independently) — Google crawls
  // both as fully duplicate sites and has to fall back to the canonical tag
  // alone to reconcile them, which it doesn't always honour (this showed up
  // in Search Console as "Duplicate, Google chose different canonical than
  // user"). A single 308 (permanent, method-preserving) redirect per request
  // — never stacking this host-normalization redirect with the locale one —
  // also avoids turning every crawled URL into a 2-hop chain, which is its
  // own "Redirect error" risk.
  const url = req.nextUrl.clone();
  let needsRedirect = false;
  // req.nextUrl.hostname is NOT reliable here: Amplify's WEB_COMPUTE layer
  // sits behind an internal proxy that normalizes the Host header before
  // Next.js ever sees it, so url.hostname never actually reflects
  // www.rajyarank.com even when that's the domain the browser requested
  // (confirmed live: deploy succeeded, yet www never redirected). x-
  // forwarded-host isn't set either in this setup, so this falls back to
  // the raw `host` header — which carries the compute container's own
  // internal port (e.g. "www.rajyarank.com:3000"), hence the `.split(':')`
  // strip (confirmed live: without it the redirect's Location header leaked
  // ":3000" into the public URL).
  const rawHost = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? url.hostname;
  const requestedHost = rawHost.split(':')[0] ?? rawHost;
  if (requestedHost.startsWith('www.')) {
    url.hostname = requestedHost.slice(4);
    url.port = ''; // req.nextUrl's own port is the internal container port (e.g. 3000), never public-facing
    needsRedirect = true;
  }

  const hasLocale = LOCALES.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`));
  if (!hasLocale) {
    const cookieLocale = req.cookies.get('NEXT_LOCALE')?.value;
    const locale = cookieLocale && LOCALES.includes(cookieLocale) ? cookieLocale : DEFAULT;
    url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;
    needsRedirect = true;
  }

  if (needsRedirect) return NextResponse.redirect(url, 308);

  if (MAINTENANCE_MODE) {
    const locale = LOCALES.find((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`))!;
    const onMaintenancePage = pathname === `/${locale}/maintenance`;
    if (!onMaintenancePage) {
      const url = req.nextUrl.clone();
      url.pathname = `/${locale}/maintenance`;
      return NextResponse.redirect(url);
    }
  }

  const { setCookies, cookieHeader } = await maybeRefresh(req);

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);
  // not-found.tsx receives no route params in the App Router, so it has no
  // way to know which locale the visitor was actually browsing in — read
  // via headers() in not-found.tsx instead of falling back to the default.
  requestHeaders.set('x-pathname', pathname);
  if (cookieHeader) requestHeaders.set('cookie', cookieHeader);
  let res: NextResponse;
  if (SYLLABUS_PAGE.test(pathname) && (await isSyllabusPaused())) {
    // 503 tells Google the page is away for a while, so it isn't dropped.
    const paused = req.nextUrl.clone();
    paused.pathname = `/${pathname.split('/')[1]}/feature-paused`;
    res = NextResponse.rewrite(paused, { status: 503, headers: { 'retry-after': '3600' }, request: { headers: requestHeaders } });
  } else {
    res = NextResponse.next({ request: { headers: requestHeaders } });
  }
  res.headers.set('content-security-policy', csp);
  for (const c of setCookies) res.headers.append('set-cookie', c);

  const ref = req.nextUrl.searchParams.get('ref');
  if (ref && ref.length <= 40 && !req.cookies.get(REF_COOKIE)) {
    res.cookies.set(REF_COOKIE, ref, { maxAge: REF_COOKIE_MAX_AGE_SECONDS, path: '/', sameSite: 'lax' });
  }

  return res;
}

// The base pattern excludes any dotted path (static assets, _next build
// output) from this middleware entirely — correct for those, but it also
// silently excluded /[locale]/feed.xml, a real content route. That route
// never got the www->apex host-collapse redirect above as a result: both
// hosts served byte-identical RSS XML with zero de-duplication signal (RSS
// has no canonical-tag mechanism at all), which is exactly the shape of a
// Search Console "Duplicate, Google chose different canonical" finding.
// Explicitly re-included here so it gets the same host redirect as every
// HTML page; sitemap.xml/robots.txt are deliberately left excluded — those
// are crawl-control files Google fetches independently per-host by
// protocol, not content that should be redirect-consolidated.
// opengraph-image is the picture shown for a shared link. It has no language and
// no dot, so without this it was sent to /en/opengraph-image, a 404.
export const config = { matcher: ['/((?!_next|opengraph-image$|.*\\..*).*)', '/(en|hi)/feed.xml'] };
