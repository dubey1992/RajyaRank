import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, instituteStudent, disposeSeededStudents, type SeededStudent } from '../support/students';
import { createClaudeStandIn, isStructured, json, text } from '../support/claude-stand-in';

/**
 * AU-03: the shared question bank by topic. Claude is this file's own small
 * server (nothing ever sent out) — start the API with
 * ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556, same
 * stand-in split as AU-02's own spec (a question writer and a checker, told
 * apart by the checker's fixed system-prompt hint). Covers the AU-03 rule's
 * own acceptance: a confirmed question is kept per official topic and
 * reused for a later student on the same topic — fewer writer calls, not a
 * fresh one each time; an institute student can still be served from the
 * bank but their own confirmed questions never enter it; the switch off
 * behaves exactly like AU-01/AU-02 did before this. The other AU rules (AI
 * off, a timeout, the daily limit, a minor without consent) are generic
 * AiTestsService behaviour AU-03 doesn't touch — already covered by
 * student-ai-tests-au01.spec.ts and -au02.spec.ts, not re-proven here. Set
 * SHOTS to a folder to save pictures.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEYS = ['ai_tests', 'my_subjects', 'tutor_parent_consent', 'tutor_spend_guard', 'tutor_answer_check', 'ai_test_question_bank'];
const CHECKER_SYSTEM_HINT = 'check practice questions';
const tag = `au03-${Date.now()}`;

const claude = createClaudeStandIn();
claude.respond((body) => {
  if (!isStructured(body)) return { content: [text('n/a')] };
  if ((body.system as string | undefined)?.includes(CHECKER_SYSTEM_HINT)) {
    const count = (body.messages[0].content as string).split('\n\n').length;
    const results = Array.from({ length: count }, () => ({ ok: true }));
    return { content: [json({ results })] };
  }
  const lines = (body.messages[0].content as string).split('\n').filter((l: string) => l.startsWith('- '));
  const questions = lines.flatMap((l: string) => {
    const m = /^- (.+): (\d+)$/.exec(l)!;
    return Array.from({ length: Number(m[2]) }, (_, i) => ({
      topic: m[1], difficulty: 'EASY', working: '1+1=2', question: `${m[1]} Q${i}-${Math.random().toString(36).slice(2, 8)}`,
      options: ['right', 'wrong', 'also wrong', 'very wrong'], correct: 0, explanation: 'because',
    }));
  });
  return { content: [json({ questions })] };
});
const writerCalls = () => claude.calls.filter((c) => !(c.system as string | undefined)?.includes(CHECKER_SYSTEM_HINT)).length;

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  return ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
}
async function addTopic(me: SeededStudent, name: string) {
  const res = await post(me.ctx, 'post', 'student/my-subjects/topics', { source: 'TYPED', topics: [{ name, subject: 'Maths' }] });
  expect(res.ok(), await res.text()).toBe(true);
  return (await res.json()).data.topics.find((t: { name: string }) => t.name === name).id as string;
}
/** A real RajyaRank-curriculum Topic, same recipe as the AU-03 integration
 *  spec — the chain under it needn't match any student's own class/board,
 *  since the bank is keyed only by topicId. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function officialTopic(name: string): Promise<string> {
  const like = await prisma.course.findFirstOrThrow({ where: { status: 'ACTIVE' } });
  const made = await prisma.course.create({
    data: {
      code: `${tag}-${name}`, titleHi: name, titleEn: name, stateId: like.stateId, examId: like.examId, status: 'ACTIVE',
      subjects: { create: { nameHi: 'गणित', nameEn: 'Maths', chapters: { create: { nameHi: 'अ', nameEn: 'A', topics: { create: { nameHi: `${name} हिंदी`, nameEn: name } } } } } },
    },
    include: { subjects: { include: { chapters: { include: { topics: true } } } } },
  });
  return made.subjects[0].chapters[0].topics[0].id as string;
}
async function linkedTopic(me: SeededStudent, label: string, officialTopicId: string): Promise<string> {
  const customTopicId = await addTopic(me, label);
  await prisma.customTopic.update({ where: { id: customTopicId }, data: { topicId: officialTopicId } });
  return customTopicId;
}
const makeTest = async (page: Page, student: SeededStudent) => {
  await page.context().addCookies(student.cookies);
  await page.goto('/en/my-quizzes/make');
  await page.getByLabel('One topic').check();
  await page.getByRole('button', { name: '10' }).click();
  await page.getByRole('button', { name: 'Make test' }).click();
  await expect(page).toHaveURL(/\/en\/my-quizzes\/[0-9a-f-]+$/, { timeout: 15_000 });
  await expect(page.getByText('Questions (10)')).toBeVisible();
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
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
  for (const key of ['ai_tests', 'my_subjects', 'tutor_parent_consent', 'tutor_answer_check', 'ai_test_question_bank']) await post(admin, 'put', `admin/feature-flags/${key}`, { enabled: true });
  await post(admin, 'put', 'admin/feature-flags/tutor_spend_guard', { enabled: false });
});
test.afterAll(async () => {
  for (const f of before ?? []) await post(admin, 'put', `admin/feature-flags/${f.key}`, { enabled: f.enabled });
  if (signIn === false) await post(admin, 'put', 'admin/feature-flags/sign_in_options', { enabled: false });
  await admin?.dispose();
  await prisma.$disconnect();
  await claude.close();
});
test.beforeEach(() => claude.reset());

test('a confirmed question is kept in the bank and served to a later student on the same official topic, asking Claude for less', async ({ page }) => {
  const topicId = await officialTopic(`Decimals ${tag}`);
  const a = await examAspirantOnFreeDays('en');
  const b = await examAspirantOnFreeDays('en');
  try {
    await linkedTopic(a, 'Decimals', topicId);
    await shot(page, 'au03-wizard-before-first-test');
    await makeTest(page, a);
    expect(writerCalls()).toBe(1);
    await shot(page, 'au03-first-test-made');

    // A second student, a different custom topic of their own but linked to
    // the very same official topic, is served from the bank instead.
    claude.reset();
    await linkedTopic(b, 'Decimals, revision', topicId);
    await makeTest(page, b);
    expect(writerCalls()).toBe(0); // nothing fresh — served entirely from the bank
    await shot(page, 'au03-second-test-from-bank');
  } finally {
    await disposeSeededStudents(a, b);
  }
});

test('an institute student can be served from the bank, but their own confirmed questions never enter it', async ({ page }) => {
  const readTopicId = await officialTopic(`Percentages-read ${tag}`);
  const writeTopicId = await officialTopic(`Percentages-write ${tag}`);
  const seed = await examAspirantOnFreeDays('en');
  const kid = await instituteStudent('en');
  try {
    await linkedTopic(seed, 'Percentages', readTopicId);
    await makeTest(page, seed);
    expect(await prisma.sharedAiQuestion.count({ where: { topicId: readTopicId } })).toBe(10);

    claude.reset();
    await linkedTopic(kid, 'Percentages again', readTopicId);
    await makeTest(page, kid);
    expect(writerCalls()).toBe(0); // read access like any other student

    claude.reset();
    await linkedTopic(kid, 'A topic of their own', writeTopicId);
    await makeTest(page, kid);
    expect(writerCalls()).toBe(1); // nothing to draw yet, so written fresh
    expect(await prisma.sharedAiQuestion.count({ where: { topicId: writeTopicId } })).toBe(0); // ...but never fed back
  } finally {
    await disposeSeededStudents(seed, kid);
  }
});

test('the switch off never draws from or feeds the bank — identical to before AU-03', async ({ page }) => {
  const topicId = await officialTopic(`Switch off ${tag}`);
  await prisma.sharedAiQuestion.create({
    data: { topicId, locale: 'en', difficulty: 'EASY', text: 'Pre-seeded', options: [{ key: 'A', text: 'x' }], correctAnswer: ['A'], fingerprint: `${tag}-preseeded` },
  });
  await post(admin, 'put', 'admin/feature-flags/ai_test_question_bank', { enabled: false });
  const me = await examAspirantOnFreeDays('en');
  try {
    await linkedTopic(me, 'Switch off topic', topicId);
    await makeTest(page, me);
    expect(writerCalls()).toBe(1); // never drew from the bank
    const rows = await prisma.sharedAiQuestion.findMany({ where: { topicId } });
    expect(rows).toHaveLength(1); // nothing fed back in
    expect(rows[0].timesUsed).toBe(0); // and the pre-seeded row was never drawn
  } finally {
    await post(admin, 'put', 'admin/feature-flags/ai_test_question_bank', { enabled: true });
    await disposeSeededStudents(me);
  }
});
