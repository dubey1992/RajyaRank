import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, minorWithoutParentConsent, disposeSeededStudents, type SeededStudent } from '../support/students';
import { createClaudeStandIn, isStructured, json, text } from '../support/claude-stand-in';

/**
 * AU-01: the AI test maker. Claude is this file's own small server (nothing
 * ever sent out) — start the API with
 * ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556.
 * Covers the AU rule's required e2e scenarios: AI off (clear message, saved
 * tests still open), Claude failing mid-test (nothing lost, nothing
 * counted), the daily limit reached (what's left shown, an already-made
 * test still finishes), and a minor without parent consent. Set SHOTS to a
 * folder to save before/after pictures.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEYS = ['ai_tests', 'my_subjects', 'tutor_parent_consent', 'tutor_spend_guard'];

let writer: 'ok' | 'fails' = 'ok';
const claude = createClaudeStandIn();
claude.respond((body) => {
  if (!isStructured(body)) return { content: [text('n/a')] };
  if (writer === 'fails') return { status: 500, body: '{"type":"error","error":{"type":"overloaded_error","message":"no"}}' };
  const lines = (body.messages[0].content as string).split('\n').filter((l: string) => l.startsWith('- '));
  const questions = lines.flatMap((l: string) => {
    const m = /^- (.+): (\d+)$/.exec(l)!;
    return Array.from({ length: Number(m[2]) }, (_, i) => ({
      topic: m[1], difficulty: 'EASY', working: '1+1=2', question: `${m[1]} Q${i}`,
      options: ['right', 'wrong', 'also wrong', 'very wrong'], correct: 0, explanation: 'because',
    }));
  });
  return { content: [json({ questions })] };
});

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  return ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
}
async function addTopic(me: SeededStudent, name: string, more: object = {}) {
  const res = await post(me.ctx, 'post', 'student/my-subjects/topics', { source: 'TYPED', topics: [{ name, subject: 'Maths', ...more }] });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()).data.topics.find((t: { name: string }) => t.name === name).id as string;
}
const limitsOf = async (me: SeededStudent) => {
  const res = await me.ctx.get(`${API}/api/v1/student/ai-tests/limits`);
  return (await res.json()).data as { usedToday: number; dailyCap: number | null; maxQuestions: number };
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let freePlan: { id: string; aiTestsPerDay: number | null; aiTestMaxQuestions: number | null };
// Force sign_in_options on before signing anyone up — another spec in this
// single-worker e2e run temporarily flips it off for its own test and
// restores it afterwards, same race student-shell-rv01.spec.ts,
// student-menu.spec.ts, student-learn-rv04.spec.ts and
// student-practice-rv06.spec.ts already guard against.
let signIn: boolean | undefined;

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, viewport: { width: 1280, height: 1000 } });

test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok(), await login.text()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  before = flags.filter((f) => KEYS.includes(f.key));
  signIn = flags.find((f) => f.key === 'sign_in_options')?.enabled;
  if (!signIn) await post(admin, 'put', 'admin/feature-flags/sign_in_options', { enabled: true });
  for (const key of ['ai_tests', 'my_subjects', 'tutor_parent_consent']) await post(admin, 'put', `admin/feature-flags/${key}`, { enabled: true });
  await post(admin, 'put', 'admin/feature-flags/tutor_spend_guard', { enabled: false });
  freePlan = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'FREE' }, select: { id: true, aiTestsPerDay: true, aiTestMaxQuestions: true } });
});
test.afterAll(async () => {
  for (const f of before ?? []) await post(admin, 'put', `admin/feature-flags/${f.key}`, { enabled: f.enabled });
  if (signIn === false) await post(admin, 'put', 'admin/feature-flags/sign_in_options', { enabled: false });
  await prisma.studentSubscriptionPlan.update({ where: { id: freePlan.id }, data: { aiTestsPerDay: freePlan.aiTestsPerDay, aiTestMaxQuestions: freePlan.aiTestMaxQuestions } });
  await admin?.dispose();
  await prisma.$disconnect();
  await claude.close();
});
test.beforeEach(() => {
  writer = 'ok';
  claude.reset();
});

test('makes a timed single-topic test from the wizard, saved as the student’s own', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await addTopic(student, 'Fractions');
    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await expect(page.getByRole('heading', { name: 'Make a test' })).toBeVisible();
    await page.getByLabel('One topic').check();
    await page.getByRole('button', { name: '10' }).click();
    await shot(page, 'au01-wizard-before');
    await page.getByRole('button', { name: 'Make test' }).click();
    await expect(page).toHaveURL(/\/en\/my-quizzes\/[0-9a-f-]+$/, { timeout: 15_000 });
    await expect(page.getByText('Made by RajyaRank AI')).toBeVisible();
    await expect(page.getByText('Questions (10)')).toBeVisible();
    await shot(page, 'au01-quiz-made');
  } finally {
    await disposeSeededStudents(student);
  }
});

test('the switch off stops making a new test, with a clear message — a saved one still opens', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    const topicId = await addTopic(student, 'Fractions');
    const made = await post(student.ctx, 'post', 'student/ai-tests', { scope: 'topic', customTopicId: topicId, size: 10, locale: 'en' });
    expect(made.ok(), await made.text()).toBe(true);
    const quizId = ((await made.json()).data as { id: string }).id;

    await post(admin, 'put', 'admin/feature-flags/ai_tests', { enabled: false });
    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await expect(page.getByRole('heading', { name: 'AI test maker is paused right now' })).toBeVisible();
    await expect(page.getByText('Your earlier work is safe.')).toBeVisible();
    await shot(page, 'au01-switch-off');

    await page.goto(`/en/my-quizzes/${quizId}`);
    await expect(page.getByText('Made by RajyaRank AI')).toBeVisible();
    await expect(page.getByText('Questions (10)')).toBeVisible();
  } finally {
    await post(admin, 'put', 'admin/feature-flags/ai_tests', { enabled: true });
    await disposeSeededStudents(student);
  }
});

test('Claude failing mid-test loses nothing and counts nothing against the day', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await addTopic(student, 'Fractions');
    writer = 'fails';
    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await page.getByLabel('One topic').check();
    await page.getByRole('button', { name: 'Make test' }).click();
    await expect(page.getByText('The AI test maker is busy, try again in a minute. It wasn’t counted against today’s tests.')).toBeVisible();
    await shot(page, 'au01-claude-fails');

    expect(await limitsOf(student)).toMatchObject({ usedToday: 0 });
    const list = await student.ctx.get(`${API}/api/v1/student/my-quizzes`);
    expect(((await list.json()).data as unknown[]).length).toBe(0);
  } finally {
    await disposeSeededStudents(student);
  }
});

test('the daily limit reached shows what’s left; an already-made test still finishes', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await prisma.studentSubscriptionPlan.update({ where: { id: freePlan.id }, data: { aiTestsPerDay: 1 } });
    const topicId = await addTopic(student, 'Fractions');
    const made = await post(student.ctx, 'post', 'student/ai-tests', { scope: 'topic', customTopicId: topicId, size: 10, locale: 'en' });
    expect(made.ok(), await made.text()).toBe(true);
    const quizId = ((await made.json()).data as { id: string }).id;

    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await expect(page.getByText('0 of 1 tests left today')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Make test' })).toBeDisabled();
    await shot(page, 'au01-limit-reached');

    // The one already made still finishes, limit or not.
    await page.goto(`/en/my-quizzes/${quizId}`);
    await page.getByRole('button', { name: 'Take test' }).click();
    await expect(page.locator('input[type="radio"]').first()).toBeVisible();
    for (const radio of await page.locator('input[type="radio"]').all()) {
      const label = await radio.locator('xpath=..').innerText();
      if (label.includes('right')) await radio.check();
    }
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByText('Your score')).toBeVisible();
    await expect(page.getByText('10/10')).toBeVisible();
    await shot(page, 'au01-limit-finished-attempt');
  } finally {
    await prisma.studentSubscriptionPlan.update({ where: { id: freePlan.id }, data: { aiTestsPerDay: freePlan.aiTestsPerDay } });
    await disposeSeededStudents(student);
  }
});

test('a minor with no parent consent can’t make a test', async ({ page }) => {
  const student = await minorWithoutParentConsent('en');
  try {
    await addTopic(student, 'Fractions');
    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await page.getByLabel('One topic').check();
    await page.getByRole('button', { name: 'Make test' }).click();
    await expect(page.getByText('A parent needs to agree first. Open RajyaRank AI Tutor on rajyarank.com and enter your parent’s email.')).toBeVisible();
    await shot(page, 'au01-minor-consent');
    expect(claude.calls.some((c) => isStructured(c))).toBe(false);
  } finally {
    await disposeSeededStudents(student);
  }
});
