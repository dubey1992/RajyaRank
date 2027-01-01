/**
 * OL shared-content reuse (shared_topic_lessons) — against a real database:
 * a second student on the same official topic (no lesson involved) reuses
 * the first student's Learn/Examples and checked Practice/Check questions
 * with zero Claude calls, a different locale or level is never matched, an
 * institute student can still read the shared store but never writes to it
 * (same exclusion as AU-03's shared question bank), and the switch off
 * behaves exactly like before this change (see topic-sessions.int-spec.ts
 * for the rest of a topic session's own behaviour, unaffected by this).
 *
 * Leaves its own accounts behind, so use a disposable database. Run:
 * pnpm test:integration shared-topic-content.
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
import { AgentService } from '../src/agent/agent.service';
import { AnswerCheckService } from '../src/agent/answer-check.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { institute, signInStaff } from './staff-fixture';

const prisma = new PrismaClient();
// Letters only: it goes into topic names, and a name with six digits in a row is refused.
const tag = `ol-shared-${randomUUID().slice(0, 8).replace(/\d/g, (d) => 'ghijklmnop'[Number(d)]!)}`;
const on: Record<string, boolean> = {};
const claude = jest.fn();
const checkerClaude = jest.fn();
let app: INestApplication;

const q = (question: string) => ({ working: '1 + 1 = 2', question, options: ['right', 'wrong', 'also wrong', 'very wrong'], correct: 0, explanation: 'Because it is right.' });
const reply = (value: unknown) => ({ stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(value) }] });
let round = 0;
const tutor = async (body: { output_config: { format: { schema: { properties: object } } } }) => {
  round += 1;
  const wants = Object.keys(body.output_config.format.schema.properties);
  if (wants.includes('explanation')) return reply({ known: true, explanation: `A fresh explanation, round ${round}`, examples: [{ question: 'Half of 8?', steps: '8 \u00f7 2', answer: '4' }] });
  return reply({ ...(wants.includes('practice') ? { practice: [1, 2, 3, 4].map((n) => q(`Practice ${n}, round ${round}`)) } : {}), check: [1, 2].map((n) => q(`Check ${n}, round ${round}`)) });
};
/** Confirms every question in the batch — same recipe as AU-03's own
 *  int-spec checker mock. */
const checker = async (body: { messages: { content: string }[] }) => {
  const count = body.messages[0]!.content.split('\n\n').length;
  return { stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ results: Array.from({ length: count }, () => ({ ok: true })) }) }] };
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
/** A real RajyaRank-curriculum Topic — same recipe as AU-03's own
 *  int-spec helper of the same name, independent of any student's profile. */
async function officialTopic(name: string): Promise<string> {
  const like = await prisma.course.findFirstOrThrow({ where: { status: 'ACTIVE' } });
  const made = await prisma.course.create({
    data: {
      code: `${tag}-${name}`, titleHi: name, titleEn: name, stateId: like.stateId, examId: like.examId, status: 'ACTIVE',
      subjects: { create: { nameHi: 'गणित', nameEn: 'Maths', chapters: { create: { nameHi: 'अ', nameEn: 'A', topics: { create: { nameHi: `${name} हिंदी`, nameEn: name } } } } } },
    },
    include: { subjects: { include: { chapters: { include: { topics: true } } } } },
  });
  return made.subjects[0]!.chapters[0]!.topics[0]!.id;
}
const open = async (me: Student, topicId: string, locale = 'en'): Promise<TopicSessionView> => (await api('post', 'student/topic-sessions', me.cookie).send({ topicId, locale }).expect(201)).body.data;
const write = (me: Student, id: string, part: string, locale = 'en') => api('post', `student/topic-sessions/${id}/write`, me.cookie).send({ part, locale }).expect(201).then((r) => r.body.data as TopicSessionView);
async function answer(me: Student, s: TopicSessionView, part: 'practice' | 'check', locale = 'en'): Promise<TopicSessionView> {
  const answers = Object.fromEntries(s[part]!.questions.map((x) => [x.id, x.options.find((o) => o.text === 'right')!.key]));
  return (await api('post', `student/topic-sessions/${s.id}/answers`, me.cookie).send({ part, locale, answers }).expect(201)).body.data;
}

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const [isOn, pausedFor] = [flags.isOn.bind(flags), flags.pausedFor.bind(flags)];
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await pausedFor(viewer)).filter((k) => !on[k])]);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: claude } };
  (moduleRef.get(AnswerCheckService) as unknown as { client: object }).client = { messages: { create: checkerClaude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  claude.mockReset().mockImplementation(tutor);
  checkerClaude.mockReset().mockImplementation(checker);
  Object.assign(on, { student_tutor: true, sign_in_options: true, my_subjects: true, topic_sessions: true, tutor_parent_consent: true, tutor_spend_guard: false, tutor_answer_check: true, shared_topic_lessons: true });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

it('a second student on the same official topic reuses the Learn/Examples content with no Claude call, and still spends a question', async () => {
  const topicId = await officialTopic(`Fractions ${tag}`);
  const a = await student('lesson-a');
  const sessionA = await open(a, topicId);
  const taughtA = await write(a, sessionA.id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1);

  claude.mockClear();
  const b = await student('lesson-b');
  const sessionB = await open(b, topicId);
  const taughtB = await write(b, sessionB.id, 'lesson');
  expect(claude).not.toHaveBeenCalled();
  expect(taughtB.teaching!.explanation).toBe(taughtA.teaching!.explanation);

  const row = await prisma.sharedTopicLesson.findFirstOrThrow({ where: { topicId } });
  expect(row.timesUsed).toBe(1); // used once by b; a's own write only created it
});

it('a different language is never matched — each writes and shares its own', async () => {
  const topicId = await officialTopic(`Bilingual ${tag}`);
  const a = await student('lang-a');
  await write(a, (await open(a, topicId, 'en')).id, 'lesson', 'en');
  expect(claude).toHaveBeenCalledTimes(1);
  claude.mockClear();
  const b = await student('lang-b');
  await write(b, (await open(b, topicId, 'hi')).id, 'lesson', 'hi');
  expect(claude).toHaveBeenCalledTimes(1); // Hindi has nothing shared yet
  expect(await prisma.sharedTopicLesson.count({ where: { topicId } })).toBe(2);
});

it('a different school level is never matched', async () => {
  const topicId = await officialTopic(`Levelled ${tag}`);
  const a = await student('level-a', { classLevel: '7' });
  await write(a, (await open(a, topicId)).id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1);
  claude.mockClear();
  const b = await student('level-b', { classLevel: '10' });
  await write(b, (await open(b, topicId)).id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1); // a different level, not shared
});

it('checked practice+check questions are reused for a second student with no Claude call', async () => {
  const topicId = await officialTopic(`Questions ${tag}`);
  const a = await student('questions-a');
  const setA = await write(a, (await open(a, topicId)).id, 'questions');
  expect(claude).toHaveBeenCalledTimes(1); // the checker (mocked separately) confirms every question, so no remake round is needed
  expect(checkerClaude).toHaveBeenCalled();

  claude.mockClear();
  const b = await student('questions-b');
  const setB = await write(b, (await open(b, topicId)).id, 'questions');
  expect(claude).not.toHaveBeenCalled();
  expect(setB.practice!.questions.map((x) => x.text)).toEqual(setA.practice!.questions.map((x) => x.text));
  expect(setB.check!.questions.map((x) => x.text)).toEqual(setA.check!.questions.map((x) => x.text));
  // Each student's own copy, never the same row id (own PersonalQuiz question).
  expect(setB.practice!.questions[0]!.id).not.toBe(setA.practice!.questions[0]!.id);
});

it('an institute student can still read the shared store, but their own session is never written to it', async () => {
  const readTopicId = await officialTopic(`Institute-read ${tag}`);
  const writeTopicId = await officialTopic(`Institute-write ${tag}`);
  const seed = await student('institute-seed');
  const seedTaught = await write(seed, (await open(seed, readTopicId)).id, 'lesson');
  expect(await prisma.sharedTopicLesson.count({ where: { topicId: readTopicId } })).toBe(1);

  const org = await institute(prisma, `${tag}-org`);
  const kid = await student('institute-kid');
  await prisma.user.update({ where: { id: kid.userId }, data: { orgId: org.id } });

  claude.mockClear();
  const readTaught = await write(kid, (await open(kid, readTopicId)).id, 'lesson');
  expect(claude).not.toHaveBeenCalled(); // served from the shared store like anyone else
  expect(readTaught.teaching!.explanation).toBe(seedTaught.teaching!.explanation);

  const writeTaught = await write(kid, (await open(kid, writeTopicId)).id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1); // nothing shared yet, written fresh
  expect(writeTaught.teaching).toBeTruthy();
  expect(await prisma.sharedTopicLesson.count({ where: { topicId: writeTopicId } })).toBe(0); // ...but never fed back
});

it('the switch off never reads or writes the shared store — identical to before this change', async () => {
  on.shared_topic_lessons = false;
  const topicId = await officialTopic(`Switch off ${tag}`);
  const a = await student('switch-off-a');
  await write(a, (await open(a, topicId)).id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1);
  expect(await prisma.sharedTopicLesson.count({ where: { topicId } })).toBe(0);

  claude.mockClear();
  const b = await student('switch-off-b');
  await write(b, (await open(b, topicId)).id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1); // never reused, even though a's session exists
});

it("no cross-student answer leakage: a shared question set never carries another student's given/answered state", async () => {
  const topicId = await officialTopic(`No-leak ${tag}`);
  const a = await student('leak-a');
  const setA = await write(a, (await open(a, topicId)).id, 'questions');
  await answer(a, setA, 'practice');
  await answer(a, setA, 'check');

  claude.mockClear();
  const b = await student('leak-b');
  const setB = await write(b, (await open(b, topicId)).id, 'questions');
  expect(claude).not.toHaveBeenCalled();
  expect(setB.practice!.questions.every((x) => x.result === null)).toBe(true);
  expect(setB.check!.questions.every((x) => x.result === null)).toBe(true);
});

it('a My subjects topic linked to an official one (customTopic.topicId) shares, and is built from the official topic\u2019s own title/subject, never the student\u2019s typed text', async () => {
  const topicId = await officialTopic(`Linked ${tag}`);
  const a = await student('linked-a');
  const customA = await prisma.customTopic.create({ data: { studentId: a.userId, name: 'My Own Weird Name', subject: 'My Own Weird Subject', topicId, source: 'TYPED' } });
  const sessionA = (await api('post', 'student/topic-sessions', a.cookie).send({ customTopicId: customA.id, locale: 'en' }).expect(201)).body.data as TopicSessionView;
  const taughtA = await write(a, sessionA.id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1);
  const sentPrompt = claude.mock.calls[0]![0].messages[0].content as string;
  expect(sentPrompt).toContain(`Topic: Linked ${tag}`); // the official topic's own name
  expect(sentPrompt).toContain('Subject: Maths'); // the official subject
  expect(sentPrompt).not.toContain('My Own Weird'); // never the student's own typed text

  claude.mockClear();
  const b = await student('linked-b');
  const sessionB = await open(b, topicId); // the same official topic, opened directly
  const taughtB = await write(b, sessionB.id, 'lesson');
  expect(claude).not.toHaveBeenCalled(); // shared with a session opened through the customTopic link
  expect(taughtB.teaching!.explanation).toBe(taughtA.teaching!.explanation);
  expect(await prisma.sharedTopicLesson.count({ where: { topicId } })).toBe(1);
});

it('an unlinked custom topic (no official topicId) is still never shared, even with the exact same typed name as another student', async () => {
  const name = `Unlinked ${tag}`;
  const a = await student('unlinked-a');
  const customA = await prisma.customTopic.create({ data: { studentId: a.userId, name, subject: 'Maths', topicId: null, source: 'TYPED' } });
  const sessionA = (await api('post', 'student/topic-sessions', a.cookie).send({ customTopicId: customA.id, locale: 'en' }).expect(201)).body.data as TopicSessionView;
  await write(a, sessionA.id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1);

  claude.mockClear();
  const b = await student('unlinked-b');
  const customB = await prisma.customTopic.create({ data: { studentId: b.userId, name, subject: 'Maths', topicId: null, source: 'TYPED' } });
  const sessionB = (await api('post', 'student/topic-sessions', b.cookie).send({ customTopicId: customB.id, locale: 'en' }).expect(201)).body.data as TopicSessionView;
  await write(b, sessionB.id, 'lesson');
  expect(claude).toHaveBeenCalledTimes(1); // never reused — unlinked custom topics never enter or read the shared store
});

it('expired rows never count toward the shared-set limit of 3, so sharing can resume after 180 days', async () => {
  const topicId = await officialTopic(`Crowded ${tag}`);
  const seed = await student('crowd-seed');
  await write(seed, (await open(seed, topicId)).id, 'questions');
  const real = await prisma.sharedTopicQuestionSet.findFirstOrThrow({ where: { topicId, kind: 'check' } });

  // 3 rows already matching this exact key+kind, all expired — "full" by a
  // naive raw count, but none of them current.
  const stale = {
    topicId: real.topicId, locale: real.locale, ageMode: real.ageMode, level: real.level, lessonId: real.lessonId,
    promptVersion: real.promptVersion, kind: real.kind, lessonHash: real.lessonHash, questions: real.questions as unknown as object,
    createdAt: new Date(Date.now() - 200 * 86_400_000), timesUsed: 0,
  };
  await prisma.sharedTopicQuestionSet.update({ where: { id: real.id }, data: { createdAt: stale.createdAt } });
  await prisma.sharedTopicQuestionSet.create({ data: stale });
  await prisma.sharedTopicQuestionSet.create({ data: stale });
  expect(await prisma.sharedTopicQuestionSet.count({ where: { topicId, kind: 'check' } })).toBe(3);

  claude.mockClear();
  const a = await student('crowd-a');
  await write(a, (await open(a, topicId)).id, 'questions');
  expect(claude).toHaveBeenCalledTimes(1); // nothing current to reuse, written fresh rather than blocked
  expect(await prisma.sharedTopicQuestionSet.count({ where: { topicId, kind: 'check' } })).toBe(1); // the 3 stale rows were cleaned up; one current row remains
});

it("the admin moderation list shows each row's own topic name and subject (bilingual), not just its raw topicId", async () => {
  const name = `Named ${tag}`;
  const topicId = await officialTopic(name);
  const a = await student('named-a');
  await write(a, (await open(a, topicId)).id, 'lesson');
  await write(a, (await open(a, topicId)).id, 'questions');

  const staff = await signInStaff(app, prisma, `${tag}-sa@example.com`, 'SUPER_ADMIN', null);
  const expectedTopic = { nameHi: `${name} हिंदी`, nameEn: name, subjectHi: 'गणित', subjectEn: 'Maths', classLevel: null };

  const lessons = (await staff.call('get', 'admin/shared-topic-content/lessons').expect(200)).body.data as { topicId: string; topic: unknown }[];
  expect(lessons.find((l) => l.topicId === topicId)?.topic).toEqual(expectedTopic);

  const sets = (await staff.call('get', 'admin/shared-topic-content/question-sets').expect(200)).body.data as { topicId: string; topic: unknown }[];
  expect(sets.find((s) => s.topicId === topicId)?.topic).toEqual(expectedTopic);
});
