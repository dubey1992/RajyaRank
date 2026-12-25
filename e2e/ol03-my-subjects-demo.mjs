// Walks OL-03 (My subjects) against a LOCAL stack at phone size, in Hindi and
// English, and saves pictures. Claude is a fake server on port 4556. Puts the
// switches back at the end.
import { chromium, request } from '@playwright/test';
import fs from 'node:fs';
import http from 'node:http';

const API = `${process.env.API_URL ?? 'http://localhost:4000'}/api/v1`;
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/ol03-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok) => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name); };
async function call(ctx, method, path, data) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.fetch(`${API}${path}`, { method, headers: { 'x-csrf-token': token }, ...(data ? { data } : {}) });
  if (!res.ok()) throw new Error(`${path}: ${res.status()} ${await res.text()}`);
  return (await res.json()).data;
}
const topics = [
  ['गणित', '1. संख्याएँ', '100 तक गिनती'], ['गणित', '1. संख्याएँ', 'जोड़'], ['गणित', '1. संख्याएँ', 'घटाव'],
  ['English', 'Unit 1', 'The alphabet'], ['English', 'Unit 1', 'Small words'], ['पर्यावरण', '', 'मेरा परिवार'],
].map(([subject, chapter, topic]) => ({ subject, chapter, topic }));
const claude = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 9 }, content: [{ type: 'text', text: JSON.stringify({ topics }) }] }));
  });
}).listen(4556, '127.0.0.1');
const boss = await request.newContext();
await call(boss, 'POST', '/auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: 'RajyaRank@Dev1' });
const KEYS = ['my_subjects', 'voice_typing', 'simple_start', 'sign_in_options'];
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
    const go = (path) => page.goto(`${WEB}/${locale}/${path}`, { waitUntil: 'networkidle' });
    const click = (name) => page.getByRole('button', { name }).click();
    const email = `ol03-demo-${Date.now()}@example.com`;
    await call(ctx.request, 'POST', '/auth/student/email-code/request', { email, locale });
    await call(ctx.request, 'POST', '/auth/student/email-code/verify', { email, code: '555555', locale });
    await call(ctx.request, 'POST', '/student/start', { path: 'school', classLevel: '1', board: 'CBSE', dateOfBirth: '1990-05-04' });

    await go('start');
    await shot('1-whats-next');
    await go('my-subjects');
    await shot('2-empty');
    await click(T(/^लिखें/, /^Type/));
    await shot('3-type');
    await click(T(/^बोलें/, /^Say/));
    await shot('4-say');
    await click(T(/^फ़ोटो/, /^Photo/));
    await shot('5-photo');
    const photo = await page.screenshot();
    await page.locator('input[type=file]').setInputFiles({ name: 's.png', mimeType: 'image/png', buffer: photo });
    await page.getByRole('heading', { name: T('सही टॉपिक चुनें', 'Check the topics') }).waitFor();
    await shot('6-check');
    await click(T('6 टॉपिक सेव करें', 'Save 6 topics'));
    await page.getByText(T('6 टॉपिक जुड़ गए।', '6 topics added.')).waitFor();
    await shot('7-list');
    await go('study-plan');
    await shot('8-study-plan');
    await go('self-learning/path');
    await shot('9-path');
    await go('self-learning/session');
    await page.waitForTimeout(1500);
    await shot('10-session');
    await go('tutor');
    await shot('11-tutor');
    check(`${locale}: no page errors ${errors.join(' | ')}`, errors.length === 0);
    if (locale === 'en') {
      await page.setViewportSize({ width: 1280, height: 800 });
      await go('my-subjects');
      await shot('12-desktop');
    }
    await ctx.close();
  }
} finally {
  for (const f of before) await set(f.key, f.enabled);
  await browser.close();
  await boss.dispose();
  claude.close();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
