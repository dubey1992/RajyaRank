import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext } from '@playwright/test';
import { createClaudeStandIn, isHindi, isStructured, json, text, wantsFields } from '../support/claude-stand-in';

/** FX-03: a practice/check question the second-pass answer check couldn't
 *  actually run for (behind tutor_answer_check) is still shown — fails open,
 *  so the student isn't left with nothing — but must say "Not checked yet"
 *  rather than look like every other, actually-confirmed question. Claude is
 *  this file's own small server: start the API with ANTHROPIC_API_KEY=local
 *  ANTHROPIC_BASE_URL=http://127.0.0.1:4556. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const OURS = ['topic_sessions', 'self_learning', 'my_subjects', 'sign_in_options', 'tutor_parent_consent', 'tutor_answer_check'];
const KEYS = [...OURS, 'tutor_spend_guard'];
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];

const claude = createClaudeStandIn();
claude.respond((body) => {
  if (!isStructured(body)) return { content: [text('Hello from the ordinary tutor chat.')] };
  const wants = wantsFields(body);
  // The answer-check pass itself, made to fail (an unreadable reply), so
  // every question it was asked about is kept, marked not checked.
  if (wants.includes('results')) return { content: [text('not valid json')] };
  if (wants.includes('explanation')) {
    return { content: [json({ known: true, explanation: 'A **fraction** is a part of a whole.', examples: [{ question: 'What is 1/4 + 2/4?', steps: 'Add the tops.', answer: '3/4' }] })] };
  }
  const lang = isHindi(body) ? 'hi' : 'en';
  const sum = (n: number) => ({ working: 'x', question: lang === 'hi' ? `${n}. 2/9 + 3/9 कितना होगा?` : `${n}. 2/9 + 3/9 = ?`, options: ['5/9', '5/18', '6/9', '1/9'], correct: 0, explanation: 'The bottoms are the same, so add the tops.' });
  // Exactly PRACTICE.min and CHECK.min questions, so a remake round (for too
  // few usable questions) is never triggered — this spec is only about the
  // answer-check pass itself, not the remake path another spec already covers.
  const practice = [sum(1), sum(2), sum(3)];
  const check = [sum(4)];
  return { content: [json({ ...(wants.includes('practice') ? { practice } : {}), check })] };
});

async function send(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => send(admin, 'put', `admin/feature-flags/${key}`, { enabled });

test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  await send(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  for (const key of OURS) await setSwitch(key, true);
  await setSwitch('tutor_spend_guard', false);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
  await claude.close();
});

test('a question the checker could not confirm says "Not checked yet", in Hindi and English', async ({ page }) => {
  for (const locale of ['en', 'hi'] as const) {
    claude.reset();
    const email = `fx03-${locale}-${Date.now()}@example.com`;
    await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
    const ctx = await request.newContext();
    await send(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale });
    const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
    await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), classLevel: '7' } });
    await page.context().addCookies((await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);

    const topicName = locale === 'hi' ? 'भिन्न जोड़ना' : 'Adding fractions';
    await send(ctx, 'post', 'student/my-subjects/topics', { source: 'TYPED', topics: [{ name: topicName, subject: 'Maths' }] });
    await ctx.dispose();

    await page.goto(`/${locale}/my-subjects`);
    await page.getByRole('link', { name: locale === 'hi' ? `${topicName} सीखें` : `Learn ${topicName}` }).click();
    await expect(page.getByRole('heading', { name: topicName })).toBeVisible();

    await page.getByRole('button', { name: locale === 'hi' ? 'आगे: उदाहरण' : 'Next: examples' }).click();
    await page.getByRole('button', { name: locale === 'hi' ? 'आगे: अभ्यास' : 'Next: practice' }).click();
    await expect(page.getByRole('group')).toHaveCount(3);
    await expect(page.getByText(locale === 'hi' ? 'अभी जाँचा नहीं गया' : 'Not checked yet')).toHaveCount(3);

    for (const group of await page.getByRole('group').all()) await group.getByRole('radio', { name: '5/9', exact: true }).check();
    await page.getByRole('button', { name: locale === 'hi' ? 'जवाब जाँचें' : 'Check my answers' }).click();
    await page.getByRole('button', { name: locale === 'hi' ? 'आगे: जाँच' : 'Next: check' }).click();
    await expect(page.getByRole('group')).toHaveCount(1);
    await expect(page.getByText(locale === 'hi' ? 'अभी जाँचा नहीं गया' : 'Not checked yet')).toBeVisible();
  }
});
