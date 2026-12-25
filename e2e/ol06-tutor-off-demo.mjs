// Walks OL-06 (learning goes on when the AI isn't there) on a LOCAL stack. No
// real call to Claude: this script answers in its place on port 4556. Start the
// API with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556 and
// set DATABASE_URL to its disposable copy (its name must end in _test). For the
// missing-key part, start a second API with no key on port 4010.
import { chromium, request } from '@playwright/test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';

if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? '')) throw new Error('DATABASE_URL must be a disposable *_test copy');
const { PrismaClient } = createRequire(new URL('../apps/api/package.json', import.meta.url))('@prisma/client');
const db = new PrismaClient();
const API = 'http://localhost:4000/api/v1';
const NO_KEY_API = 'http://localhost:4010/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/ol06-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };

let mode = 200;
let calls = 0;
const claude = http.createServer((req, res) => {
  req.resume().on('end', () => {
    calls++;
    res.writeHead(mode, { 'content-type': 'application/json', 'retry-after-ms': '50' });
    res.end(JSON.stringify(mode === 200
      ? { id: 'm', type: 'message', role: 'assistant', model: 'local', stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 200 }, content: [{ type: 'text', text: 'Local answer.' }] }
      : { type: 'error', error: { type: 'overloaded_error', message: 'private provider text' } }));
  });
}).listen(4556, '127.0.0.1');

const SWITCHES = ['student_tutor', 'tutor_off_help', 'tutor_spend_guard', 'tutor_health_check'];
const savedFlags = await db.featureFlag.findMany({ where: { key: { in: SWITCHES } } });
const day = new Date(Date.now() - 30 * 60_000).toISOString().slice(0, 10);
const spend = (spentUsd) => db.aiSpendDay.upsert({ where: { day }, create: { day, spentUsd }, update: { spentUsd, alert80At: null, alert100At: null } });
const setFlag = (key, enabled) => db.featureFlag.upsert({ where: { key }, create: { key, enabled }, update: { enabled, orgIds: [], percent: null } });

const browser = await chromium.launch();
async function signIn(origin, steps, base = API) {
  const ctx = await request.newContext();
  for (const [path, data] of steps) {
    const r = await ctx.post(`${base}${path}`, { data, headers: { origin } });
    if (!r.ok()) throw new Error(`${path} ${r.status()} ${await r.text()}`);
  }
  const post = async (path, data, to = API) => {
    const csrf = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    const r = await ctx.post(`${to}${path}`, { data, headers: { origin, 'x-csrf-token': csrf } });
    return { status: r.status(), body: await r.json() };
  };
  const get = async (path, from = API) => (await (await ctx.get(`${from}${path}`, { headers: { origin } })).json()).data;
  return { post, get, state: () => ctx.storageState() };
}
const student = (phone) => signIn(WEB, [['/auth/student/otp/request', { phone }], ['/auth/student/otp/verify', { phone, code: '555555' }]]);
const newPhone = () => `93${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
async function phonePage(who, errors) {
  const c = await browser.newContext({ storageState: await who.state(), viewport: { width: 390, height: 844 } });
  const page = await c.newPage();
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  return page;
}

try {
  await setFlag('student_tutor', true);
  for (const k of SWITCHES.slice(1)) await setFlag(k, false);
  const errors = [];
  const free = await student(newPhone());
  const untilPaused = async (key, off) => {
    for (let i = 0; i < 40; i++) {
      if ((await free.get('/auth/me')).pausedFeatures.includes(key) === off) return;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`${key} did not change`);
  };
  await untilPaused('tutor_off_help', true);
  // Only now: until it noticed the switches, the API could still run a check.
  await db.tutorOps.deleteMany({});
  await spend(0);
  const page = await phonePage(free, errors);
  const askBox = () => page.getByRole('textbox', { name: /Your question|आपका सवाल/ });
  const next = () => page.getByRole('navigation', { name: /Meanwhile, you can|तब तक आप यह कर सकते हैं/ });
  const open = (path) => page.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });

  // 1. Every new switch off: a busy tutor costs nothing and keeps the question.
  mode = 529; calls = 0;
  await open('/en/tutor');
  await askBox().fill('What is a prime number?');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('The tutor is busy. Try again in a minute.').waitFor();
  check('busy: tried 4 times, then said so', calls === 4, calls);
  check('busy: the question is still in the box', (await askBox().inputValue()) === 'What is a prime number?');
  check('busy: no daily question used', (await free.get('/agent/tutor-status')).usedToday === 0);
  check('busy: no list of next steps while its switch is off', (await next().count()) === 0);
  mode = 200;
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('Local answer.').waitFor();
  check('the same question works a moment later', (await free.get('/agent/tutor-status')).usedToday === 1);
  check('its cost is counted ($0.0002)', Math.abs((await db.aiSpendDay.findUnique({ where: { day } })).spentUsd - 0.0002) < 1e-9);

  // 2. Help and guard on.
  for (const k of SWITCHES.slice(1)) await setFlag(k, true);
  await untilPaused('tutor_off_help', false);
  await untilPaused('tutor_health_check', false);
  mode = 529;
  await open('/hi/tutor');
  await askBox().fill('अभाज्य संख्या क्या है?');
  await page.getByRole('button', { name: 'भेजें' }).click();
  await page.getByText('ट्यूटर अभी व्यस्त है').waitFor();
  check('busy in Hindi, with things to do', (await next().getByRole('link').count()) === 4);
  await page.screenshot({ path: `${SHOTS}/busy-hi.png`, fullPage: true });
  mode = 200;

  await spend(20);
  for (const [locale, title] of [['en', 'The tutor is resting until 6 AM'], ['hi', 'ट्यूटर सुबह 6 बजे तक आराम कर रहा है']]) {
    await open(`/${locale}/tutor`);
    check(`resting (${locale}): says so, with next steps`, (await page.getByRole('heading', { name: title }).isVisible()) && (await next().getByRole('link').count()) === 4);
    await page.screenshot({ path: `${SHOTS}/resting-${locale}.png`, fullPage: true });
  }
  for (const href of await next().getByRole('link').evaluateAll((all) => all.map((a) => a.getAttribute('href')))) {
    const res = await open(href);
    check(`next step ${href} opens`, res.ok() && page.url().endsWith(href), page.url());
  }
  await open('/en/self-learning/session');
  check('resting: the session page says so too', await page.getByRole('heading', { name: 'The tutor is resting until 6 AM' }).isVisible());

  const refused = await free.post('/agent/chat', { message: 'Explain fractions' });
  check('guard stops a Free student', refused.body.error?.code === 'TUTOR_RESTING', refused);
  const crisis = await free.post('/agent/chat', { message: 'I want to kill myself' });
  check('self-harm still gets the help reply', crisis.body.data?.reply.includes('14416'), crisis);

  const paid = await student(newPhone());
  const { userId: paidId } = await paid.get('/auth/me');
  const plan = await db.studentSubscriptionPlan.findFirstOrThrow({ where: { priceMonthlyMinor: { gt: 0 } } });
  await db.studentSubscription.create({ data: { userId: paidId, planId: plan.id, billingCycle: 'MONTHLY', status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000) } });
  const answered = await paid.post('/agent/chat', { message: 'Explain fractions' });
  check('guard lets a paid student through', answered.body.data?.reply === 'Local answer.', answered);
  await db.orgAiCreditLedger.update({ where: { orgId: 'seed-org-greenvalley' }, data: { balance: 50, assistantPaused: false } });
  const inst = await student('9876500000');
  check('and a student on institute credits', (await inst.post('/agent/chat', { message: 'Explain fractions' })).body.data?.reply === 'Local answer.' && (await inst.get('/agent/tutor-status')).off === null);
  await db.orgAiCreditLedger.update({ where: { orgId: 'seed-org-greenvalley' }, data: { assistantPaused: true } });
  check('institute paused its AI: the student sees resting, not an error', (await inst.get('/agent/tutor-status')).off === 'resting');
  const instPage = await phonePage(inst, errors);
  await instPage.goto(`${WEB}/en/tutor`, { waitUntil: 'networkidle' });
  check('and is sent to their own teacher', await instPage.getByRole('link', { name: /Ask your teacher/ }).isVisible());
  await db.orgAiCreditLedger.update({ where: { orgId: 'seed-org-greenvalley' }, data: { assistantPaused: false } });

  // 3. No key: the second API.
  const none = await free.get('/agent/tutor-status', NO_KEY_API);
  const noKey = await free.post('/agent/chat', { message: 'Explain fractions' }, NO_KEY_API);
  check('no key: status and chat both say it isn’t switched on', none.off === 'not_set_up' && noKey.body.error?.message === 'The tutor isn’t switched on yet.', { none, noKey });
  await page.route('**/api/v1/agent/chat', (r) => r.abort());
  await spend(0);
  await open('/en/tutor');
  await askBox().fill('Offline question');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByText('The tutor didn’t reply. Check your internet').waitFor();
  check('no connection: plain words and next steps, not “Failed to fetch”', (await next().getByRole('link').count()) === 4);

  // 4. Super Admin.
  const boss = await signIn(ADMIN, [['/auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: 'RajyaRank@Dev1' }]]);
  for (let i = 0; i < 75 && !(await boss.get('/admin/tutor-health')).lastCheck; i++) await new Promise((r) => setTimeout(r, 1000));
  check('the health check ran by itself', (await boss.get('/admin/tutor-health')).lastCheck?.ok === true);
  const c = await browser.newContext({ storageState: await boss.state(), viewport: { width: 1280, height: 900 } });
  const admin = await c.newPage();
  admin.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  const panel = admin.getByRole('region', { name: /Tutor health|ट्यूटर की स्थिति/ });
  await spend(16.5);
  for (const locale of ['hi', 'en']) {
    await admin.goto(`${ADMIN}/${locale}/admin/feature-switches`, { waitUntil: 'networkidle' });
    check(`panel (${locale}) shows today’s spending`, (await panel.innerText()).includes('$16.50'));
    await admin.screenshot({ path: `${SHOTS}/health-${locale}.png` });
  }
  const limit = panel.getByLabel('Daily spending limit (US dollars)');
  await limit.fill('0');
  await panel.getByRole('button', { name: 'Save limit' }).click();
  check('a wrong limit is explained', await panel.getByText('Enter a whole number from 1 to 1000.').isVisible());
  await limit.fill('35');
  await panel.getByRole('button', { name: 'Save limit' }).click();
  await panel.getByText('Limit saved.').waitFor();
  check('a new limit is saved and shown', (await panel.innerText()).includes('$16.50 of $35') && (await db.tutorOps.findFirstOrThrow()).dailyLimitUsd === 35);
  const head = await signIn(ADMIN, [['/auth/staff/login', { workEmail: 'head@greenvalley.dev', password: 'RajyaRank@Dev1' }]]);
  check('an Academic Head can’t read it', (await head.get('/admin/tutor-health')) === undefined);

  // 5. Switched off by a Super Admin.
  await setFlag('student_tutor', false);
  await untilPaused('student_tutor', true);
  await page.unroute('**/api/v1/agent/chat');
  await open('/en/tutor');
  check('switched off: says paused, with next steps', (await page.getByRole('heading', { name: 'The tutor is paused right now' }).isVisible()) && (await next().getByRole('link').count()) === 4);
  await page.screenshot({ path: `${SHOTS}/paused-en.png`, fullPage: true });
  check('no errors on any page', errors.length === 0, errors);
} catch (e) {
  failures++;
  console.log('FAIL stopped early:', e);
} finally {
  for (const key of SWITCHES) {
    const was = savedFlags.find((f) => f.key === key);
    if (was) await db.featureFlag.update({ where: { key }, data: { enabled: was.enabled, orgIds: was.orgIds, percent: was.percent } });
    else await db.featureFlag.deleteMany({ where: { key } });
  }
  await db.tutorOps.deleteMany({});
  await db.aiSpendDay.deleteMany({ where: { day } });
  await browser.close();
  claude.close();
  await db.$disconnect();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
