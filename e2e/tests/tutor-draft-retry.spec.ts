import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext } from '@playwright/test';
import { createClaudeStandIn, text } from '../support/claude-stand-in';

/** OL-10 part 1: a question that fails to send because the device has no
 *  connection stays as a draft — surviving even a reload — and sends itself
 *  the moment the browser says it's back online. Claude is this file's own
 *  small server (see tutor-syllabus.spec.ts's header for how to point the API
 *  at it): start the API with ANTHROPIC_API_KEY=local
 *  ANTHROPIC_BASE_URL=http://127.0.0.1:4556 so the final, back-online step
 *  gets a real reply instead of a real network/Anthropic call. */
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

test('a question that fails to send stays as a draft, survives a reload, and resends itself once back online', async ({ page }) => {
  const email = `ol10a-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale: 'en' });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  await page.context().addCookies((await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);
  await ctx.dispose();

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

  // The draft is kept on the device, not just in memory — a reload must not lose it.
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.locator('textarea')).toHaveValue(question);
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toBeVisible();

  // Back online: it sends itself, with no further tap.
  chatFails = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Here is the answer, once the network is back.')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await expect(page.getByText('Your question is saved. It’ll send itself as soon as you’re back online.')).toHaveCount(0);
});
