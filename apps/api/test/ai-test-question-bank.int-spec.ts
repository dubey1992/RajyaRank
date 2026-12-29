/**
 * AU-03 — the shared question bank by topic, against a real database: a
 * confirmed question lands in the bank only for an independent student on a
 * topic linked to RajyaRank's own curriculum, a later student on the same
 * official topic draws it back (asking Claude for less), an institute
 * student can still be served from the bank but never feeds it, a topic
 * with no official link never touches the bank either way, and the switch
 * off behaves exactly like AU-01/AU-02 did before this. Claude is mocked,
 * same split as ai-tests.int-spec.ts (one mock for the question writer, one
 * for the AU-02 checker).
 *
 * Leaves its own accounts behind, so use a disposable database. Run:
 * pnpm test:integration ai-test-question-bank.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { PersonalQuizView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AiTestsService } from '../src/agent/ai-tests.service';
import { AnswerCheckService } from '../src/agent/answer-check.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { institute } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `au03-${randomUUID().slice(0, 8)}`;
const on: Record<string, boolean> = {};
const claude = jest.fn();
const checkerClaude = jest.fn();
let app: INestApplication;

const q = (topic: string, text: string) => ({ topic, difficulty: 'EASY', working: '1+1=2', question: text, options: ['right', 'wrong', 'also wrong', 'very wrong'], correct: 0, explanation: 'because' });
const reply = (questions: object[]) => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ questions }) }] });
/** Answers each batch with `size` questions for whatever topic(s) it was asked for — same recipe as ai-tests.int-spec.ts. */
const maker = async (body: { messages: { content: string }[] }) => {
  const lines = body.messages[0]!.content.split('\n').filter((l) => l.startsWith('- '));
  const made = lines.flatMap((l) => {
    const m = /^- (.+): (\d+)$/.exec(l)!;
    return Array.from({ length: Number(m[2]) }, (_, i) => q(m[1]!, `${m[1]} Q${i}-${randomUUID().slice(0, 4)}`));
  });
  return reply(made);
};
const checker = async (body: { messages: { content: string }[] }) => {
  const count = body.messages[0]!.content.split('\n\n').length;
  const results = Array.from({ length: count }, () => ({ ok: true }));
  return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ results }) }] };
};

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie: string) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), classLevel: '9' } });
  return { userId, cookie };
}
type Student = Awaited<ReturnType<typeof student>>;
async function addTopic(me: Student, name: string) {
  const res = await api('post', 'student/my-subjects/topics', me.cookie).send({ source: 'TYPED', topics: [{ name, subject: 'Maths' }] }).expect(201);
  return res.body.data.topics.find((t: { name: string }) => t.name === name).id as string;
}
/** A real RajyaRank-curriculum Topic, independent of any student's own class
 *  or board — AU-03 only keys the bank by topicId, so the chain under it
 *  need not match any particular student's profile. */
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
/** A custom topic linked to a real official Topic directly, rather than
 *  depending on topicMatcher()'s fuzzy name match succeeding. */
async function linkedTopic(me: Student, label: string, officialTopicId: string): Promise<string> {
  const customTopicId = await addTopic(me, label);
  await prisma.customTopic.update({ where: { id: customTopicId }, data: { topicId: officialTopicId } });
  return customTopicId;
}
const generate = (me: Student, customTopicId: string, size = 10) =>
  api('post', 'student/ai-tests', me.cookie).send({ scope: 'topic', customTopicId, size, locale: 'en' }).expect(201).then((r) => r.body.data as PersonalQuizView);
const bankRows = (topicId: string) => prisma.sharedAiQuestion.findMany({ where: { topicId } });

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const [isOn, pausedFor] = [flags.isOn.bind(flags), flags.pausedFor.bind(flags)];
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await pausedFor(viewer)).filter((k) => !on[k])]);
  (moduleRef.get(AiTestsService) as unknown as { client: object }).client = { messages: { create: claude } };
  (moduleRef.get(AnswerCheckService) as unknown as { client: object }).client = { messages: { create: checkerClaude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  await prisma.studentSubscriptionPlan.updateMany({ where: { code: 'FREE' }, data: { aiTestsPerDay: 5, aiTestMaxQuestions: 25 } });
}, 60_000);
beforeEach(() => {
  claude.mockReset().mockImplementation(maker);
  checkerClaude.mockReset().mockImplementation(checker);
  Object.assign(on, {
    student_tutor: true, sign_in_options: true, my_subjects: true, ai_tests: true, tutor_parent_consent: true,
    tutor_spend_guard: false, tutor_answer_check: true, ai_test_question_bank: true,
  });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

it('a confirmed question is kept in the bank, for a later student on the same official topic', async () => {
  const topicId = await officialTopic(`Decimals ${tag}`);
  const a = await student('bank-feed');
  const customTopicId = await linkedTopic(a, 'Decimals', topicId);

  const quiz = await generate(a, customTopicId, 10);
  expect(quiz.questionCount).toBe(10);
  expect(claude).toHaveBeenCalledTimes(1);

  const rows = await bankRows(topicId);
  expect(rows).toHaveLength(10);
  expect(rows.every((r) => r.locale === 'en' && r.timesUsed === 0)).toBe(true);

  // A second independent student on the same official topic (their own,
  // differently-named, custom topic) draws the bank instead of asking
  // Claude again, and the drawn rows' use count goes up.
  claude.mockClear();
  checkerClaude.mockClear();
  const b = await student('bank-read');
  const customTopicIdB = await linkedTopic(b, 'Decimals, revision', topicId);
  const quizB = await generate(b, customTopicIdB, 10);
  expect(quizB.questionCount).toBe(10);
  expect(claude).not.toHaveBeenCalled();
  expect(checkerClaude).not.toHaveBeenCalled();
  expect((await bankRows(topicId)).every((r) => r.timesUsed === 1)).toBe(true);
});

it('an institute student can be served from the bank, but their own confirmed questions never enter it', async () => {
  const readTopicId = await officialTopic(`Percentages-read ${tag}`);
  const writeTopicId = await officialTopic(`Percentages-write ${tag}`);
  const seed = await student('percentages-seed');
  await generate(seed, await linkedTopic(seed, 'Percentages', readTopicId), 10);
  expect(await bankRows(readTopicId)).toHaveLength(10);

  const org = await institute(prisma, `${tag}-org`);
  const kid = await student('institute-kid');
  await prisma.user.update({ where: { id: kid.userId }, data: { orgId: org.id } });

  claude.mockClear();
  const readQuiz = await generate(kid, await linkedTopic(kid, 'Percentages again', readTopicId), 10);
  expect(readQuiz.questionCount).toBe(10);
  expect(claude).not.toHaveBeenCalled(); // served from the bank like anyone else

  const writeQuiz = await generate(kid, await linkedTopic(kid, 'A topic of their own', writeTopicId), 10);
  expect(writeQuiz.questionCount).toBe(10);
  expect(claude).toHaveBeenCalledTimes(1); // nothing to draw yet, so written fresh
  expect(await bankRows(writeTopicId)).toHaveLength(0); // ...but never fed back
});

it('a custom topic with no linked official topic never interacts with the bank', async () => {
  const before = await prisma.sharedAiQuestion.count();
  const me = await student('unlinked');
  const customTopicId = await addTopic(me, `Unlinked topic ${tag}`); // no topicId set
  const quiz = await generate(me, customTopicId, 10);
  expect(quiz.questionCount).toBe(10);
  expect(claude).toHaveBeenCalledTimes(1); // always fresh — nothing to key a draw or a feed on
  expect(await prisma.sharedAiQuestion.count()).toBe(before);
});

it('the switch off draws nothing and feeds nothing — identical to pre-AU-03 behaviour', async () => {
  on.ai_test_question_bank = false;
  on.tutor_answer_check = false;
  const topicId = await officialTopic(`Switch off ${tag}`);
  // With the switch off, generate() never checks or feeds the bank — prime
  // it directly instead, so a later draw (if the bug existed) would be
  // detectable from its unchanged timesUsed.
  await prisma.sharedAiQuestion.create({
    data: { topicId, locale: 'en', difficulty: 'EASY', text: 'Pre-seeded', options: [{ key: 'A', text: 'x' }], correctAnswer: ['A'], fingerprint: `${tag}-preseeded` },
  });

  const me = await student('switch-off');
  const quiz = await generate(me, await linkedTopic(me, 'Switch off topic', topicId), 10);
  expect(quiz.questionCount).toBe(10);
  expect(claude).toHaveBeenCalledTimes(1); // never drew from the bank
  expect(checkerClaude).not.toHaveBeenCalled();
  const rows = await bankRows(topicId);
  expect(rows).toHaveLength(1); // nothing fed back in
  expect(rows[0]!.timesUsed).toBe(0); // and the pre-seeded row was never drawn
});
