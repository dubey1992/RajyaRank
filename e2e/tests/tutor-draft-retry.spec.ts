import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext } from '@playwright/test';
import { createClaudeStandIn, text } from '../support/claude-stand-in';

/** OL-10 part 1 + FX-02: a question that fails to send because the device has
 *  no connection stays as a draft — surviving even a reload — and sends
 *  itself the moment the browser says it's back online, but only within the
 *  same visit it failed in. A reload (or a different student signing in on
 *  the same device) always needs a tap on Send, and the draft is scoped to
 *  the signed-in student's own id so it never follows to anyone else's
 *  account. Claude is this file's own small server (see tutor-syllabus.spec.ts's
 *  header for how to point the API at it): start the API with
 *  ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556 so a
 *  manual resend gets a real reply instead of a real network/Anthropic call. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEYS = ['tutor_draft_retry', 'sign_in_options', 'tutor_spend_guard'];
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
const claude = createClaudeStandIn();
claude.respond(() => ({ content: [text('Here is the answer, once the network is back.')] }));

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => post(admin, 'put', `admin/feature-flags/${key}`, { enabled });

/** A brand-new student, signed in the real way (an email code, 555555, which
 *  the API accepts only on a local build). Returns their user id (the same
 *  one the draft is keyed on) and the cookies to hand to a browser context. */
async function signUpStudent(tag: string) {
  const email = `ol10a-${tag}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale: 'en' });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  const cookies = (await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0];
  await ctx.dispose();
  return { id: id as string, cookies };
}

const draftKey = (userId: string) => `rr-tutor-pending-draft:${userId}`;

test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  await post(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  await setSwitch('tutor_draft_retry', true);
  await setSwitch('sign_in_options', true);
  await setSwitch('tutor_spend_guard', false);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
  await claude.close();
});

test('a question that fails to send resends itself once back online, within the same visit', async ({ page }) => {
  const student = await signUpStudent('same-visit');
  await page.context().addCookies(student.cookies);

  // A dropped connection to just the tutor's own endpoint — not the whole
  // browser offline, which Chromium also refuses to reload a page under, and
  // real phones on a flaky connection often lose one request while the rest
  // of the page still loads from cache.
  let chatFails = true;
  await page.route('**/agent/chat', (route) => (chatFails ? route.abort('failed') : route.continue()));

  await page.goto('/en/tutor');
  await page.waitForLoadState('networkidle');

  const question = 'What should I revise today?';
  await page.locator('textarea').fill(question);
  await page.locator('textarea').press('Enter');

  await expect(page.getByText('The tutor didn’t reply. Check your internet and try again in a minute.')).toBeVisible();
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toBeVisible();
  await expect(page.locator('textarea')).toHaveValue(question);

  // Still this visit: back online sends it itself, with no further tap.
  chatFails = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Here is the answer, once the network is back.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toHaveCount(0);
});

test('a reload shows the saved draft unsent, not auto-sent (FX-02)', async ({ page }) => {
  const student = await signUpStudent('reload');
  await page.context().addCookies(student.cookies);

  let chatFails = true;
  await page.route('**/agent/chat', (route) => (chatFails ? route.abort('failed') : route.continue()));

  await page.goto('/en/tutor');
  await page.waitForLoadState('networkidle');

  const question = 'What should I revise today?';
  await page.locator('textarea').fill(question);
  await page.locator('textarea').press('Enter');
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toBeVisible();

  // The draft is kept on the device, not just in memory — a reload must not
  // lose it — but it's a new visit, so it must sit unsent until the student
  // taps Send, even once the connection is back.
  chatFails = false;
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('textarea')).toHaveValue(question);
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForTimeout(500);
  await expect(page.getByText('Here is the answer, once the network is back.')).toHaveCount(0);
  await expect(page.locator('textarea')).toHaveValue(question);

  // A tap on Send still works, the ordinary way.
  await page.locator('textarea').press('Enter');
  await expect(page.getByText('Here is the answer, once the network is back.')).toBeVisible({ timeout: 15_000 });
});

test('a failed draft never follows to a different student signing in on the same device (FX-02)', async ({ page }) => {
  const a = await signUpStudent('student-a');
  await page.context().addCookies(a.cookies);
  await page.route('**/agent/chat', (route) => route.abort('failed'));

  await page.goto('/en/tutor');
  await page.waitForLoadState('networkidle');
  const question = "A's unsent question, never to be seen by B";
  await page.locator('textarea').fill(question);
  await page.locator('textarea').press('Enter');
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), draftKey(a.id))).not.toBeNull();

  // A signs out through the app's own Logout button, not just a cookie
  // swap, so the real sign-out code path (which must wipe the draft) runs.
  // This spec pins a phone viewport (above), where sign-out lives on the
  // account page rather than behind the desktop-only header dropdown
  // (RV-01 moved it there once the phone header became hamburger-only).
  await page.unroute('**/agent/chat');
  await page.goto('/en/account');
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await page.waitForURL(/\/en\/login$/);
  expect(await page.evaluate((k) => localStorage.getItem(k), draftKey(a.id))).toBeNull();

  const b = await signUpStudent('student-b');
  await page.context().clearCookies();
  await page.context().addCookies(b.cookies);
  await page.goto('/en/tutor');
  await page.waitForLoadState('networkidle');

  await expect(page.locator('textarea')).toHaveValue('');
  await expect(page.getByText(question)).toHaveCount(0);
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), draftKey(b.id))).toBeNull();
});

test('a draft older than a day is dropped, not restored (FX-02)', async ({ page }) => {
  const student = await signUpStudent('stale-draft');
  await page.goto('/en/login');
  await page.context().addCookies(student.cookies);
  await page.evaluate(
    ({ key, savedAt }) => localStorage.setItem(key, JSON.stringify({ text: 'A question from yesterday', savedAt })),
    { key: draftKey(student.id), savedAt: Date.now() - 25 * 60 * 60_000 },
  );

  await page.goto('/en/tutor');
  await page.waitForLoadState('networkidle');
  await expect(page.locator('textarea')).toHaveValue('');
  expect(await page.evaluate((k) => localStorage.getItem(k), draftKey(student.id))).toBeNull();
});
