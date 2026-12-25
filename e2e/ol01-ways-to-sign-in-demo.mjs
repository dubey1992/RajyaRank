// Walks OL-01 (a way in for every student) against a LOCAL stack, by clicking.
// Puts the switches and the institute back at the end. Takes about 2 minutes,
// because the website keeps "which ways in are on" for a minute.
import { chromium, request } from '@playwright/test';
import fs from 'node:fs';
import net from 'node:net';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/ol01-shots';
fs.mkdirSync(SHOTS, { recursive: true });
// Catches the emails a local API sends to port 1025, so the real code is used.
const mails = [];
const smtp = net.createServer((sock) => {
  let buf = '', data = false;
  sock.write('220 local\r\n');
  sock.on('error', () => {});
  sock.on('data', (d) => {
    buf += d.toString('utf8');
    for (;;) {
      const end = data ? '\r\n.\r\n' : '\r\n';
      const i = buf.indexOf(end);
      if (i < 0) return;
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + end.length);
      if (data) { mails.push(chunk.replace(/\r\n\.\./g, '\r\n.')); data = false; sock.write('250 ok\r\n'); }
      else if (/^DATA/i.test(chunk)) { data = true; sock.write('354 go\r\n'); }
      else if (/^QUIT/i.test(chunk)) sock.end('221 bye\r\n');
      else sock.write('250 ok\r\n');
    }
  });
}).listen(1025);
async function mailTo(address) {
  for (let i = 0; i < 40; i++) {
    const raw = mails.findLast((m) => m.includes(address));
    if (raw) {
      const [head, ...rest] = raw.split('\r\n\r\n');
      const body = rest.join('\r\n\r\n');
      const html = /base64/i.test(head)
        ? Buffer.from(body, 'base64').toString('utf8')
        : Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
      return { html, code: html.match(/>(\d{6})</)?.[1] };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return { html: '', code: undefined };
}
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };
async function call(ctx, method, path, data) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.fetch(`${API}${path}`, { method, headers: { 'x-csrf-token': token }, ...(data ? { data } : {}) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status(), code: body.error?.code, data: body.data };
}
const boss = await request.newContext();
await call(boss, 'POST', '/auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: 'RajyaRank@Dev1' });
const KEYS = ['sign_in_options', 'phone_codes', 'suspended_student_access'];
const before = (await call(boss, 'GET', '/admin/feature-flags')).data.filter((f) => KEYS.includes(f.key));
const set = (key, enabled) => call(boss, 'PUT', `/admin/feature-flags/${key}`, { enabled });
const org = 'seed-org-greenvalley';
const orgStatus = (status) => call(boss, 'PATCH', `/admin/organizations/${org}/status`, { status });

const browser = await chromium.launch({ channel: 'chrome' });
const PHONE = { width: 390, height: 844 };
const pageFor = async (viewport = PHONE) => (await browser.newContext({ viewport })).newPage();
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
/** Reloads until the website has seen the switch change. */
async function until(page, url, test) {
  for (let i = 0; i < 45; i++) {
    await page.goto(url, { waitUntil: 'networkidle' });
    if (await test()) return true;
    await page.waitForTimeout(2500);
  }
  return false;
}
try {
  await set('sign_in_options', true);
  await set('phone_codes', false); // "SMS isn't arriving"
  const p = await pageFor();
  const hiPhone = p.getByRole('button', { name: 'फ़ोन कोड', exact: true });
  check('SMS down: the phone tab says so in Hindi', await until(p, `${WEB}/hi/login`, async () => {
    if (!(await hiPhone.count())) return false;
    await hiPhone.click();
    return (await p.getByText('अभी फ़ोन कोड शायद न पहुँचें').count()) === 1;
  }));
  await shot(p, '2-phone-sms-down-hi');
  await p.goto(`${WEB}/hi/login`, { waitUntil: 'networkidle' });
  check('email code comes first', await p.getByLabel('ईमेल', { exact: true }).isVisible());
  await shot(p, '1-email-first-hi');
  check('no sideways scroll on a phone', await noSideScroll(p));
  await p.setViewportSize({ width: 320, height: 640 });
  check('no sideways scroll at 320 px', await noSideScroll(p));
  await p.setViewportSize(PHONE);

  // Two children on one parent's email, with the real codes from the emails.
  const parent = `parent${Date.now()}@example.com`;
  for (const [name, dob] of [['आशा', '2018-05-04'], ['रवि', '2014-01-09']]) {
    await p.goto(`${WEB}/hi/login?way=child`, { waitUntil: 'networkidle' });
    await p.getByLabel('बच्चे का नाम').fill(name);
    await p.getByLabel('बच्चे की जन्मतिथि').fill(dob);
    await p.getByLabel('माता-पिता का ईमेल').fill(parent);
    await p.getByLabel('माता-पिता का मोबाइल नंबर').fill('98765 12345');
    if (name === 'आशा') await shot(p, '3-child-form-hi');
    mails.length = 0;
    await p.getByRole('button', { name: 'कोड भेजें' }).click();
    const mail = await mailTo(parent);
    if (name === 'आशा') {
      check('the parent’s email has a code and never names the child', !!mail.code && !mail.html.includes('आशा'));
      const show = await browser.newPage({ viewport: { width: 640, height: 820 } });
      await show.setContent(mail.html);
      await shot(show, '4-parent-email-hi');
    }
    await p.getByLabel('6 अंकों का कोड').fill(mail.code);
    await p.locator('form').getByRole('button', { name: 'खाता बनाएँ' }).click();
    await p.waitForURL(/self-learning|dashboard/, { timeout: 45_000 });
    await p.context().clearCookies();
  }
  await p.goto(`${WEB}/hi/login`, { waitUntil: 'networkidle' });
  await p.getByLabel('ईमेल', { exact: true }).fill(parent);
  mails.length = 0;
  await p.getByRole('button', { name: 'कोड भेजें' }).click();
  await p.getByLabel('6 अंकों का कोड').fill((await mailTo(parent)).code);
  await p.locator('form').getByRole('button', { name: 'साइन इन करें' }).click();
  await p.getByRole('heading', { name: 'कौन पढ़ रहा है?' }).waitFor();
  await shot(p, '5-who-is-learning-hi');
  await p.getByRole('button', { name: 'रवि' }).click();
  await p.waitForURL(/self-learning|dashboard/, { timeout: 45_000 });
  check('the chosen child is signed in', (await call(p.context().request, 'GET', '/auth/me')).data.displayName === 'रवि');

  // The slow-code panel, in English, on a computer.
  const q = await pageFor({ width: 1280, height: 900 });
  await q.clock.install();
  await q.goto(`${WEB}/en/login`, { waitUntil: 'networkidle' });
  await q.getByLabel('Email', { exact: true }).fill(`slow${Date.now()}@example.com`);
  await q.getByRole('button', { name: 'Send code' }).click();
  await q.getByLabel('6-digit code').waitFor();
  await q.clock.fastForward(61_000);
  await q.getByText('No code yet?').waitFor();
  await shot(q, '6-no-code-yet-en');

  // A suspended institute.
  const pupil = async () => {
    const page = await pageFor({ width: 1280, height: 900 });
    await call(page.context().request, 'POST', '/auth/student/otp/request', { phone: '9876500000' });
    return { page, res: await call(page.context().request, 'POST', '/auth/student/otp/verify', { phone: '9876500000', code: '555555' }) };
  };
  await set('suspended_student_access', false);
  check('institute suspended for the demo', (await orgStatus('SUSPENDED')).status < 300);
  const off = await pupil();
  check('switch off: its student is stopped, as before', (await call(off.page.context().request, 'GET', '/student/dashboard')).code === 'INSTITUTION_SUSPENDED');
  await set('suspended_student_access', true);
  const { page: s } = await pupil();
  const me = (await call(s.context().request, 'GET', '/auth/me')).data;
  check('switch on: the student is in, without the institute', me.orgId === null && me.orgSuspended === true);
  for (const [lang, line] of [['en', 'Your institute’s account is paused'], ['hi', 'आपके संस्थान का खाता अभी रुका हुआ है']]) {
    await s.goto(`${WEB}/${lang}/dashboard`, { waitUntil: 'networkidle' });
    check(`one line says why (${lang})`, (await s.getByText(line).count()) === 1);
    await shot(s, `7-suspended-institute-${lang}`);
  }
  for (const path of ['explore', 'courses', 'my-courses', 'current-affairs', 'my-batch', 'live-classes', 'tests', 'pyq', 'my-papers', 'my-quizzes', 'revision', 'study-plan', 'doubts', 'wishlist', 'account', 'tutor', 'self-learning/start']) {
    const res = await s.goto(`${WEB}/en/${path}`, { waitUntil: 'networkidle' });
    const text = await s.locator('body').innerText();
    if (res.status() === 404) { console.log('  (no page)', path); continue; }
    check(`/${path} opens`, res.status() === 200 && !/something went wrong/i.test(text) && !s.url().includes('/login'), `${res.status()} ${s.url()}`);
  }
  const head = await request.newContext();
  const refused = await call(head, 'POST', '/auth/staff/login', { workEmail: 'head@greenvalley.dev', password: 'RajyaRank@Dev1' });
  check('its Academic Head is still refused', refused.code === 'INSTITUTION_SUSPENDED', JSON.stringify(refused));
} catch (e) {
  failures++;
  console.log('FAIL', e.message);
} finally {
  await orgStatus('ACTIVE');
  for (const f of before) await set(f.key, f.enabled);
  await browser.close();
  smtp.close();
}
console.log(failures ? `${failures} failed` : 'All passed');
process.exit(failures ? 1 : 0);
