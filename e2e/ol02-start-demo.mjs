// Walks OL-02 (the start screen) against a LOCAL stack at phone size, in Hindi
// and English, and saves pictures. Puts the switches back at the end.
import { chromium, request } from '@playwright/test';
import fs from 'node:fs';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/ol02-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok) => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name); };
async function call(ctx, method, path, data) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.fetch(`${API}${path}`, { method, headers: { 'x-csrf-token': token }, ...(data ? { data } : {}) });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()).data;
}
const boss = await request.newContext();
await call(boss, 'POST', '/auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: 'RajyaRank@Dev1' });
const KEYS = ['sign_in_options', 'simple_start', 'tutor_parent_consent'];
const before = (await call(boss, 'GET', '/admin/feature-flags')).filter((f) => KEYS.includes(f.key));
const set = (key, enabled) => call(boss, 'PUT', `/admin/feature-flags/${key}`, { enabled });
const browser = await chromium.launch({ channel: 'chrome' });

try {
  for (const key of KEYS) await set(key, true);
  for (const locale of ['en', 'hi']) {
    const T = (hi, en) => (locale === 'hi' ? hi : en);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shot = async (name) => {
      check(`${locale} ${name}: nothing runs off the side`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.screenshot({ path: `${SHOTS}/${locale}-${name}.png`, fullPage: true });
    };
    const click = (name) => page.getByRole('button', { name }).click();
    const email = `ol02-demo-${Date.now()}@example.com`;
    await call(ctx.request, 'POST', '/auth/student/email-code/request', { email, locale });
    await call(ctx.request, 'POST', '/auth/student/email-code/verify', { email, code: '555555', locale });

    const began = Date.now();
    await page.goto(`${WEB}/${locale}/dashboard`, { waitUntil: 'networkidle' });
    await shot('1-choose');
    await click(T('परीक्षा की तैयारी करना', 'Prepare for an exam'));
    await page.waitForLoadState('networkidle');
    await shot('2-exam');
    await click(T('← वापस', '← Back'));
    await click(T('अपने स्कूल के विषय पढ़ना', 'Study my school subjects'));
    await click(T('नर्सरी', 'Nursery'));
    await page.locator('select').selectOption('STATE');
    await page.locator('select').nth(1).waitFor();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const skip = await page.getByRole('button', { name: T('अभी छोड़ें', 'Skip for now') }).boundingBox();
    check(`${locale}: Skip is clear of the bottom menu`, skip.y + skip.height < 774);
    await shot('3-school');
    await page.locator('input[type=date]').fill('2017-05-04');
    await click(T('आगे बढ़ें', 'Continue'));
    await page.getByRole('heading', { name: T('अब क्या करें?', 'What’s next?') }).waitFor();
    check(`${locale}: from sign-in to the next step in under two minutes`, Date.now() - began < 120_000);
    await shot('4-next');
    await page.goto(`${WEB}/${locale}/tutor`, { waitUntil: 'networkidle' });
    await shot('5-tutor-parent');
    await page.goto(`${WEB}/${locale}/account`, { waitUntil: 'networkidle' });
    await shot('6-profile');
    await page.goto(`${WEB}/${locale}/dashboard`, { waitUntil: 'networkidle' });
    check(`${locale}: the dashboard shows the class`, await page.getByText(T('कक्षा: नर्सरी', 'Class: Nursery')).isVisible());
    await shot('7-dashboard');
    check(`${locale}: no page errors ${errors.join(' | ')}`, errors.length === 0);
    await ctx.close();
  }
} finally {
  for (const f of before) await set(f.key, f.enabled);
  await browser.close();
}
console.log(failures ? `${failures} failed` : 'All passed');
process.exit(failures ? 1 : 0);
