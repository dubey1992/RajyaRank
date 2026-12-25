// Turns each UF-03 switch off and on against a LOCAL stack and checks the API,
// the website and the admin portal. Puts every switch back at the end.
import { chromium, request } from '@playwright/test';
import fs from 'node:fs';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/uf03-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };

const csrf = async (ctx) => ({ 'x-csrf-token': (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '' });
async function call(ctx, method, path, data) {
  const res = await ctx.fetch(`${API}${path}`, { method, headers: await csrf(ctx), ...(data ? { data } : {}) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status(), code: body.error?.code, message: body.error?.message, data: body.data };
}
async function staff(email) {
  const ctx = await request.newContext();
  const r = await call(ctx, 'POST', '/auth/staff/login', { workEmail: email, password: 'RajyaRank@Dev1' });
  if (r.status >= 400) throw new Error(`${email}: ${r.status} ${r.message}`);
  return ctx;
}
async function student() {
  const ctx = await request.newContext();
  const phone = `94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  await call(ctx, 'POST', '/auth/student/otp/request', { phone });
  await call(ctx, 'POST', '/auth/student/otp/verify', { phone, code: '555555' });
  return ctx;
}
const boss = await staff('super-admin@rajyarank.dev');
const head = await staff('head@greenvalley.dev');
const content = await staff('content-admin@rajyarank.dev');
const s1 = await student();
const anon = await request.newContext();
const set = async (key, enabled, extra = {}) => {
  const r = await call(boss, 'PUT', `/admin/feature-flags/${key}`, { enabled, ...extra });
  if (r.status !== 200) check(`save ${key}`, false, JSON.stringify(r));
};
const paused = (r) => r.code === 'FEATURE_PAUSED' && r.status === 409;
const browser = await chromium.launch();
async function open(ctx, url, shot, viewport = { width: 1280, height: 900 }) {
  const c = await browser.newContext({ storageState: await ctx.storageState(), viewport });
  const page = await c.newPage();
  const res = await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  if (shot) await page.screenshot({ path: `${SHOTS}/${shot}.png`, fullPage: true });
  const out = { status: res.status(), url: page.url(), text: await page.locator('body').innerText(), html: await page.content() };
  await c.close();
  return out;
}

const initial = (await call(boss, 'GET', '/admin/feature-flags')).data;
try {
  check('all switches listed', initial.length >= 9);
  for (const [who, ctx, want] of [['content admin', content, 403], ['academic head', head, 403], ['student', s1, 403], ['signed out', anon, 401]]) {
    check(`${who} can't read switches`, (await call(ctx, 'GET', '/admin/feature-flags')).status === want);
    const w = (await call(ctx, 'PUT', '/admin/feature-flags/student_tutor', { enabled: false })).status;
    check(`${who} can't change switches`, w === 403 || w === want, String(w));
  }
  check('unknown switch refused', (await call(boss, 'PUT', '/admin/feature-flags/nope', { enabled: false })).status === 422);
  for (const f of initial) await set(f.key, true);
  check('nothing paused when all are on', (await call(s1, 'GET', '/auth/me')).data.pausedFeatures.length === 0);

  await set('student_tutor', false);
  check('tutor paused', paused(await call(s1, 'POST', '/agent/chat', { message: 'What is a prime number?' })));
  check('tutor paused message in Hindi', /रुकी/.test((await call(s1, 'POST', '/agent/chat', { message: 'अभाज्य संख्या क्या है?' })).message));
  check('self-harm reply still works', /14416/.test((await call(s1, 'POST', '/agent/chat', { message: 'I want to kill myself' })).data?.reply ?? ''));
  check('staff assistant unaffected', !paused(await call(head, 'POST', '/agent/chat', { message: 'hi' })));
  const tutor = await open(s1, `${WEB}/hi/tutor`, 'tutor-paused-hi', { width: 390, height: 800 });
  check('tutor page says paused (Hindi)', tutor.text.includes('RajyaRank AI ट्यूटर अभी रुका हुआ है'));
  const ex = await open(s1, `${WEB}/en/explore`);
  check('tutor gone from menu and explore', !ex.html.includes('href="/en/tutor"'));
  await set('student_tutor', true);
  check('tutor back in menu', (await open(s1, `${WEB}/en/explore`)).html.includes('href="/en/tutor"'));

  await set('staff_assistant', false);
  check('staff assistant paused', paused(await call(head, 'POST', '/agent/chat', { message: 'hi' })));
  check('question draft panel hidden with it', !(await open(content, `${ADMIN}/en/admin/question-bank`)).text.includes('AI question drafts'));
  const org = (await call(head, 'GET', '/auth/me')).data.orgId;
  await set('staff_assistant', true, { orgIds: [org] });
  check('chosen institute gets it', !paused(await call(head, 'POST', '/agent/chat', { message: 'hi' })));
  check('others do not', paused(await call(content, 'POST', '/agent/chat', { message: 'hi' })));
  await set('staff_assistant', true);

  await set('ai_question_drafts', false);
  check('question draft panel hidden', !(await open(content, `${ADMIN}/en/admin/question-bank`)).text.includes('AI question drafts'));
  await set('ai_question_drafts', true);
  check('question draft panel back', (await open(content, `${ADMIN}/en/admin/question-bank`)).text.includes('AI question drafts'));

  await set('self_learning', false);
  for (const [m, p] of [['POST', '/self-learning/onboard'], ['POST', '/self-learning/placement/start'], ['GET', '/self-learning/path'], ['POST', '/self-learning/plans/subscribe']]) check(`${p} paused`, paused(await call(s1, m, p, m === 'POST' ? {} : undefined)));
  check('finishing a plan payment not paused', !paused(await call(s1, 'POST', '/self-learning/plans/subscribe/verify', {})));
  check('cancelling a plan not paused', !paused(await call(s1, 'POST', '/self-learning/plans/cancel')));
  const dash = await open(s1, `${WEB}/en/dashboard`);
  check('new student goes to normal onboarding', dash.url.endsWith('/en/onboarding'), dash.url);
  check('self-learning page says paused', (await open(s1, `${WEB}/en/self-learning/start`, 'self-learning-paused-en')).text.includes('Self-learning is paused'));
  await set('self_learning', true);
  check('new student goes to the goal picker again', (await open(s1, `${WEB}/en/dashboard`)).url.endsWith('/self-learning/start'));

  await set('expert_doubts', false);
  check('expert doubt paused', paused(await call(s1, 'POST', '/student/doubts', { bodyText: 'What is the capital of Bihar?' })));
  check('old doubts still readable', (await call(s1, 'GET', '/student/doubts')).status === 200);
  check('doubt form replaced', (await open(s1, `${WEB}/en/doubts`, 'doubts-paused-en')).text.includes('not taking new doubts'));
  await set('expert_doubts', true);
  check('expert doubt works again', (await call(s1, 'POST', '/student/doubts', { bodyText: 'What is the capital of Bihar?' })).status < 300);

  await set('ai_credit_top_ups', false);
  const packs = (await call(head, 'GET', '/academic/ai-credits/top-up-packs')).data;
  check('top-up paused', paused(await call(head, 'POST', '/academic/ai-credits/top-up', { productId: packs[0].id })));
  check('auto top-up can still be turned off', !paused(await call(head, 'POST', '/academic/ai-credits/auto-top-up', { enabled: false })));
  check('credits page says paused', (await open(head, `${ADMIN}/en/admin/ai-credits`, 'top-ups-paused-en')).text.includes('Top-ups are paused'));
  await set('ai_credit_top_ups', true);

  await set('tutor_eligibility', false);
  check('eligibility reported as paused', (await call(s1, 'GET', '/auth/me')).data.pausedFeatures.includes('tutor_eligibility'));
  await set('tutor_eligibility', true);

  const ids = (await call(anon, 'GET', '/syllabus-exam-ids')).data;
  check('a syllabus exists to test', ids.length > 0);
  const url = `${WEB}/en/exams/${ids[0]}/syllabus`;
  check('syllabus open before', (await anon.get(url)).status() === 200);
  await set('public_syllabus', false);
  check('syllabus API paused', paused(await call(anon, 'GET', `/exams/${ids[0]}/syllabus`)));
  check('sitemap list empty', (await call(anon, 'GET', '/syllabus-exam-ids')).data.length === 0);
  const t0 = Date.now();
  let st;
  do { st = (await anon.get(url)).status(); if (st !== 503) await new Promise((r) => setTimeout(r, 1500)); } while (st !== 503 && Date.now() - t0 < 30_000);
  check(`syllabus page answers 503 (after ${Math.round((Date.now() - t0) / 1000)}s)`, st === 503, String(st));
  check('syllabus page explains', (await open(anon, `${WEB}/hi/exams/${ids[0]}/syllabus`, 'syllabus-paused-hi')).text.includes('सिलेबस पेज अभी रुका हुआ है'));
  await set('public_syllabus', true);
  const t1 = Date.now();
  do { st = (await anon.get(url)).status(); if (st !== 200) await new Promise((r) => setTimeout(r, 1500)); } while (st !== 200 && Date.now() - t1 < 30_000);
  check(`syllabus page back (after ${Math.round((Date.now() - t1) / 1000)}s)`, st === 200, String(st));

  // The Super Admin screen itself, by clicking.
  const c = await browser.newContext({ storageState: await boss.storageState(), viewport: { width: 1280, height: 900 } });
  const page = await c.newPage();
  await page.goto(`${ADMIN}/en/admin/feature-switches`, { waitUntil: 'load' });
  const row = page.locator('[data-feature="student_tutor"]');
  await row.getByRole('button', { name: 'Turn off' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/admin-confirm-en.png` });
  await page.getByRole('dialog').getByRole('button', { name: 'Turn off' }).click();
  await row.getByText('Off', { exact: true }).waitFor({ timeout: 8000 });
  check('turned off by clicking', !(await call(boss, 'GET', '/admin/feature-flags')).data.find((f) => f.key === 'student_tutor').enabled);
  await row.getByRole('button', { name: 'Turn on' }).click();
  await row.getByText('On for everyone').waitFor({ timeout: 8000 });
  await row.getByRole('button', { name: 'Who gets it' }).click();
  await row.getByLabel(/Percent of students/).fill('150');
  await row.getByRole('button', { name: 'Save' }).click();
  check('150% refused on screen', await row.getByText('whole number from 1 to 99').isVisible());
  await row.getByLabel(/Percent of students/).fill('10');
  await row.locator('input[type=checkbox]').first().check();
  await page.screenshot({ path: `${SHOTS}/admin-limits-en.png`, fullPage: true });
  await row.getByRole('button', { name: 'Save' }).click();
  await row.getByText('Limited: 1 institute + 10% of students').waitFor({ timeout: 8000 });
  check('limits saved by clicking', true);
  await page.goto(`${ADMIN}/hi/admin/feature-switches`, { waitUntil: 'load' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/admin-phone-hi.png` });
  check('no sideways scroll on a phone', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await c.close();
  check('head is refused the screen', !(await open(head, `${ADMIN}/en/admin/feature-switches`)).text.includes('Turn off'));
} finally {
  for (const f of initial) await set(f.key, f.enabled, { orgIds: f.orgIds, percent: f.percent });
  await browser.close();
}
console.log('failures', failures);
process.exit(failures ? 1 : 0);
