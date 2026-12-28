#!/usr/bin/env node
// OL-10 part 2: Lighthouse on a slow-4G profile for the tutor chat and My
// subjects, logged in as a real student — both are behind a login, so a
// plain unauthenticated Lighthouse run would just score the login redirect.
// Checks Core Web Vitals (LCP, CLS, TBT as the lab proxy for INP); the 200 KB
// JS budget itself is `scripts/bundle-budget-check.mjs` (wired into CI) —
// this script's own "JS transferred" line is informational only, since a
// real browser session also counts Next's own same-origin prefetch of other
// routes the page links to, which isn't this screen's own weight.
//
// Run against a disposable database copy, never the shared dev one (see
// docs/[[rajyarank-integration-tests-db-copy]] in project memory), against a
// production build (`pnpm --filter @rajyarank/web build && next start`, not
// `next dev` — dev mode's own overhead would badly skew these numbers), with
// the API also running:
//   DATABASE_URL=postgresql://rajyarank:rajyarank@localhost:5432/<your test db>?schema=public \
//     node e2e/scripts/lighthouse-check.mjs
//
// Nothing here is wired into CI — running a real headless browser against an
// authenticated page is more than a lint-style check warrants. Local/manual,
// same spirit as the repo's other one-off scripts/*.mjs.
//
// Lives under e2e/, not the root scripts/ dir: lighthouse + puppeteer-core
// pull in ~30MB of their own dependency tree, and the root's own
// node_modules gets copied wholesale into the apps/api and apps/worker
// production Docker images (infra/docker/Dockerfile.api, Dockerfile.worker).
// Declared as devDependencies of @rajyarank/e2e instead (never Docker-built)
// keeps them out of node_modules entirely for a root-level install.
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import * as LH_CONSTANTS from 'lighthouse/core/config/constants.js';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';
const PAGES = ['/en/tutor', '/en/my-subjects'];
// "Good" lab thresholds: LCP and CLS are web.dev's own Core Web Vitals
// thresholds; TBT 200ms is the commonly used lab proxy for a "good" INP.
const GOOD = { lcpMs: 2500, cls: 0.1, tbtMs: 200 };

const require = createRequire(import.meta.url);
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new PrismaClient();

function cookieJar(setCookie) {
  return setCookie.map((c) => c.split(';')[0]).join('; ');
}

async function call(method, path_, { body, cookie = '', csrf = '' } = {}) {
  const res = await fetch(`${API}/api/v1${path_}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path_}: ${res.status} ${await res.text()}`);
  return { body: await res.json(), setCookie: res.headers.getSetCookie?.() ?? [] };
}

function csrfOf(cookie) {
  return /(?:^|; )rr_csrf=([^;]+)/.exec(cookie)?.[1] ?? '';
}

/** Email-code sign-in is itself behind a switch — turn it on for this run,
 *  then put it back exactly as found, same as the e2e specs do. */
async function withSignInOptionsOn(fn) {
  const login = await call('POST', '/auth/staff/login', { body: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  const cookie = cookieJar(login.setCookie);
  const csrf = csrfOf(cookie);
  const flags = (await call('GET', '/admin/feature-flags', { cookie })).body.data;
  const before = flags.find((f) => f.key === 'sign_in_options')?.enabled ?? false;
  const setSwitch = (enabled) => call('PUT', '/admin/feature-flags/sign_in_options', { body: { enabled }, cookie, csrf });
  await setSwitch(true);
  try {
    return await fn();
  } finally {
    await setSwitch(before);
  }
}

/** A throwaway student, the same way e2e specs sign one up (email code,
 *  555555, accepted only on a local/dev build). */
async function seedStudent() {
  const email = `lh-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const { setCookie } = await call('POST', '/auth/student/email-code/verify', { body: { email, code: '555555', locale: 'en' } });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  return { email, cookie: cookieJar(setCookie) };
}

function metric(lhr, id) {
  return lhr.audits[id]?.numericValue ?? null;
}

async function run() {
  const student = await withSignInOptionsOn(seedStudent);
  const chrome = await chromeLauncher.launch({ chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'] });
  try {
    const browser = await puppeteer.connect({ browserURL: `http://localhost:${chrome.port}` });
    const page = await browser.newPage();
    await page.goto(WEB); // so the cookies below attach to the right origin
    for (const raw of student.cookie.split('; ')) {
      const i = raw.indexOf('=');
      await page.setCookie({ name: raw.slice(0, i), value: raw.slice(i + 1), url: WEB });
    }
    await page.close();
    browser.disconnect();

    const { mobileSlow4G } = LH_CONSTANTS.throttling;
    const config = {
      extends: 'lighthouse:default',
      settings: {
        formFactor: 'mobile',
        screenEmulation: LH_CONSTANTS.screenEmulationMetrics.mobile,
        throttlingMethod: 'simulate',
        throttling: mobileSlow4G,
        onlyCategories: ['performance'],
      },
    };

    let anyFailed = false;
    for (const p of PAGES) {
      const result = await lighthouse(`${WEB}${p}`, { port: chrome.port, output: 'json', logLevel: 'error' }, config);
      const lhr = result.lhr;
      const jsBytes = (lhr.audits['network-requests']?.details?.items ?? [])
        .filter((r) => (r.resourceType === 'Script') || /\.js(\?|$)/.test(r.url))
        .reduce((sum, r) => sum + (r.transferSize ?? 0), 0);
      const lcpMs = metric(lhr, 'largest-contentful-paint');
      const cls = metric(lhr, 'cumulative-layout-shift');
      const tbtMs = metric(lhr, 'total-blocking-time');
      const pass = lcpMs <= GOOD.lcpMs && cls <= GOOD.cls && tbtMs <= GOOD.tbtMs;
      anyFailed ||= !pass;
      console.log(`\n${p}${pass ? '  Core Web Vitals: PASS' : '  Core Web Vitals: FAIL'}`);
      console.log(`  Performance score: ${Math.round((lhr.categories.performance.score ?? 0) * 100)}/100`);
      console.log(`  LCP: ${(lcpMs / 1000).toFixed(2)}s (good ≤2.5s)  CLS: ${cls?.toFixed(3)} (good ≤0.1)  TBT: ${Math.round(tbtMs)}ms (good ≤200ms)`);
      console.log(`  JS transferred (informational, includes Next's own link-prefetch of other routes): ${(jsBytes / 1024).toFixed(1)} KB`);
      if (process.env.VERBOSE) {
        const scripts = (lhr.audits['network-requests']?.details?.items ?? [])
          .filter((r) => (r.resourceType === 'Script') || /\.js(\?|$)/.test(r.url))
          .sort((a, b) => (b.transferSize ?? 0) - (a.transferSize ?? 0));
        for (const r of scripts) console.log(`    ${((r.transferSize ?? 0) / 1024).toFixed(1).padStart(7)} KB  ${r.url}`);
      }
    }
    if (anyFailed) process.exitCode = 1;
  } finally {
    await chrome.kill();
    await prisma.user.deleteMany({ where: { email: student.email } }).catch(() => undefined);
    await prisma.$disconnect();
  }
}

await run();
