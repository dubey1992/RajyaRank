import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, disposeSeededStudents, type SeededStudent } from '../support/students';
import { createClaudeStandIn, isStructured, json, text } from '../support/claude-stand-in';

/**
 * AU-02: the second, stronger check. Claude is this file's own small server
 * (nothing ever sent out) — start the API with
 * ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556. The
 * stand-in answers two different calls differently: the question writer
 * (AiTestsService, same as AU-01's own spec) and the checker
 * (AnswerCheckService, told apart by its own fixed system prompt). Covers
 * the AU rule's own acceptance for this stage: a question the checker can't
 * confirm is dropped and replaced by one remake round, so the test is still
 * the size asked for; a checker Claude can't reach keeps every question but
 * shows it as "Not checked yet"; with the switch off, the checker never
 * runs at all — today's behaviour. Set SHOTS to a folder to save pictures.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEYS = ['ai_tests', 'my_subjects', 'tutor_parent_consent', 'tutor_spend_guard', 'tutor_answer_check'];
const CHECKER_SYSTEM_HINT = 'check practice questions';

let writer: 'ok' | 'fails' = 'ok';
let checkerDropsFirst = false;
let checkerDown = false;
const claude = createClaudeStandIn();
claude.respond((body) => {
  if (!isStructured(body)) return { content: [text('n/a')] };
  if ((body.system as string | undefined)?.includes(CHECKER_SYSTEM_HINT)) {
    if (checkerDown) return { status: 500, body: '{"type":"error","error":{"type":"overloaded_error","message":"no"}}' };
    const count = (body.messages[0].content as string).split('\n\n').length;
    const results = Array.from({ length: count }, (_, i) => ({ ok: !(checkerDropsFirst && i === 0) }));
    return { content: [json({ results })] };
  }
  if (writer === 'fails') return { status: 500, body: '{"type":"error","error":{"type":"overloaded_error","message":"no"}}' };
  const lines = (body.messages[0].content as string).split('\n').filter((l: string) => l.startsWith('- '));
  const questions = lines.flatMap((l: string) => {
    const m = /^- (.+): (\d+)$/.exec(l)!;
    // A random suffix on every call, including a remake round's — the
    // original round's "Fractions Q0" text would otherwise collide with a
    // remake round asking for the very same topic and count and get
    // deduped to nothing (usable()'s own seen-text dedupe).
    return Array.from({ length: Number(m[2]) }, (_, i) => ({
      topic: m[1], difficulty: 'EASY', working: '1+1=2', question: `${m[1]} Q${i}-${Math.random().toString(36).slice(2, 8)}`,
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
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
// Force sign_in_options on before signing anyone up — another spec in this
// single-worker e2e run temporarily flips it off for its own test and
// restores it afterwards, same race student-shell-rv01.spec.ts,
// student-menu.spec.ts, student-learn-rv04.spec.ts, student-practice-rv06
// .spec.ts and student-ai-tests-au01.spec.ts already guard against.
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
});
test.afterAll(async () => {
  for (const f of before ?? []) await post(admin, 'put', `admin/feature-flags/${f.key}`, { enabled: f.enabled });
  if (signIn === false) await post(admin, 'put', 'admin/feature-flags/sign_in_options', { enabled: false });
  await admin?.dispose();
  await prisma.$disconnect();
  await claude.close();
});
test.beforeEach(() => {
  writer = 'ok';
  checkerDropsFirst = false;
  checkerDown = false;
  claude.reset();
});

test('with the check off, a test is made exactly as before — the checker never runs', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await post(admin, 'put', 'admin/feature-flags/tutor_answer_check', { enabled: false });
    await addTopic(student, 'Fractions');
    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await page.getByLabel('One topic').check();
    await page.getByRole('button', { name: '10' }).click();
    await page.getByRole('button', { name: 'Make test' }).click();
    await expect(page).toHaveURL(/\/en\/my-quizzes\/[0-9a-f-]+$/, { timeout: 15_000 });
    await expect(page.getByText('Questions (10)')).toBeVisible();
    expect(claude.calls.some((c) => (c.system as string | undefined)?.includes(CHECKER_SYSTEM_HINT))).toBe(false);
  } finally {
    await disposeSeededStudents(student);
  }
});

test('with the check on, a question it can’t confirm is dropped and replaced — the test is still full size', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await post(admin, 'put', 'admin/feature-flags/tutor_answer_check', { enabled: true });
    checkerDropsFirst = true;
    await addTopic(student, 'Fractions');
    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await page.getByLabel('One topic').check();
    await page.getByRole('button', { name: '10' }).click();
    await shot(page, 'au02-wizard-before');
    await page.getByRole('button', { name: 'Make test' }).click();
    await expect(page).toHaveURL(/\/en\/my-quizzes\/[0-9a-f-]+$/, { timeout: 15_000 });
    await expect(page.getByText('Questions (10)')).toBeVisible();
    await shot(page, 'au02-quiz-full-size-after-remake');

    // Every surviving question was confirmed — no "Not checked yet" banner.
    await page.getByRole('button', { name: 'Take test' }).click();
    await expect(page.locator('input[type="radio"]').first()).toBeVisible();
    await expect(page.getByText('Not checked yet')).toHaveCount(0);
  } finally {
    await disposeSeededStudents(student);
  }
});

test('a checker Claude can’t reach keeps every question, shown as “Not checked yet”', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await post(admin, 'put', 'admin/feature-flags/tutor_answer_check', { enabled: true });
    checkerDown = true;
    await addTopic(student, 'Fractions');
    await page.context().addCookies(student.cookies);
    await page.goto('/en/my-quizzes/make');
    await page.getByLabel('One topic').check();
    await page.getByRole('button', { name: '10' }).click();
    await page.getByRole('button', { name: 'Make test' }).click();
    await expect(page).toHaveURL(/\/en\/my-quizzes\/[0-9a-f-]+$/, { timeout: 15_000 });
    await expect(page.getByText('Questions (10)')).toBeVisible();

    await page.getByRole('button', { name: 'Take test' }).click();
    await expect(page.locator('input[type="radio"]').first()).toBeVisible();
    await expect(page.getByText('Not checked yet').first()).toBeVisible();
    await shot(page, 'au02-not-checked-yet');
  } finally {
    await disposeSeededStudents(student);
  }
});
