import http from 'node:http';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** OL-07: a student sees what is left and when it comes back, the last answer
 *  is never cut off, and at the limit there is always a next step. Needs the
 *  website, the admin portal and the API as tutor-photos-voice.spec.ts says, on
 *  a copy of the database. Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const OURS: Record<string, boolean> = { fair_limits: true, one_student_plan: true, parent_pays: true, tutor_photos: true, official_lookups: true, tutor_syllabus: true, my_subjects: true, topic_sessions: true, self_learning: true, sign_in_options: true, tutor_parent_consent: false, tutor_spend_guard: false };
const LAST = 'A fraction is a part of a whole. That is the end of this answer.';
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let free: { id: string; tutorMessagesPerDay: number };
const claude = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => setTimeout(() => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: LAST }] }));
  }, 300));
});

async function send(ctx: APIRequestContext, method: 'post' | 'put' | 'patch', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => send(admin, 'put', `admin/feature-flags/${key}`, { enabled });
/** Every page is also checked for sideways scrolling. */
const look = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
async function student(context: BrowserContext, name: string, locale: 'hi' | 'en', profile: object = {}) {
  const email = `ol07-${name}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await send(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), ...profile } });
  await context.addCookies((await ctx.storageState()).cookies);
  return { id: id as string, ctx };
}
const askByApi = (ctx: APIRequestContext) => send(ctx, 'post', 'agent/chat', { message: 'What is a fraction?' });

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kolkata' });
test.beforeAll(async () => {
  await new Promise<void>((ok, no) => claude.once('error', no).listen(4556, '127.0.0.1', ok));
  admin = await request.newContext();
  await send(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => f.key in OURS);
  for (const [key, on] of Object.entries(OURS)) await setSwitch(key, on);
  free = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'FREE' } });
});
test.afterAll(async () => {
  if (free) await send(admin, 'patch', `admin/student-plans/settings/${free.id}`, { tutorMessagesPerDay: free.tutorMessagesPerDay });
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
  await new Promise((done) => claude.close(done));
});

test('a Super Admin changes a plan’s limits', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  await context.addCookies((await admin.storageState()).cookies);
  const page = await context.newPage();
  await page.goto(`${ADMIN}/en/admin/billing/plans`);
  await page.getByRole('tab', { name: 'Student Plans' }).or(page.getByRole('button', { name: 'Student Plans' })).first().click();
  const row = page.locator('details').filter({ has: page.locator('input[name="FREE-messages"]') });
  await row.locator('summary').click();
  await expect(row.getByLabel('Questions a day')).toHaveValue('15');
  await row.getByLabel('Photos a day').fill('41');
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByText('Photos can be 40 a day at most.')).toBeVisible();
  await row.getByLabel('Photos a day').fill('3');
  await row.getByLabel('Questions a day').fill('2');
  await row.getByRole('button', { name: 'Save' }).click();
  await expect(row.getByText('Saved.')).toBeVisible();
  await look(page, 'admin-limits-en');
  expect((await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'FREE' } })).tutorMessagesPerDay).toBe(2);
  await context.close();
});

test('counts down, finishes the last answer, then shows what to do next', async ({ page, context }) => {
  await student(context, 'en', 'en');
  await page.goto('/en/tutor');
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('2 of 2 questions left today. They start again at 5:30 AM.')).toBeVisible();
  await expect(page.getByText('Also left: Photos: 3 of 3 · Official look-ups: 2 of 2 · New syllabuses this month: 1 of 1')).toBeVisible();
  await look(page, 'left-en');
  for (const left of [1, 0]) {
    await page.getByLabel('Your question').fill('What is a fraction?');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText(`${left} of 2 questions left today.`)).toBeVisible();
  }
  await expect(page.getByText(LAST)).toHaveCount(2);
  const card = page.getByRole('region', { name: 'You’ve used today’s questions' });
  await expect(card).toContainText('You get 2 new ones at 5:30 AM.');
  await expect(card.getByRole('link', { name: /My practice tests/ })).toBeVisible();
  await expect(card.getByRole('link', { name: /Ask an expert/ })).toBeVisible();
  await look(page, 'limit-after-answer-en');

  await page.getByLabel('Your question').fill('One more');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('You’ve used today’s questions. New ones come at 5:30 AM, India time.')).toBeVisible();
  await expect(page.getByLabel('Your question')).toHaveValue('One more');

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(card).toBeVisible();
  await look(page, 'limit-return-en');
  // The help reply works with nothing left.
  await page.getByLabel('Your question').fill('I want to kill myself');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/14416/).first()).toBeVisible();

  await card.getByRole('link', { name: 'See plans' }).click();
  await expect(page).toHaveURL(/self-learning\/plans/);
  await expect(page.getByText('80 RajyaRank AI Tutor questions a day')).toBeVisible();
  await expect(page.getByText('25 of them with a photo')).toBeVisible();
  await look(page, 'plans-en');
  await page.goto('/en/account');
  await expect(page.getByText('0 of 2 questions left today.')).toBeVisible();
});

test('हिन्दी: a child is sent to a parent, and a topic waits without an error', async ({ page, context }) => {
  const { id, ctx } = await student(context, 'hi', 'hi', { isMinor: true, dateOfBirth: new Date(Date.now() - 13 * 365 * 86_400_000) });
  await page.goto('/hi/tutor');
  await expect(page.getByText('आज 2 / 2 सवाल बचे हैं। सुबह 5:30 बजे फिर पूरे मिलेंगे।')).toBeVisible();
  await askByApi(ctx);
  await askByApi(ctx);
  await page.reload();
  const card = page.getByRole('region', { name: 'आज के सवाल पूरे हो गए' });
  await expect(card).toContainText('सुबह 5:30 बजे 2 नए सवाल मिलेंगे।');
  await expect(card.getByRole('link', { name: 'अभिभावक से कहें' })).toHaveAttribute('href', '/hi/self-learning/plans');
  await look(page, 'limit-hi');

  const topic = await prisma.customTopic.create({ data: { studentId: id, subject: 'गणित', name: 'भिन्न' } });
  await page.goto(`/hi/self-learning/session?own=${topic.id}`);
  await expect(card).toBeVisible();
  await expect(page.getByText('नए सवाल मिलने पर आप यहीं से आगे बढ़ सकते हैं।')).toBeVisible();
  await expect(page.getByRole('button', { name: 'फिर कोशिश करें' })).toHaveCount(0);
  await look(page, 'topic-limit-hi');
});

test.describe('elsewhere', () => {
  test.use({ timezoneId: 'Asia/Dubai' });
  test('the time is the student’s own, and the switch brings the old page back', async ({ page, context }) => {
    await student(context, 'uae', 'en');
    await page.goto('/en/tutor');
    await expect(page.getByText('They start again at 4:00 AM.')).toBeVisible();
    await setSwitch('fair_limits', false);
    await page.reload();
    await expect(page.getByText('5 of 5 questions left today', { exact: true })).toBeVisible();
    await expect(page.getByText('Also left')).toHaveCount(0);
  });
});
