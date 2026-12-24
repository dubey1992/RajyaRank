// Institute-recorded parent consent, withdrawing it and correcting a date of
// birth (SS-01), by clicking, against a LOCAL stack on a copy of the database.
// Puts both switches back at the end.
import { chromium, request } from '@playwright/test';
import fs from 'node:fs';

const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/ss01-institute-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };
async function call(ctx, method, path, data) {
  const csrf = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.fetch(`${API}${path}`, { method, headers: { 'x-csrf-token': csrf }, ...(data ? { data } : {}) });
  const body = await res.json().catch(() => ({}));
  return { status: res.status(), code: body.error?.code, message: body.error?.message, data: body.data };
}
async function staff(workEmail) {
  const ctx = await request.newContext();
  const r = await call(ctx, 'POST', '/auth/staff/login', { workEmail, password: 'RajyaRank@Dev1' });
  if (r.status >= 400) throw new Error(`${workEmail}: ${JSON.stringify(r)}`);
  return ctx;
}
const run = Date.now().toString().slice(-6);
async function student(name, dob, accessCode = 'GVDEMO2026') {
  const ctx = await request.newContext();
  ctx.phone = `94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  await call(ctx, 'POST', '/auth/student/otp/request', { phone: ctx.phone });
  await call(ctx, 'POST', '/auth/student/otp/verify', { phone: ctx.phone, code: '555555' });
  if (dob) {
    const exams = (await call(ctx, 'GET', '/self-learning/exam-options')).data;
    const r = await call(ctx, 'POST', '/self-learning/onboard', { dateOfBirth: dob, targetExamId: exams[0].examId, locale: 'en' });
    if (r.status >= 400) throw new Error(JSON.stringify(r));
  }
  if (accessCode) {
    const r = await call(ctx, 'POST', '/student/institution/join', { accessCode });
    if (r.status >= 400) throw new Error(JSON.stringify(r));
  }
  ctx.id = (await call(ctx, 'GET', '/auth/me')).data.userId;
  if (!ctx.id) throw new Error('no user id');
  ctx.fullName = `${name} ${run}`;
  return ctx;
}
const boss = await staff('super-admin@rajyarank.dev');
const head = await staff('head@greenvalley.dev');
const flags = async () => (await call(boss, 'GET', '/admin/feature-flags')).data;
const set = (key, enabled) => call(boss, 'PUT', `/admin/feature-flags/${key}`, { enabled });
const KEYS = ['tutor_parent_consent', 'institute_parent_consent'];
const before = Object.fromEntries((await flags()).filter((f) => KEYS.includes(f.key)).map((f) => [f.key, f.enabled]));
const blocked = async (ctx) => (await call(ctx, 'POST', '/agent/chat', { message: 'What is a fraction?' })).code === 'PARENT_CONSENT_REQUIRED';
const browser = await chromium.launch();
async function pageFor(ctx, viewport = { width: 1280, height: 950 }) {
  return (await browser.newContext({ storageState: await ctx.storageState(), viewport })).newPage();
}
try {
  check('new switch starts off', before.institute_parent_consent === false, before);
  await set('tutor_parent_consent', true);
  await set('institute_parent_consent', false);

  const [a, b, unknown, adult, outsider] = [await student('Asha', '2014-05-01'), await student('Bilal', '2013-05-01'), await student('Chitra'), await student('Dev', '1995-05-01'), await student('Esha', '2014-05-01', null)];
  for (const s of [a, b, unknown, adult]) await call(head, 'PATCH', `/admin/students/${s.id}`, { fullName: s.fullName });
  const course = (await call(head, 'GET', '/admin/courses')).data.find((c) => /^CBSE_CLASS/.test(c.code) && !c.orgId);
  const made = await call(head, 'POST', '/admin/batches', { courseId: course.id, code: `CONSENT${run}`, nameHi: 'कक्षा बैच', nameEn: `Class batch ${run}`, studentIdentifiers: [a, b, unknown, adult, outsider].map((s) => s.phone) });
  const batch = made.data?.id ?? made.data?.batch?.id;
  check('batch made on a RajyaRank school course', !!batch, made);

  check('off: child blocked', await blocked(a));
  check('off: recording refused', (await call(head, 'POST', `/admin/students/${a.id}/parent-consent`)).code === 'FEATURE_PAUSED');
  let page = await pageFor(head);
  await page.goto(`${ADMIN}/en/admin/batches/${batch}`, { waitUntil: 'networkidle' });
  check('off: no panel on the batch', (await page.getByTestId('batch-consent').count()) === 0);
  await set('institute_parent_consent', true);

  const agent = await staff('support@rajyarank.dev');
  const teacher = await staff('teacher@rajyarank.dev');
  check('support cannot record', (await call(agent, 'POST', `/admin/students/${a.id}/parent-consent`)).status === 403);
  check('Super Admin cannot record', (await call(boss, 'POST', `/admin/batches/${batch}/parent-consent`)).status === 403);
  check('teacher cannot see or withdraw', (await call(teacher, 'GET', `/admin/students/${a.id}/parent-consent`)).status === 403 && (await call(teacher, 'POST', `/admin/students/${a.id}/parent-consent/withdraw`)).status === 403);
  check('a student cannot record or correct', (await call(a, 'POST', `/admin/students/${a.id}/parent-consent`)).status === 403 && (await call(a, 'PATCH', `/admin/students/${a.id}/date-of-birth`, { dateOfBirth: '1990-01-01', reason: 'because' })).status === 403);
  check('signed out refused', (await call(await request.newContext(), 'GET', `/admin/students/${a.id}/parent-consent`)).status === 401);
  check('Head cannot reach a student of no institute', (await call(head, 'POST', `/admin/students/${outsider.id}/parent-consent`)).status === 404);

  // One student, from the Students page
  page = await pageFor(head);
  await page.goto(`${ADMIN}/en/admin/manage-students`, { waitUntil: 'networkidle' });
  const row = page.locator('tr', { hasText: a.fullName });
  await row.getByText('Needed').waitFor();
  await row.getByRole('button').first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/1-students.png` });
  await page.getByText('Record parent consent').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/2-confirm.png` });
  await page.getByRole('button', { name: 'Confirm' }).click();
  await row.getByText('Recorded by institute').waitFor();
  check('child with recorded consent can use the tutor', !(await blocked(a)));
  check('other child still blocked', await blocked(b));

  // The rest, from the batch
  await page.goto(`${ADMIN}/en/admin/batches/${batch}`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('batch-consent');
  await panel.getByRole('button', { name: 'Record consent for 2 student(s)' }).waitFor();
  await page.screenshot({ path: `${SHOTS}/3-batch.png` });
  await panel.getByRole('button', { name: /Record consent/ }).click();
  await page.getByRole('button', { name: 'Yes, record it' }).click();
  await panel.getByText('Consent recorded for 2 student(s).').waitFor();
  await page.screenshot({ path: `${SHOTS}/4-batch-done.png` });
  check('batch: second child can use the tutor', !(await blocked(b)));
  check('batch: a student of no institute is untouched', await blocked(outsider));

  // Support withdraws and corrects, from Customer Lookup
  const help = await pageFor(boss);
  const lookup = async (s) => {
    await help.goto(`${ADMIN}/en/admin/customer-lookup`, { waitUntil: 'networkidle' });
    await help.getByPlaceholder(/Name, email, phone/).fill(s.phone);
    await help.locator('tbody tr').first().click();
    await help.getByTestId('consent-card').waitFor();
    return help.getByTestId('consent-card');
  };
  let card = await lookup(b);
  await card.getByRole('button', { name: 'Withdraw consent' }).click();
  await help.waitForTimeout(300);
  await help.screenshot({ path: `${SHOTS}/5-withdraw.png` });
  await help.getByRole('button', { name: 'Withdraw consent' }).last().click();
  await card.getByText('Withdrawn', { exact: true }).waitFor();
  check('withdrawing stops the tutor at once', await blocked(b));
  check('withdrawing twice is refused', (await call(boss, 'POST', `/admin/students/${b.id}/parent-consent/withdraw`)).status === 409);
  const again = (await call(head, 'POST', `/admin/batches/${batch}/parent-consent`)).data;
  check('the batch button does not undo a withdrawal', again.recorded === 0 && again.withdrawn === 1 && (await blocked(b)), again);
  check('the Head can record again for one student', (await call(head, 'POST', `/admin/students/${b.id}/parent-consent`)).data?.state === 'INSTITUTE' && !(await blocked(b)));
  const left = await call(b, 'POST', '/student/institution/leave');
  check('leaving the institute ends its consent', left.status < 300 && (await blocked(b)), left);

  card = await lookup(outsider);
  await card.getByRole('button', { name: 'Correct date of birth' }).click();
  await card.getByLabel('Correct date of birth').fill('1996-02-03');
  await card.getByLabel('How did you check it?').fill('Parent showed a school record');
  await help.screenshot({ path: `${SHOTS}/6-date-of-birth.png` });
  await card.getByRole('button', { name: 'Save' }).click();
  await card.getByText('18 or over').waitFor();
  await help.screenshot({ path: `${SHOTS}/7-corrected.png` });
  check('corrected to an adult: not blocked', !(await blocked(outsider)));
  check('a reason is required', (await call(boss, 'PATCH', `/admin/students/${outsider.id}/date-of-birth`, { dateOfBirth: '2014-05-01', reason: '' })).status === 422);
  await call(boss, 'PATCH', `/admin/students/${outsider.id}/date-of-birth`, { dateOfBirth: '2014-05-01', reason: 'Set back to a child' });
  check('corrected to a child: blocked', await blocked(outsider));

  await set('institute_parent_consent', false);
  check('switch off later: recorded consent still counts', !(await blocked(a)));
  await set('institute_parent_consent', true);

  // Hindi, on a phone
  const small = await pageFor(head, { width: 390, height: 844 });
  await small.goto(`${ADMIN}/hi/admin/batches/${batch}`, { waitUntil: 'networkidle' });
  await small.getByTestId('batch-consent').scrollIntoViewIfNeeded();
  await small.screenshot({ path: `${SHOTS}/8-hindi-phone.png` });
  check('no sideways scroll on a phone', await small.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
} catch (e) {
  check('no crash', false, e.stack);
} finally {
  for (const k of KEYS) await set(k, before[k]);
  await browser.close();
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
}
