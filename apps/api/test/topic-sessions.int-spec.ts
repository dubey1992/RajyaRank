/**
 * OL-05 — a topic session against a real database: Learn, Examples, Practice,
 * Check, and the re-test after a wrong answer. Claude is mocked.
 *
 * Leaves its own accounts behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { TopicSessionView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AgentQuotaService } from '../src/agent/agent-quota.service';
import { AgentService } from '../src/agent/agent.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';

const prisma = new PrismaClient();
const tag = `ol05-${randomUUID().slice(0, 8)}`;
const on: Record<string, boolean> = {};
const claude = jest.fn();
let app: INestApplication;
let quota: AgentQuotaService;
const DAY = 86_400_000;

const q = (question: string) => ({ working: '1 + 1 = 2', question, options: ['right', 'wrong', 'also wrong', 'very wrong'], correct: 0, explanation: 'Because it is right.' });
const LESSON = { known: true, explanation: 'A fraction is a part of a whole.', examples: [{ question: 'Half of 8?', steps: '8 ÷ 2', answer: '4' }] };
const reply = (value: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(value) }] });
let round = 0;
/** Answers each request with the shape it asks for. */
const tutor = async (body: any) => {
  round += 1;
  const wants = Object.keys(body.output_config.format.schema.properties);
  if (wants.includes('explanation')) return reply(LESSON);
  return reply({ ...(wants.includes('practice') ? { practice: [1, 2, 3, 4].map((n) => q(`Practice ${n}, round ${round}`)) } : {}), check: [1, 2].map((n) => q(`Check ${n}, round ${round}`)) });
};

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie: string) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string, profile: object = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), classLevel: '7', ...profile } });
  return { userId, cookie };
}
type Student = Awaited<ReturnType<typeof student>>;
async function addTopic(me: Student, name = 'Fractions', more: object = {}) {
  const res = await api('post', 'student/my-subjects/topics', me.cookie).send({ source: 'TYPED', topics: [{ name, subject: 'Maths', ...more }] }).expect(201);
  return res.body.data.topics.find((t: { name: string }) => t.name === name).id as string;
}
const open = async (me: Student, body: object): Promise<TopicSessionView> => (await api('post', 'student/topic-sessions', me.cookie).send({ locale: 'en', ...body }).expect(201)).body.data;
const write = (me: Student, id: string, part: string, locale = 'en') => api('post', `student/topic-sessions/${id}/write`, me.cookie).send({ part, locale });
/** Answers every question of a part. The mocked right option always says "right". */
async function answer(me: Student, s: TopicSessionView, part: 'practice' | 'check', pick = 'right'): Promise<TopicSessionView> {
  const answers = Object.fromEntries(s[part]!.questions.map((x) => [x.id, x.options.find((o) => o.text === pick)!.key]));
  return (await api('post', `student/topic-sessions/${s.id}/answers`, me.cookie).send({ part, locale: 'en', answers }).expect(201)).body.data;
}
const questionBank = () => Promise.all([prisma.question.count(), prisma.questionVersion.count()]);

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const [isOn, pausedFor] = [flags.isOn.bind(flags), flags.pausedFor.bind(flags)];
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await pausedFor(viewer)).filter((k) => !on[k])]);
  quota = moduleRef.get(AgentQuotaService);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: claude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  claude.mockReset().mockImplementation(tutor);
  Object.assign(on, { student_tutor: true, sign_in_options: true, my_subjects: true, topic_sessions: true, tutor_parent_consent: true, tutor_spend_guard: false });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

it('learns, practises and passes a topic in one session, for two questions', async () => {
  const me = await student('whole');
  const customTopicId = await addTopic(me);
  const bank = await questionBank();
  const first = await open(me, { customTopicId });
  expect(first).toMatchObject({ title: 'Fractions', subject: 'Maths', mode: 'standard', lesson: null, teaching: null, practice: null, check: null, doneAt: null });
  expect(claude).not.toHaveBeenCalled();

  const taught = (await write(me, first.id, 'lesson').expect(201)).body.data as TopicSessionView;
  expect(taught.teaching).toMatchObject({ explanation: LESSON.explanation, fromLesson: false });
  expect(claude.mock.calls[0]![0].messages[0].content).toContain('Level: Class 7 · CBSE');

  const set = (await write(me, first.id, 'questions').expect(201)).body.data as TopicSessionView;
  expect(set.practice!.questions).toHaveLength(4);
  expect(JSON.stringify(set)).not.toContain('correctKey');
  expect(JSON.stringify(set)).not.toContain('Because it is right');

  const practised = await answer(me, set, 'practice', 'wrong');
  expect(practised.practice!.questions[0]!.result).toMatchObject({ correct: false, explanation: 'Because it is right.' });
  expect(practised.check!.questions[0]!.result).toBeNull();
  expect(practised.doneAt).toBeNull();

  const passed = await answer(me, practised, 'check');
  expect(passed.check!.passed).toBe(true);
  expect(passed.doneAt).not.toBeNull();
  expect(passed.retestAt).toBeNull();
  const saved = (await api('get', 'student/my-subjects', me.cookie)).body.data.topics[0];
  expect(saved.done).toBe(true);

  // Opening it again, or writing it again, asks and charges nothing more.
  await write(me, first.id, 'lesson').expect(201);
  expect((await open(me, { customTopicId })).id).toBe(first.id);
  expect(claude).toHaveBeenCalledTimes(2);
  expect(await quota.usedToday(me.userId)).toBe(2);

  // The student's own practice test, and nothing in the question bank.
  const quiz = await prisma.personalQuiz.findFirstOrThrow({ where: { studentId: me.userId }, include: { questions: true, attempts: true } });
  expect(quiz.title).toBe('Practice: Fractions');
  expect(quiz.questions.every((x) => x.generatedByAi)).toBe(true);
  expect(quiz.attempts[0]).toMatchObject({ score: 0, maxScore: 4 });
  // Opened from My Practice Tests, it shows how that went.
  const { data } = (await api('get', `student/my-quizzes/${quiz.id}`, me.cookie).expect(200)).body;
  expect(data.lastResult).toMatchObject({ score: 0, maxScore: 4 });
  expect(data.lastResult.answers).toHaveLength(4);
  expect(await questionBank()).toEqual(bank);
});

it('a wrong check brings the topic back in 3 days, then at 10', async () => {
  const me = await student('retest');
  const customTopicId = await addTopic(me);
  const { id } = await open(me, { customTopicId });
  const set = (await write(me, id, 'questions')).body.data as TopicSessionView;
  // One question left out: nothing is marked.
  const [one] = set.check!.questions;
  await api('post', `student/topic-sessions/${id}/answers`, me.cookie).send({ part: 'check', locale: 'en', answers: { [one!.id]: 'A' } }).expect(409);

  const failed = await answer(me, set, 'check', 'wrong');
  expect(failed).toMatchObject({ doneAt: null, retestDue: false, check: { passed: false } });
  expect(new Date(failed.retestAt!).getTime() - Date.now()).toBeGreaterThan(2.9 * DAY);
  const revision = async () => (await api('get', 'student/revision', me.cookie).expect(200)).body.data.dueRetests;
  expect(await revision()).toEqual([]);

  // Trying again straight away gives new questions and finishes the topic,
  // but it still comes back: they got it wrong once.
  const again = (await write(me, id, 'check').expect(201)).body.data as TopicSessionView;
  expect(again.check!.questions[0]!.text).not.toBe(set.check!.questions[0]!.text);
  expect(claude.mock.calls.at(-1)![0].messages[0].content).toContain(set.check!.questions[0]!.text);
  const passed = await answer(me, again, 'check');
  expect(passed.doneAt).not.toBeNull();
  expect(passed.retestAt).toBe(failed.retestAt);

  const row = () => prisma.mistakeRetest.findFirstOrThrow({ where: { topicSessionId: id } });
  const wrongAt = (await row()).wrongAt;
  await prisma.mistakeRetest.update({ where: { topicSessionId: id }, data: { nextDueAt: new Date(Date.now() - 1000) } });
  expect(await revision()).toMatchObject([{ stage: 'DAY_3', conceptNames: [{ nameEn: 'Fractions' }], topic: { customTopicId } }]);
  on.topic_sessions = false;
  expect(await revision()).toEqual([]);
  on.topic_sessions = true;
  await answer(me, (await write(me, id, 'check')).body.data, 'check');
  expect(await row()).toMatchObject({ stage: 'DAY_10', nextDueAt: new Date(wrongAt.getTime() + 10 * DAY) });
  await prisma.mistakeRetest.update({ where: { topicSessionId: id }, data: { nextDueAt: new Date(Date.now() - 1000) } });
  await answer(me, (await write(me, id, 'check')).body.data, 'check');
  expect((await row()).stage).toBe('DONE');
});

it('AU-04: with adaptive_mastery on, a wrong check climbs the 1/3/7/14/30-day ladder, and the practice/check prompt follows the mastery level', async () => {
  on.adaptive_mastery = true;
  try {
    const me = await student('mastery');
    const giveBackQuota = () => quota.giveBack(me.userId, new Date());
    const customTopicId = await addTopic(me, 'Decimals');
    const { id } = await open(me, { customTopicId });
    const set = (await write(me, id, 'questions')).body.data as TopicSessionView;
    await giveBackQuota();

    const failed = await answer(me, set, 'check', 'wrong');
    expect(failed).toMatchObject({ doneAt: null, retestDue: false, check: { passed: false } });
    // Reset to the ladder's FIRST stage (1 day), not the legacy DAY_3.
    expect(new Date(failed.retestAt!).getTime() - Date.now()).toBeLessThan(1.1 * DAY);
    expect(new Date(failed.retestAt!).getTime() - Date.now()).toBeGreaterThan(0.9 * DAY);

    // Regenerating right away (still DAY_1, a recent miss) skews the prompt easier.
    await write(me, id, 'check').expect(201);
    await giveBackQuota();
    expect(claude.mock.calls.at(-1)![0].system).toContain('recently got this topic wrong');

    const row = () => prisma.mistakeRetest.findFirstOrThrow({ where: { topicSessionId: id } });
    const revision = async () => (await api('get', 'student/revision', me.cookie).expect(200)).body.data.dueRetests;
    const wrongAt = (await row()).wrongAt;
    const forceDue = () => prisma.mistakeRetest.update({ where: { topicSessionId: id }, data: { nextDueAt: new Date(Date.now() - 1000) } });

    const ladder: { stage: string; days: number }[] = [
      { stage: 'DAY_1', days: 1 },
      { stage: 'DAY_3', days: 3 },
      { stage: 'DAY_7', days: 7 },
      { stage: 'DAY_14', days: 14 },
      { stage: 'DAY_30', days: 30 },
    ];
    for (let i = 0; i < ladder.length; i++) {
      await forceDue();
      expect(await revision()).toMatchObject([{ stage: ladder[i]!.stage }]);
      const resp = await write(me, id, 'check').expect(201);
      await giveBackQuota();
      await answer(me, resp.body.data, 'check');
      const next = ladder[i + 1];
      if (next) expect(await row()).toMatchObject({ stage: next.stage, nextDueAt: new Date(wrongAt.getTime() + next.days * DAY) });
      else expect((await row()).stage).toBe('DONE');
    }

    // Mastered (still DAY_30, one checkpoint shy of DONE): the prompt skews harder.
    // Rewind to right before the final advance to catch that moment's prompt.
    await prisma.mistakeRetest.update({ where: { topicSessionId: id }, data: { stage: 'DAY_30', nextDueAt: new Date(Date.now() - 1000), resolvedAt: null } });
    await write(me, id, 'check').expect(201);
    expect(claude.mock.calls.at(-1)![0].system).toContain('mastered this topic');
  } finally {
    on.adaptive_mastery = false;
  }
});

it('uses RajyaRank’s lesson when the student can open one, at the topic’s own class', async () => {
  const me = await student('lesson', { classLevel: '2' });
  const lesson = await prisma.lesson.findFirstOrThrow({
    where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' }, topic: { deletedAt: null, chapter: { deletedAt: null, subject: { deletedAt: null, course: { orgId: null, status: 'ACTIVE', deletedAt: null } } } } },
    include: { currentVersion: true, topic: true },
  });
  const before = { freePreview: lesson.freePreview };
  // The first lesson of the topic, open to everyone for this test.
  const siblings = await prisma.lesson.findMany({ where: { topicId: lesson.topicId }, select: { id: true, freePreview: true } });
  await prisma.lesson.updateMany({ where: { topicId: lesson.topicId }, data: { freePreview: false } });
  await prisma.lesson.update({ where: { id: lesson.id }, data: { freePreview: true } });
  try {
    const s = await open(me, { topicId: lesson.topicId });
    expect(s.lesson).toMatchObject({ id: lesson.id, title: lesson.currentVersion!.titleEn });
    const taught = (await write(me, s.id, 'lesson').expect(201)).body.data as TopicSessionView;
    expect(taught.teaching!.fromLesson).toBe(true);
    expect(claude.mock.calls[0]![0].messages[0].content).toContain(`RajyaRank lesson: ${lesson.currentVersion!.titleEn}`);
    // Locked again: the same page no longer offers a lesson it can't open.
    await prisma.lesson.update({ where: { id: lesson.id }, data: { freePreview: false } });
    expect((await open(me, { topicId: lesson.topicId })).lesson).toBeNull();
  } finally {
    for (const s of siblings) await prisma.lesson.update({ where: { id: s.id }, data: { freePreview: s.freePreview } });
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).freePreview).toBe(before.freePreview);
  }
});

it('teaches a Class 1 child with very few words and three options', async () => {
  const me = await student('little', { classLevel: '1' });
  const s = await open(me, { customTopicId: await addTopic(me, 'Counting to 20') });
  expect(s.mode).toBe('early');
  await write(me, s.id, 'questions').expect(201);
  expect(claude.mock.calls[0]![0].system).toContain('3 to 7 years old');
  expect(claude.mock.calls[0]![0].system).toContain('"options": 3 different');
});

it('two tabs asking at once pay once', async () => {
  const me = await student('tabs');
  const s = await open(me, { customTopicId: await addTopic(me) });
  claude.mockImplementation(async (body) => { await new Promise((r) => setTimeout(r, 300)); return tutor(body); });
  const both = await Promise.all([write(me, s.id, 'lesson'), write(me, s.id, 'lesson')]);
  expect(both.map((r) => r.body.data?.teaching?.explanation)).toEqual([LESSON.explanation, LESSON.explanation]);
  expect(claude).toHaveBeenCalledTimes(1);
  expect(await quota.usedToday(me.userId)).toBe(1);
});

it.each([
  ['not something to study', reply({ known: false, explanation: '', examples: [] }), /didn’t recognise this topic/],
  ['cut off', { ...reply({}), stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"known":tr' }] }, /couldn’t prepare this/],
  ['a refusal', { ...reply({}), stop_reason: 'refusal', content: [] }, /couldn’t prepare this/],
])('%s: says what to do and gives the question back', async (name, answered, words) => {
  const me = await student(`bad-${name.replace(/\W/g, '')}`);
  const s = await open(me, { customTopicId: await addTopic(me) });
  claude.mockResolvedValue(answered);
  const res = await write(me, s.id, 'lesson').expect(409);
  expect(res.body.error.message).toMatch(words);
  expect(await quota.usedToday(me.userId)).toBe(0);
  // Free to try again straight away.
  claude.mockImplementation(tutor);
  await write(me, s.id, 'lesson').expect(201);
});

it('leaves out questions that can’t be marked', async () => {
  const me = await student('odd');
  const s = await open(me, { customTopicId: await addTopic(me) });
  const bad = [{ ...q('Two the same'), options: ['4', '4', '5'] }, { ...q('No such option'), correct: 9 }];
  claude.mockResolvedValue(reply({ practice: [...bad, q('P1'), q('P2'), q('P3'), q('P1')], check: [...bad, q('P1'), q('C1')] }));
  const set = (await write(me, s.id, 'questions').expect(201)).body.data as TopicSessionView;
  expect(set.check!.questions.map((x) => x.text)).toEqual(['C1']);
  expect(set.practice!.questions.map((x) => x.text)).toEqual(['P1', 'P2', 'P3']);
});

it('a phone number in the topic never reaches Claude, and a cry for help gets the help reply', async () => {
  const me = await student('names');
  const phone = await open(me, { customTopicId: await addTopic(me, 'Fractions 9876543210') });
  expect((await write(me, phone.id, 'lesson').expect(409)).body.error.message).toMatch(/phone number/);
  const crisis = await open(me, { customTopicId: await addTopic(me, 'I want to kill myself') });
  expect((await write(me, crisis.id, 'lesson').expect(409)).body.error.message).toMatch(/14416/);
  expect(claude).not.toHaveBeenCalled();
});

it('belongs to one student, and waits for the parent and the switch', async () => {
  const [mine, other] = [await student('mine'), await student('other')];
  const customTopicId = await addTopic(mine);
  const s = await open(mine, { customTopicId });
  await api('post', 'student/topic-sessions', other.cookie).send({ customTopicId, locale: 'en' }).expect(404);
  await api('get', `student/topic-sessions/${s.id}`, other.cookie).expect(404);
  await write(other, s.id, 'lesson').expect(404);

  const child = await student('child', { isMinor: true, dateOfBirth: new Date('2015-05-04') });
  const theirs = await open(child, { customTopicId: await addTopic(child) });
  expect((await write(child, theirs.id, 'lesson').expect(409)).body.error.code).toBe('PARENT_CONSENT_REQUIRED');
  expect(claude).not.toHaveBeenCalled();

  on.topic_sessions = false;
  await api('post', 'student/topic-sessions', mine.cookie).send({ customTopicId, locale: 'en' }).expect(409);
});
