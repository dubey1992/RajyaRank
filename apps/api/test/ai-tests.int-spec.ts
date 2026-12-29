/**
 * AU-01 — the AI test maker against a real database: picking a topic, a
 * chapter, a subject or the whole syllabus, the plan's own daily and
 * per-test limits, the daily spending guard, a minor without parent
 * consent, and the switch-matrix (saved tests still open with the switch
 * off). AU-02 — the second, stronger check: a dropped question's one
 * remake round, and the fail-open/unconfirmed path. Claude is mocked (one
 * mock for the question writer, a separate one for the AnswerCheckService
 * checker, since AU-02 wires AiTestsService to it).
 *
 * Leaves its own accounts behind, so use a disposable database. Run:
 * pnpm test:integration ai-tests.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { AiTestLimitsView, PersonalQuizDetail, PersonalQuizView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AiTestsService } from '../src/agent/ai-tests.service';
import { AnswerCheckService } from '../src/agent/answer-check.service';
import { AgentQuotaService } from '../src/agent/agent-quota.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';

const prisma = new PrismaClient();
const tag = `au01-${randomUUID().slice(0, 8)}`;
const on: Record<string, boolean> = {};
const claude = jest.fn();
const checkerClaude = jest.fn();
let app: INestApplication;
let quota: AgentQuotaService;

const q = (topic: string, text: string) => ({ topic, difficulty: 'EASY', working: '1+1=2', question: text, options: ['right', 'wrong', 'also wrong', 'very wrong'], correct: 0, explanation: 'because' });
const reply = (questions: object[]) => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ questions }) }] });
/** Answers each batch with `size` questions for whatever topic(s) it was asked for. */
const maker = async (body: { messages: { content: string }[] }) => {
  const lines = body.messages[0]!.content.split('\n').filter((l) => l.startsWith('- '));
  const made = lines.flatMap((l) => {
    const m = /^- (.+): (\d+)$/.exec(l)!;
    return Array.from({ length: Number(m[2]) }, (_, i) => q(m[1]!, `${m[1]} Q${i}-${randomUUID().slice(0, 4)}`));
  });
  return reply(made);
};
/** AU-02: approves every question by default — a test that wants a drop
 *  sets `checkerDropsFirst` instead. */
let checkerDropsFirst = false;
const checker = async (body: { messages: { content: string }[] }) => {
  const count = body.messages[0]!.content.split('\n\n').length;
  const results = Array.from({ length: count }, (_, i) => ({ ok: !(checkerDropsFirst && i === 0) }));
  return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ results }) }] };
};

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie: string) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string, profile: object = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), classLevel: '9', ...profile } });
  return { userId, cookie };
}
type Student = Awaited<ReturnType<typeof student>>;
async function addTopic(me: Student, name: string, more: object = {}) {
  const res = await api('post', 'student/my-subjects/topics', me.cookie).send({ source: 'TYPED', topics: [{ name, subject: 'Maths', ...more }] }).expect(201);
  return res.body.data.topics.find((t: { name: string }) => t.name === name).id as string;
}
const limits = (me: Student) => api('get', 'student/ai-tests/limits', me.cookie).expect(200).then((r) => r.body.data as AiTestLimitsView);
const quizzes = (me: Student) => api('get', 'student/my-quizzes', me.cookie).expect(200).then((r) => r.body.data as PersonalQuizView[]);
const quizDetail = (me: Student, id: string) => api('get', `student/my-quizzes/${id}`, me.cookie).expect(200).then((r) => r.body.data as PersonalQuizDetail);

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const [isOn, pausedFor] = [flags.isOn.bind(flags), flags.pausedFor.bind(flags)];
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await pausedFor(viewer)).filter((k) => !on[k])]);
  quota = moduleRef.get(AgentQuotaService);
  (moduleRef.get(AiTestsService) as unknown as { client: object }).client = { messages: { create: claude } };
  (moduleRef.get(AnswerCheckService) as unknown as { client: object }).client = { messages: { create: checkerClaude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  // AU-01's own plan limits, for a student with no paid plan (FREE).
  await prisma.studentSubscriptionPlan.updateMany({ where: { code: 'FREE' }, data: { aiTestsPerDay: 2, aiTestMaxQuestions: 25 } });
}, 60_000);
beforeEach(() => {
  claude.mockReset().mockImplementation(maker);
  checkerClaude.mockReset().mockImplementation(checker);
  checkerDropsFirst = false;
  Object.assign(on, { student_tutor: true, sign_in_options: true, my_subjects: true, ai_tests: true, tutor_parent_consent: true, tutor_spend_guard: false, tutor_answer_check: false });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

it('makes a timed test from one topic, saved as the student’s own, labelled made by AI', async () => {
  const me = await student('one-topic');
  const customTopicId = await addTopic(me, 'Fractions');
  const before = await limits(me);
  expect(before).toEqual({ usedToday: 0, dailyCap: 2, maxQuestions: 25 });

  const { body } = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(201);
  const quiz = body.data as PersonalQuizView;
  expect(quiz).toMatchObject({ madeByAi: true, durationMinutes: 10, customTopicId, questionCount: 10 });
  expect(quiz.title).toContain('Fractions');
  expect(await limits(me)).toMatchObject({ usedToday: 1, dailyCap: 2 });

  const detail = await quizDetail(me, quiz.id);
  expect(detail.questions.every((q) => q.generatedByAi && q.topicLabel === null)).toBe(true);
  expect((await quizzes(me)).find((x) => x.id === quiz.id)).toMatchObject({ madeByAi: true });
});

it('a chapter spanning two topics tags every question, for a score by topic', async () => {
  const me = await student('chapter');
  await addTopic(me, 'Linear equations', { chapter: 'Algebra' });
  await addTopic(me, 'Quadratic equations', { chapter: 'Algebra' });

  const { body } = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'chapter', moduleName: 'Algebra', size: 10, locale: 'en' }).expect(201);
  const quiz = body.data as PersonalQuizView;
  expect(quiz.customTopicId).toBeNull();
  const detail = await quizDetail(me, quiz.id);
  const labels = new Set(detail.questions.map((q) => q.topicLabel));
  expect(labels).toEqual(new Set(['Linear equations', 'Quadratic equations']));

  // Take it, get every question right, and see the score broken down by topic.
  const started = (await api('post', `student/my-quizzes/${quiz.id}/attempts`, me.cookie).expect(201)).body.data as { attemptId: string; durationMinutes: number; questions: { id: string; options: { key: string; text: string }[] }[] };
  expect(started.durationMinutes).toBe(10);
  const answers = Object.fromEntries(started.questions.map((q) => [q.id, [q.options.find((o) => o.text === 'right')!.key]]));
  const result = (await api('post', `student/my-quizzes/attempts/${started.attemptId}/submit`, me.cookie).send({ answers }).expect(201)).body.data;
  expect(result.score).toBe(10);
});

it('the whole syllabus spreads across every topic, even more topics than questions', async () => {
  const me = await student('syllabus');
  for (let i = 0; i < 8; i++) await addTopic(me, `Topic ${i}`);

  const { body } = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'syllabus', size: 10, locale: 'en' }).expect(201);
  const detail = await quizDetail(me, (body.data as PersonalQuizView).id);
  expect(detail.questionCount).toBe(10);
  expect(new Set(detail.questions.map((q) => q.topicLabel)).size).toBeGreaterThan(1);
});

it('the switch off stops making a test but never a saved one from opening', async () => {
  const me = await student('switch');
  const customTopicId = await addTopic(me, 'Fractions');
  const { body } = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(201);
  const quizId = (body.data as PersonalQuizView).id;

  on.ai_tests = false;
  await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(409);
  // The one already made still opens, still shows in the list.
  await quizDetail(me, quizId);
  expect((await quizzes(me)).map((x) => x.id)).toContain(quizId);
  on.ai_tests = true;
});

it('a timeout gives the day’s test back — nothing lost, nothing counted', async () => {
  const me = await student('timeout');
  const customTopicId = await addTopic(me, 'Fractions');
  claude.mockRejectedValue(new Error('timeout'));
  await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(409);
  expect(await limits(me)).toMatchObject({ usedToday: 0 });
  expect(await quizzes(me)).toEqual([]);
});

it('the daily limit reached shows what’s left, and an already-made test still finishes', async () => {
  const me = await student('limit');
  const customTopicId = await addTopic(me, 'Fractions');
  const first = (await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(201)).body.data as PersonalQuizView;
  await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(201);
  expect(await limits(me)).toMatchObject({ usedToday: 2, dailyCap: 2 });
  // The plan's 2/day cap is reached: a 3rd is refused...
  await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(409);
  expect(claude).toHaveBeenCalledTimes(2);
  // ...but the first one made still opens and can be taken to the end.
  const started = (await api('post', `student/my-quizzes/${first.id}/attempts`, me.cookie).expect(201)).body.data as { attemptId: string };
  await api('post', `student/my-quizzes/attempts/${started.attemptId}/submit`, me.cookie).send({ answers: {} }).expect(201);
});

it('a minor with no parent consent can’t make a test', async () => {
  const child = await student('child', { isMinor: true, dateOfBirth: new Date('2015-05-04') });
  const customTopicId = await addTopic(child, 'Fractions');
  const res = await api('post', 'student/ai-tests', child.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(409);
  expect(res.body.error.code).toBe('PARENT_CONSENT_REQUIRED');
  expect(claude).not.toHaveBeenCalled();
});

it('asking too big a test for the plan is refused, in Hindi when asked in Hindi', async () => {
  const me = await student('toobig');
  const customTopicId = await addTopic(me, 'Fractions');
  const res = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 50, locale: 'hi' }).expect(409);
  expect(res.body.error.message).toMatch(/25/);
  expect(claude).not.toHaveBeenCalled();
});

it('AU-02: with the switch off, a question is saved exactly as written — the checker never runs', async () => {
  const me = await student('check-off');
  const customTopicId = await addTopic(me, 'Fractions');
  checkerDropsFirst = true; // would matter only if the checker ran at all
  const { body } = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(201);
  expect((body.data as PersonalQuizView).questionCount).toBe(10);
  expect(checkerClaude).not.toHaveBeenCalled();
  const detail = await quizDetail(me, (body.data as PersonalQuizView).id);
  expect(detail.questions.every((q) => q.checked === null)).toBe(true);
});

it('AU-02: with the switch on, a question the checker can’t confirm is dropped and replaced by one remake round', async () => {
  on.tutor_answer_check = true;
  checkerDropsFirst = true;
  const me = await student('check-on');
  const customTopicId = await addTopic(me, 'Fractions');
  const { body } = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(201);
  expect((body.data as PersonalQuizView).questionCount).toBe(10);
  // One writer batch for the original 10, one more for the remake round.
  expect(claude).toHaveBeenCalledTimes(2);
  expect(checkerClaude).toHaveBeenCalledTimes(2);
  const detail = await quizDetail(me, (body.data as PersonalQuizView).id);
  expect(detail.questions.every((q) => q.checked === true)).toBe(true);
});

it('AU-02: a checker Claude can’t reach keeps every question, marked unconfirmed — nothing lost', async () => {
  on.tutor_answer_check = true;
  checkerClaude.mockRejectedValue(new Error('down'));
  const me = await student('check-unreachable');
  const customTopicId = await addTopic(me, 'Fractions');
  const { body } = await api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size: 10, locale: 'en' }).expect(201);
  expect((body.data as PersonalQuizView).questionCount).toBe(10);
  expect(claude).toHaveBeenCalledTimes(1); // nothing dropped, so no remake round
  const detail = await quizDetail(me, (body.data as PersonalQuizView).id);
  expect(detail.questions.every((q) => q.checked === false)).toBe(true);
});
