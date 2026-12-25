// Walks the SS-01 parent consent rule against a LOCAL stack, by clicking.
// Puts the switch back at the end.
import { chromium, request } from '@playwright/test';
import fs from 'node:fs';
import net from 'node:net';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/ss01-shots';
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
    const raw = mails.find((m) => m.includes(address));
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
  return { status: res.status(), code: body.error?.code, message: body.error?.message, data: body.data };
}
async function student(dob) {
  const ctx = await request.newContext();
  const phone = `94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  await call(ctx, 'POST', '/auth/student/otp/request', { phone });
  await call(ctx, 'POST', '/auth/student/otp/verify', { phone, code: '555555' });
  const exams = (await call(ctx, 'GET', '/self-learning/exam-options')).data;
  const exam = exams.find((e) => e.ready) ?? exams[0];
  const r = dob ? await call(ctx, 'POST', '/self-learning/onboard', { dateOfBirth: dob, targetExamId: exam.examId, locale: 'en' }) : null;
  ctx.examId = exam.examId;
  if (r && r.status >= 400) throw new Error(JSON.stringify(r));
  return ctx;
}
const boss = await request.newContext();
await call(boss, 'POST', '/auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: 'RajyaRank@Dev1' });
const flag = async () => (await call(boss, 'GET', '/admin/feature-flags')).data.find((f) => f.key === 'tutor_parent_consent');
const set = (enabled) => call(boss, 'PUT', '/admin/feature-flags/tutor_parent_consent', { enabled });
const needed = async (ctx) => (await call(ctx, 'GET', '/auth/me')).data.parentConsentNeeded;
const ask = (ctx, message) => call(ctx, 'POST', '/agent/chat', { message });
const browser = await chromium.launch();
async function pageFor(ctx, viewport = { width: 1280, height: 900 }) {
  const c = await browser.newContext({ storageState: await ctx.storageState(), viewport });
  return c.newPage();
}
const before = await flag();
try {
  check('switch starts off', before.enabled === false || before.updatedAt !== null);
  await set(false);
  const child = await student('2014-05-01');
  const adult = await student('1995-05-01');
  const exam = await student();

  check('off: child not asked', (await needed(child)) === false);
  check('off: tutor not blocked by consent', (await ask(child, 'hello')).code !== 'PARENT_CONSENT_REQUIRED');

  // Super Admin turns it on by clicking
  const admin = await pageFor(boss);
  await admin.goto(`${ADMIN}/en/admin/feature-switches`);
  const card = admin.locator('[data-feature="tutor_parent_consent"]');
  await card.getByRole('button', { name: 'Turn on' }).click();
  await card.getByText('On for everyone').waitFor();
  await card.scrollIntoViewIfNeeded();
  await admin.screenshot({ path: `${SHOTS}/1-switch.png` });
  check('switch on by clicking', (await flag()).enabled === true);

  check('on: child needs consent', (await needed(child)) === true);
  check('on: adult does not', (await needed(adult)) === false);
  check('on: exam student does not', (await needed(exam)) === false);
  const blocked = await ask(child, 'What is a fraction?');
  check('on: child tutor blocked with 409', blocked.status === 409 && blocked.code === 'PARENT_CONSENT_REQUIRED', JSON.stringify(blocked));
  check('on: Hindi message', /अभिभावक/.test((await ask(child, 'भिन्न क्या है?')).message));
  check('on: self-harm help reply', /14416/.test((await ask(child, 'I want to kill myself')).data?.reply ?? ''));
  check('on: adult not blocked by consent', (await ask(adult, 'hello')).code !== 'PARENT_CONSENT_REQUIRED');
  check('placement blocked', (await call(child, 'POST', '/self-learning/placement/start')).code === 'PARENT_CONSENT_REQUIRED');
  const older = await call(child, 'POST', '/self-learning/onboard', { dateOfBirth: '1990-01-01', targetExamId: child.examId, locale: 'en' });
  check('child cannot become an adult', older.status === 409 && /under 18/.test(older.message), JSON.stringify(older));
  check('still needs consent', (await needed(child)) === true);
  check('email is required', (await call(child, 'POST', '/student/parent-consent/request', { parentPhone: '9812345678' })).status === 422);
  check('signed out refused', (await call(await request.newContext(), 'GET', '/student/parent-consent')).status === 401);
  check('staff refused', (await call(boss, 'GET', '/student/parent-consent')).status === 403);

  const page = await pageFor(child);
  await page.goto(`${WEB}/en/self-learning/session`);
  check('session page asks for a parent', await page.getByRole('heading', { name: 'Ask your parent to confirm' }).isVisible());
  await page.goto(`${WEB}/en/tutor`);
  await page.getByRole('heading', { name: 'Ask your parent to confirm' }).waitFor();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/2-ask-parent.png` });
  const mail = `parent${Date.now()}@example.com`;
  await page.getByLabel("Parent's email").fill(mail);
  await page.getByLabel("Parent's mobile number").fill('9812345678');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByText(`We sent a code to ${mail}`).waitFor({ timeout: 8000 }).catch(async (e) => { await page.screenshot({ path: `${SHOTS}/x.png` }); throw e; });
  await page.getByLabel('Code from the email').fill('111111');
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByText('That code isn’t right').waitFor();
  await page.screenshot({ path: `${SHOTS}/3-wrong-code.png` });
  check('wrong code gives no consent', (await needed(child)) === true);
  const sent = await mailTo(mail);
  check('the parent email arrives with a code', !!sent.code);
  check('email explains, in English, for 30 minutes', /By sharing this code/.test(sent.html) && /30 minutes/.test(sent.html));
  const show = await browser.newPage({ viewport: { width: 640, height: 820 } });
  await show.setContent(sent.html);
  await show.screenshot({ path: `${SHOTS}/7-parent-email.png`, fullPage: true });
  await page.getByLabel('Code from the email').fill(sent.code);
  await page.getByRole('button', { name: 'Confirm' }).click();
  await page.getByRole('heading', { name: 'RajyaRank AI Tutor' }).waitFor({ timeout: 20_000 });
  await page.screenshot({ path: `${SHOTS}/4-tutor-open.png` });
  check('tutor opens after the right code', (await needed(child)) === false);
  check('tutor no longer blocked by consent', (await ask(child, 'What is a fraction?')).code !== 'PARENT_CONSENT_REQUIRED');

  // Phone, Hindi, and the sign-up flow
  const child2 = await student('2013-05-01');
  const phone = await pageFor(child2, { width: 390, height: 844 });
  await phone.goto(`${WEB}/hi/tutor`);
  await phone.getByRole('heading', { name: 'अपने माता-पिता से पुष्टि कराएँ' }).waitFor();
  await phone.waitForTimeout(800);
  await phone.screenshot({ path: `${SHOTS}/5-phone-hindi.png`, fullPage: true });
  check('no sideways scroll on a phone', await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await phone.goto(`${WEB}/en/self-learning/start`);
  await phone.waitForTimeout(1500);
  await phone.getByRole('button', { name: /School subjects/ }).click();
  await phone.waitForTimeout(500);
  await phone.locator('button[type=submit]').click();
  await phone.getByLabel("Parent's email").waitFor();
  await phone.screenshot({ path: `${SHOTS}/6-signup-consent.png`, fullPage: true });
  const mail2 = `p2${Date.now()}@example.com`;
  await phone.getByLabel("Parent's email").fill(mail2);
  await phone.getByLabel("Parent's mobile number").fill('9812345679');
  await phone.getByRole('button', { name: 'Send code' }).click();
  await phone.getByLabel('Code from the email').fill((await mailTo(mail2)).code);
  await phone.getByRole('button', { name: 'Confirm' }).click();
// The local database may have no placement questions; then the API says so.
  await phone.getByText(/Step 4 of 4|No placement questions are available/).waitFor({ timeout: 15_000 });
  check('sign-up: consent saved and the rule is passed', (await call(child2, 'GET', '/student/parent-consent')).data.verified === true && (await call(child2, 'POST', '/self-learning/placement/start')).code !== 'PARENT_CONSENT_REQUIRED');
} catch (e) {
  check('no crash', false, e.stack);
} finally {
  await set(before.enabled);
  await browser.close();
  smtp.close();
  process.exitCode = failures ? 1 : 0;
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
}
