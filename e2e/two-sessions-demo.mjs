// One browser signed in as a student and as staff, on a LOCAL stack: when the
// student's 10-minute cookie runs out, the student must stay a student.
import { chromium, request } from '@playwright/test';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };
const who = `Two Sessions ${Date.now() % 10_000}`;

const ctx = await request.newContext();
const post = (path, data, method = 'POST') => ctx.storageState().then((s) => ctx.fetch(`${API}${path}`, { method, data, headers: { origin: WEB, 'x-csrf-token': s.cookies.find((c) => c.name === 'rr_csrf')?.value ?? '' } }));
const phone = `94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
await post('/auth/student/otp/request', { phone });
await post('/auth/student/otp/verify', { phone, code: '555555' });
await post('/auth/me/profile', { displayName: who }, 'PATCH');
await post('/auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: 'RajyaRank@Dev1' });

const browser = await chromium.launch();
try {
  const c = await browser.newContext({ storageState: await ctx.storageState() });
  const names = async () => (await c.cookies()).map((x) => x.name);
  const runOut = (name) => c.clearCookies({ name });
  // The website's own request code: renew once on a 401, then try again.
  const page = await c.newPage();
  await page.goto(`${WEB}/en/login`);
  const meFrom = (p) => p.evaluate(async (api) => {
    const csrf = () => document.cookie.match(/rr_csrf=([^;]+)/)?.[1] ?? '';
    const get = () => fetch(`${api}/auth/me`, { credentials: 'include' });
    let r = await get();
    if (r.status === 401 && (await fetch(`${api}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'x-csrf-token': csrf() } })).ok) r = await get();
    return (await r.json()).data?.kind ?? r.status;
  }, API);

  check('both signed in: website sees the student', (await meFrom(page)) === 'STUDENT');
  await runOut('rr_at');
  check('student cookie ran out: still the student', (await meFrom(page)) === 'STUDENT');
  check('the student’s cookie was renewed', (await names()).includes('rr_at'), await names());

  await runOut('rr_at');
  await page.goto(`${WEB}/en/account`, { waitUntil: 'networkidle' });
  check('page load after it ran out: still the student', page.url().endsWith('/en/account') && (await page.getByText(who).count()) > 0, page.url());

  const admin = await c.newPage();
  await runOut('rr_admin_at');
  await admin.goto(`${ADMIN}/en/admin/feature-switches`, { waitUntil: 'networkidle' });
  check('admin after its cookie ran out: still staff', (await admin.locator('[data-feature]').count()) > 0 && (await meFrom(admin)) === 'STAFF', admin.url());

  // The student session dies for real. The staff one must survive.
  const rt = (await c.cookies()).find((x) => x.name === 'rr_rt');
  await runOut('rr_at');
  await c.addCookies([{ ...rt, value: 'dead' }]);
  await meFrom(page);
  const left = await names();
  check('a dead student session leaves the staff one alone', !left.includes('rr_rt') && left.includes('rr_admin_rt') && (await meFrom(admin)) === 'STAFF', left);
} catch (e) {
  check('no crash', false, e.stack);
} finally {
  await browser.close();
  process.exitCode = failures ? 1 : 0;
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
}
