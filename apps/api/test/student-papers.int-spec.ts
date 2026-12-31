/**
 * AU-05 — a previous-year paper read by the tutor itself, against a real
 * database: a PDF with a printed key, one with none, and the tutor marking
 * a key-less attempt by solving it itself. Claude is mocked twice — once
 * for PaperReaderService's own read (AgentService's client), once for
 * AnswerCheckService's own marking check (its own, separately constructed
 * client) — same two-mock pattern ai-tests.int-spec.ts already uses for
 * AiTestsService + AnswerCheckService.
 *
 * Leaves its own accounts behind, so use a disposable database. Run:
 * pnpm test:integration student-papers.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { StudentPaperAttemptResult, StudentPaperReadResult, StudentPaperView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { AnswerCheckService } from '../src/agent/answer-check.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { S3Service } from '../src/s3/s3.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';

const prisma = new PrismaClient();
const tag = `au05-${randomUUID().slice(0, 8)}`;
const on: Record<string, boolean> = {};
const files = new Map<string, Buffer>();
const students: string[] = [];
const readerClaude = jest.fn();
const checkerClaude = jest.fn();
let app: INestApplication;

type Option = { label: string; text: string };
const paperReply = (questions: { number: string; text: string; options?: Option[] }[], answerKey: { number: string; key: string }[] = []) => ({
  stop_reason: 'end_turn',
  usage: { input_tokens: 10, output_tokens: 10 },
  content: [{ type: 'text', text: JSON.stringify({ title: null, year: null, questions: questions.map((q) => ({ options: [], ...q })), answerKey }) }],
});
/** Options keep the label printed on the paper. */
const SUM: Option[] = [{ label: 'A', text: '3' }, { label: 'B', text: '4' }];
const checkReply = (oks: boolean[]) => ({
  stop_reason: 'end_turn',
  usage: { input_tokens: 5, output_tokens: 5 },
  content: [{ type: 'text', text: JSON.stringify({ results: oks.map((ok) => ({ ok })) }) }],
});

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie: string) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string, profile: object = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), classLevel: '9', ...profile } });
  students.push(userId);
  return { userId, cookie };
}
/** Bypasses the real upload-intent/complete/scan pipeline — unchanged by
 *  this PR and already exercised elsewhere (other-students.int-spec.ts) —
 *  by inserting an already-READY asset straight into Postgres, with its
 *  bytes in the same in-memory map S3Service.read is mocked to read from. */
async function readyAsset(studentId: string) {
  const storageKey = `papers/${randomUUID()}`;
  files.set(storageKey, Buffer.from('%PDF-1.7 fixture'));
  const { id } = await prisma.mediaAsset.create({
    data: { ownerUserId: studentId, assetType: 'DOCUMENT', status: 'READY', mimeType: 'application/pdf', storageKey },
  });
  return id;
}

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const isOn = flags.isOn.bind(flags);
  const pausedFor = flags.pausedFor.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await pausedFor(viewer)).filter((k) => !on[k])]);
  const s3 = moduleRef.get(S3Service);
  jest.spyOn(s3, 'read').mockImplementation(async (key) => files.get(key) ?? Promise.reject(new Error('NoSuchKey')));
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: readerClaude } };
  (moduleRef.get(AnswerCheckService) as unknown as { client: object }).client = { messages: { create: checkerClaude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  readerClaude.mockReset();
  checkerClaude.mockReset();
  files.clear();
  Object.assign(on, { student_tutor: true, sign_in_options: true, tutor_parent_consent: true, ai_paper_reading: true, tutor_spend_guard: false });
});
afterAll(async () => {
  await prisma.studentPaperAttempt.deleteMany({ where: { studentId: { in: students } } });
  await prisma.studentPaper.deleteMany({ where: { studentId: { in: students } } });
  await prisma.mediaAsset.deleteMany({ where: { ownerUserId: { in: students } } });
  await app?.close();
  await prisma.$disconnect();
});

it('keeps every question next to a printed key that covers only some; reads them when there is no key', async () => {
  const me = await student('read');
  readerClaude.mockResolvedValueOnce(paperReply([{ number: '1', text: 'What is 2+2?' }, { number: '2', text: 'What is 3+3?' }], [{ number: '1', key: 'B' }]));
  const withKey = (await api('post', `student/my-papers/assets/${await readyAsset(me.userId)}/read`, me.cookie).expect(200)).body.data as StudentPaperReadResult;
  // The tutor still has to mark question 2, which the key leaves out.
  expect(withKey).toMatchObject({ answerKeyText: '1:B', questionCount: 2, questions: [{ number: '1', text: 'What is 2+2?' }, { number: '2', text: 'What is 3+3?' }] });

  readerClaude.mockResolvedValueOnce(paperReply([{ number: '1', text: 'What is 2+2?', options: SUM }]));
  const withoutKey = (await api('post', `student/my-papers/assets/${await readyAsset(me.userId)}/read`, me.cookie).expect(200)).body.data as StudentPaperReadResult;
  expect(withoutKey).toMatchObject({ answerKeyText: '', questionCount: 1, questions: [{ number: '1', text: 'What is 2+2?', options: SUM }] });
});

it('creates a paper with the questions read() found, and the tutor marks a submitted attempt itself', async () => {
  const me = await student('mark');
  const assetId = await readyAsset(me.userId);
  readerClaude.mockResolvedValueOnce(
    paperReply([
      { number: '1', text: 'What is 2+2?', options: SUM },
      { number: '2', text: 'Capital of France?', options: [{ label: 'A', text: 'Paris' }, { label: 'B', text: 'Rome' }] },
    ]),
  );
  const read = (await api('post', `student/my-papers/assets/${assetId}/read`, me.cookie).expect(200)).body.data as StudentPaperReadResult;
  expect(read.questions).toHaveLength(2);

  const paper = (
    await api('post', 'student/my-papers', me.cookie)
      .send({ title: 'Mock Test 2024', assetId, questions: read.questions })
      .expect(201)
  ).body.data as StudentPaperView;
  expect(paper).toMatchObject({ hasAnswerKey: false, hasQuestions: true, questionCount: 2 });

  const { attemptId } = (await api('post', `student/my-papers/${paper.id}/attempts`, me.cookie).expect(201)).body.data;
  checkerClaude.mockResolvedValueOnce(checkReply([true, false]));
  const result = (
    await api('post', `student/my-papers/attempts/${attemptId}/submit`, me.cookie).send({ answers: { '1': 'B', '2': 'B' } }).expect(201)
  ).body.data as StudentPaperAttemptResult;
  expect(result).toMatchObject({ score: 1, maxScore: 2, aiMarked: true, markNotes: [{ number: '1', status: 'correct' }, { number: '2', status: 'incorrect' }] });
  expect(checkerClaude).toHaveBeenCalledTimes(1);
});

it('leaves a key-less attempt unscored, exactly as before this PR, with the switch off', async () => {
  const me = await student('off');
  const assetId = await readyAsset(me.userId);
  const paper = (
    await api('post', 'student/my-papers', me.cookie)
      .send({ title: 'Old Paper', assetId, questions: [{ number: '1', text: 'What is 2+2?' }] })
      .expect(201)
  ).body.data as StudentPaperView;
  on.ai_paper_reading = false;

  const { attemptId } = (await api('post', `student/my-papers/${paper.id}/attempts`, me.cookie).expect(201)).body.data;
  const result = (
    await api('post', `student/my-papers/attempts/${attemptId}/submit`, me.cookie).send({ answers: { '1': '4' } }).expect(201)
  ).body.data as StudentPaperAttemptResult;
  expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false });
  expect(checkerClaude).not.toHaveBeenCalled();
});
