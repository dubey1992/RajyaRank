import http from 'node:http';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** OL-09: a syllabus and a plan for an exam RajyaRank doesn't have. Claude is
 *  this file's own small server, so nothing is ever sent out: start the API
 *  with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556.
 *  555555 is accepted as a code on a local API only. Run with DATABASE_URL set
 *  to the database the API uses. Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const OURS = ['any_exam', 'simple_start', 'my_subjects', 'tutor_syllabus', 'official_lookups', 'student_tutor', 'sign_in_options'];
const KEYS = [...OURS, 'tutor_parent_consent', 'tutor_spend_guard', 'fair_limits', 'parent_link'];
/** Letters only: a long number in an exam's name is refused as private. */
const word = [...String(Date.now())].map((d) => 'abcdefghij'[Number(d)]).join('').slice(-6);
const PAGE = { url: 'https://upsc.gov.in/syllabus.pdf', title: 'Official syllabus page' };
const TOPICS = {
  en: ['Tides and currents', 'Chart reading', 'Signals and lights', 'Safety rules'],
  hi: ['ज्वार और धाराएँ', 'चार्ट पढ़ना', 'संकेत और बत्तियाँ', 'सुरक्षा के नियम'],
};
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let lang: 'hi' | 'en' = 'en';
let fails = false;
let calls = 0;
const claude = http.createServer((req, res) => {
  req.resume().on('end', () => {
    calls += 1;
    if (fails) {
      res.statusCode = 400;
      return void res.end('{"type":"error","error":{"type":"invalid_request_error","message":"no"}}');
    }
    const topics = TOPICS[lang].map((topic, i) => ({ subject: (lang === 'hi' ? ['नौवहन', 'सुरक्षा'] : ['Navigation', 'Safety'])[i < 2 ? 0 : 1], chapter: '', topic, minutes: 45 }));
    const content = [
      { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'x' } },
      { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', ...PAGE, encrypted_content: 'x' }] },
      { type: 'text', text: JSON.stringify({ known: true, sourceUrl: PAGE.url, topics }) },
    ];
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content }));
  });
});

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => post(admin, 'put', `admin/feature-flags/${key}`, { enabled });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function signIn(page: Page, locale: 'hi' | 'en', profile: object = {}) {
  lang = locale;
  const email = `ol09-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: profile });
  await page.context().addCookies((await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);
  await ctx.dispose();
  return id as string;
}
async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState('networkidle'); // a click before the page is ready is lost
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  await new Promise<void>((ok, no) => claude.once('error', no).listen(4556, '127.0.0.1', ok));
  admin = await request.newContext();
  await post(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
});
test.beforeEach(async () => {
  test.setTimeout(90_000);
  calls = 0;
  fails = false;
  for (const key of OURS) await setSwitch(key, true);
  for (const key of KEYS.filter((k) => !OURS.includes(k))) await setSwitch(key, false);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await prisma.syllabusLibrary.deleteMany({ where: { title: { contains: word } } });
  await admin?.dispose();
  await prisma.$disconnect();
  await new Promise((done) => claude.close(done));
});

test('from sign-up to a plan, for an exam RajyaRank has never heard of', async ({ page }) => {
  const exam = `Harbour Pilot ${word}`;
  const id = await signIn(page, 'en');
  await open(page, '/en/start');
  await page.getByRole('button', { name: /Prepare for an exam/ }).click();
  const other = page.getByRole('button', { name: 'My exam isn’t in the list' });
  await expect(other.or(page.getByLabel('Exam name'))).toBeVisible();
  if (await other.isVisible()) await other.click();
  await page.getByLabel('Exam name').fill(exam);
  await page.getByLabel('Date of birth').fill('1999-05-04');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('link', { name: `${exam}: syllabus and plan` }).click();

  await expect(page.getByRole('heading', { name: exam, level: 1 })).toBeVisible();
  await expect(page.getByText('Save some topics above first.')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await shot(page, 'exam-new-en');
  await page.getByRole('button', { name: 'Get the syllabus' }).click();
  const card = page.getByRole('region', { name: `${exam} syllabus` });
  await expect(card.getByText('AI draft: check the official notice')).toBeVisible({ timeout: 20_000 });
  await expect(card.getByRole('link', { name: PAGE.title })).toHaveAttribute('href', PAGE.url);
  await noSideScroll(page);
  await shot(page, 'exam-syllabus-en');
  expect(await prisma.customTopic.count({ where: { studentId: id } })).toBe(0);
  await card.getByRole('button', { name: 'Save to My subjects' }).click();
  await expect(page.getByText(`${exam}: 4 topics saved to My subjects.`)).toBeVisible();

  await page.getByRole('button', { name: 'Make my plan' }).click();
  await expect(page.getByText('Enter a date after today.')).toBeVisible();
  await page.getByLabel('When is your exam?').fill(inDays(60));
  await page.getByRole('button', { name: 'Make my plan' }).click();
  const plan = page.getByRole('region', { name: 'Study plan', exact: true });
  await expect(plan.getByText('4 topics, all studied by')).toBeVisible();
  await noSideScroll(page);
  await shot(page, 'exam-plan-en');
  await plan.getByRole('button', { name: 'Use this plan' }).click();
  await expect(page.getByText('Your study plan is set up to')).toBeVisible();
  const saved = await prisma.studyPlan.findFirst({ where: { studentId: id, status: 'ACTIVE' } });
  expect(saved.builtUntil.toISOString().slice(0, 10)).toBe(inDays(60));
  expect((await prisma.studentProfile.findUniqueOrThrow({ where: { userId: id } })).targetDate.toISOString().slice(0, 10)).toBe(inDays(60));

  // Coming back keeps the date and the plan.
  await open(page, '/en/my-exam');
  await expect(page.getByLabel('When is your exam?')).toHaveValue(inDays(60));
  await expect(page.getByText('You have 4 topics in My subjects.')).toBeVisible();
});

test('Hindi: when the AI fails, typing still gives a plan without a date', async ({ page }) => {
  fails = true;
  const exam = `बंदरगाह पायलट ${word}`;
  await signIn(page, 'hi', { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), customExamName: exam, targetExamId: null });
  await open(page, '/hi/my-subjects');
  await page.getByRole('link', { name: `${exam}: सिलेबस और प्लान` }).click();
  await page.getByRole('button', { name: 'सिलेबस पाएँ' }).click();
  await expect(page.getByText(`${exam} का सिलेबस अभी नहीं बन पाया।`)).toBeVisible({ timeout: 20_000 });
  await shot(page, 'exam-failed-hi');

  fails = false;
  await page.getByRole('button', { name: 'फिर कोशिश करें' }).click();
  await expect(page.getByRole('region', { name: `${exam} का सिलेबस` })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'टॉपिक लिखें', exact: true }).click();
  await page.getByRole('textbox', { name: /टॉपिक/ }).fill('लंगर डालना\nरेडियो पर बात');
  await page.getByRole('button', { name: /^(जोड़ें|\d+ टॉपिक जोड़ें)/ }).click();
  await expect(page.getByText('2 टॉपिक जुड़ गए।')).toBeVisible();
  await page.getByRole('button', { name: 'तारीख अभी नहीं पता' }).click();
  await expect(page.getByRole('region', { name: 'स्टडी प्लान', exact: true })).toBeVisible();
  await noSideScroll(page);
  await shot(page, 'exam-plan-hi');
});

test('a child without consent can type topics, but the AI waits for a parent', async ({ page }) => {
  await setSwitch('tutor_parent_consent', true);
  await setSwitch('parent_link', true);
  await signIn(page, 'en', { onboardedAt: new Date(), dateOfBirth: new Date(inDays(-14 * 365)), isMinor: true, customExamName: `Sainik School ${word}`, targetExamId: null });
  await open(page, '/en/my-exam');
  await page.getByRole('button', { name: 'Get the syllabus' }).click();
  await expect(page.getByRole('heading', { name: 'Ask your parent to confirm' })).toBeVisible();
  await shot(page, 'exam-child-en');
  expect(calls).toBe(0);
  await page.getByRole('button', { name: 'Type the topics' }).click();
  await page.getByRole('textbox', { name: /Topic/ }).fill('Fractions');
  await page.getByRole('button', { name: /^Add/ }).click();
  await expect(page.getByText('1 topic added.')).toBeVisible();
});

test('a Super Admin sees which exams are asked for, and the switch closes the page', async ({ page, browser }) => {
  const staff = await browser.newContext({ storageState: await admin.storageState(), viewport: { width: 1280, height: 800 } });
  const report = await staff.newPage();
  await open(report, `${ADMIN}/en/admin/asked-exams`);
  const row = report.getByRole('row', { name: new RegExp(`Harbour Pilot ${word}`) });
  await expect(row).toContainText('Not listed');
  await expect(row.getByRole('link', { name: 'Official page' })).toHaveAttribute('href', PAGE.url);
  await expect(report.getByRole('link', { name: 'Most-asked Exams' }).first()).toBeAttached();
  await shot(report, 'report-en');
  await staff.close();

  await signIn(page, 'en', { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), customExamName: `Harbour Pilot ${word}`, targetExamId: null });
  await setSwitch('any_exam', false);
  await page.goto('/en/my-exam');
  await expect(page).toHaveURL(/\/en\/study-plan$/);
  await expect(page.getByRole('link', { name: /syllabus and plan/ })).toHaveCount(0);
});
