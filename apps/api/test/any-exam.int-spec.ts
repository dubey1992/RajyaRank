/**
 * OL-09 — a syllabus and plan for any exam, and the "Most-asked exams" report,
 * against a real database. Claude is mocked.
 *
 * Leaves its own accounts behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { AskedExamsView, BuiltPlanPreview, MyExamView, SyllabusDraftView } from '@rajyarank/contracts';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { AgentQuotaService, DAILY_DRAFTS } from '../src/agent/agent-quota.service';
import { SyllabusDraftService } from '../src/agent/syllabus-draft.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const tag = `ol09-${run}`;
/** Letters only: a long number in an exam's name is refused as private. */
const word = [...run].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const PAGE = { url: 'https://upsc.gov.in/syllabus.pdf', title: 'UPSC Syllabus' };
const on: Record<string, boolean> = {};
const writer = jest.fn();
let app: INestApplication;
let drafts: SyllabusDraftService;
let quota: AgentQuotaService;

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post' | 'patch', path: string, cookie: string, body?: object) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' }).send(body);
const staff = async (workEmail: string) => cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/staff/login').send({ workEmail, password: 'RajyaRank@Dev1' }).expect(201));
async function student(name: string, profile: object = {}, orgId?: string) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), targetExamId: null, ...profile } });
  if (orgId) await prisma.user.update({ where: { id: userId }, data: { orgId } });
  return { userId, cookie };
}
const topics = Array.from({ length: 6 }, (_, i) => ({ subject: 'Reasoning', chapter: 'Unit 1', topic: `Topic ${i + 1}`, minutes: 40 }));
const written = (more: object = {}) => ({
  content: [
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'syllabus' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', ...PAGE }] },
    { type: 'text', text: JSON.stringify({ known: true, sourceUrl: PAGE.url, topics, ...more }) },
  ],
  stop_reason: 'end_turn',
  usage: { input_tokens: 1, output_tokens: 1 },
});
const ask = (cookie: string, body: object = {}) => api('post', 'student/my-exam/syllabus', cookie, { locale: 'en', ...body });
const mine = async (cookie: string) => (await api('get', 'student/my-exam', cookie).expect(200)).body.data as MyExamView;
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const newExam = async (name: string, concepts = 0) =>
  prisma.exam.create({ data: { examBodyId: (await prisma.examBody.upsert({ where: { code: 'ZQTEST' }, update: {}, create: { code: 'ZQTEST', nameHi: 'जाँच बोर्ड', nameEn: 'Test board' } })).id, code: `${tag}-${name}`, nameHi: `${name} ${word} हिंदी`, nameEn: `${name} ${word}`, ...(concepts ? { concepts: { create: Array.from({ length: concepts }, (_, i) => ({ code: `${tag}-${name}-${i}`, nameHi: `कॉन्सेप्ट ${i}`, nameEn: `Concept ${i}`, sequence: i })) } } : {}) } });

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? real.isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await real.pausedFor(viewer)).filter((k) => !on[k])]);
  drafts = moduleRef.get(SyllabusDraftService);
  quota = moduleRef.get(AgentQuotaService);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: jest.fn() } };
  (drafts as unknown as { client: object }).client = { messages: { create: writer } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  writer.mockReset();
  Object.assign(on, { any_exam: true, student_tutor: true, sign_in_options: true, simple_start: true, my_subjects: true, tutor_syllabus: true, official_lookups: true, tutor_spend_guard: false, tutor_parent_consent: false, fair_limits: false, public_syllabus: true });
});
afterAll(async () => {
  await drafts?.settled();
  await prisma.syllabusLibrary.deleteMany({ where: { title: { contains: word } } });
  await prisma.studentProfile.updateMany({ where: { targetExam: { code: { startsWith: tag } } }, data: { targetExamId: null } });
  await prisma.studyPlan.updateMany({ where: { targetExamId: { in: (await prisma.exam.findMany({ where: { code: { startsWith: tag } } })).map((e) => e.id) } }, data: { targetExamId: null } });
  await prisma.concept.deleteMany({ where: { exam: { code: { startsWith: tag } } } });
  await prisma.exam.deleteMany({ where: { code: { startsWith: tag } } });
  await app?.close();
  await prisma.$disconnect();
});

it('an exam RajyaRank doesn’t have: a syllabus for one question, and a plan up to the exam date', async () => {
  const { userId, cookie } = await student('new');
  await api('post', 'student/start', cookie, { path: 'exam', dateOfBirth: '1999-04-02', customExamName: `Harbour Pilot ${word}` }).expect(201);
  expect(await mine(cookie)).toMatchObject({ exam: { id: null, nameEn: `Harbour Pilot ${word}` }, examDate: null, draftId: null, topics: 0, rajyarank: { syllabus: false, notices: 0 } });

  writer.mockResolvedValueOnce(written());
  const first = (await ask(cookie).expect(200)).body.data as SyllabusDraftView;
  expect(first.status).toBe('BUILDING');
  expect((await ask(cookie).expect(200)).body.data.id).toBe(first.id); // pressed twice: one syllabus, one question
  await drafts.settled();
  expect(writer).toHaveBeenCalledTimes(1);
  expect(await quota.usedToday(userId)).toBe(1);
  expect((await mine(cookie)).draftId).toBe(first.id);
  expect(await prisma.customTopic.count({ where: { studentId: userId } })).toBe(0);

  const kept = topics.slice(0, 4).map(({ subject, chapter, topic, minutes }) => ({ subject, chapter, name: topic, minutes }));
  await api('post', `student/syllabus-drafts/${first.id}/save`, cookie, { topics: kept }).expect(201);
  await api('patch', 'student/profile/goals', cookie, { targetDate: `${inDays(60)}T00:00:00.000Z` }).expect(200);
  expect(await mine(cookie)).toMatchObject({ topics: 4, examDate: inDays(60), draftId: null });
  const plan = (await api('post', 'student/study-plan/built/preview', cookie, { until: inDays(60), minutesPerDay: 60 }).expect(200)).body.data as BuiltPlanPreview;
  expect(plan).toMatchObject({ toLearn: 4, leftOut: 0 });
});

it('a kept syllabus costs the next student nothing', async () => {
  const { userId, cookie } = await student('second', { customExamName: `Harbour Pilot ${word}` });
  expect((await ask(cookie).expect(200)).body.data).toMatchObject({ status: 'READY', source: 'OFFICIAL', sourceUrl: PAGE.url });
  expect(writer).not.toHaveBeenCalled();
  expect(await quota.usedToday(userId)).toBe(0);
});

it('gives the question back when the writing fails, but not for a name that is no exam', async () => {
  const { userId, cookie } = await student('fails', { customExamName: `Broken ${word}` });
  writer.mockRejectedValueOnce(new Error('down'));
  const failed = (await ask(cookie).expect(200)).body.data as SyllabusDraftView;
  await drafts.settled();
  expect((await api('get', `student/syllabus-drafts/${failed.id}`, cookie)).body.data).toMatchObject({ status: 'FAILED', failReason: 'busy' });
  expect(await quota.usedToday(userId)).toBe(0);

  writer.mockResolvedValueOnce(written({ known: false, topics: [] }));
  const unknown = (await ask(cookie).expect(200)).body.data as SyllabusDraftView;
  await drafts.settled();
  expect((await api('get', `student/syllabus-drafts/${unknown.id}`, cookie)).body.data).toMatchObject({ failReason: 'unknown' });
  expect(await quota.usedToday(userId)).toBe(1);
});

it('a refusal speaks to the student in their language, and takes no question', async () => {
  const { userId, cookie } = await student('limit', { customExamName: `Limit ${word}` });
  for (let i = 0; i < DAILY_DRAFTS; i++) await quota.consumeDraft(userId);
  const { message } = (await ask(cookie, { locale: 'hi' }).expect(409)).body.error;
  expect(message).toContain('आज के 3 नए सिलेबस पूरे हो गए');
  expect(await quota.usedToday(userId)).toBe(0);
  expect(writer).not.toHaveBeenCalled();

  await prisma.studentProfile.update({ where: { userId }, data: { customExamName: 'me@example.com exam' } });
  expect((await ask(cookie).expect(409)).body.error.message).toContain('Change the name');
});

it('a child waits for a parent only when the AI is needed', async () => {
  on.tutor_parent_consent = true;
  const exam = await newExam('Lighthouse', 6);
  const born = { dateOfBirth: new Date(inDays(-14 * 365)), isMinor: true };
  const own = await student('child-own', { ...born, targetExamId: exam.id });
  expect((await ask(own.cookie).expect(200)).body.data).toMatchObject({ status: 'READY', source: 'RAJYARANK' });
  const other = await student('child-ai', { ...born, customExamName: `Submarine ${word}` });
  expect((await ask(other.cookie)).body.error.code).toBe('PARENT_CONSENT_REQUIRED');
  expect(writer).not.toHaveBeenCalled();
});

it('a typed exam that RajyaRank has is linked to it, and a new exam drops the old date', async () => {
  const exam = await newExam('Customs Officer', 6);
  const start = (cookie: string, name: string) => api('post', 'student/start', cookie, { path: 'exam', dateOfBirth: '1999-04-02', customExamName: name }).expect(201);
  const { userId, cookie } = await student('typed', { customExamName: 'Old exam', targetDate: new Date(inDays(30)) });
  const goal = () => prisma.studentProfile.findUniqueOrThrow({ where: { userId }, select: { targetExamId: true, customExamName: true, targetDate: true } });
  await start(cookie, `zqtest customs officer ${word} exam 2027`);
  expect(await goal()).toEqual({ targetExamId: exam.id, customExamName: null, targetDate: null });
  expect(await mine(cookie)).toMatchObject({ exam: { nameEn: `ZQTEST Customs Officer ${word}` }, rajyarank: { syllabus: true, notices: 0 } });

  // Part of a name is not enough to change what they typed.
  await start(cookie, `Customs Officer ${word}`);
  expect(await goal()).toMatchObject({ targetExamId: null, customExamName: `Customs Officer ${word}` });
});

it('with the switch off, the page is closed and saving an exam works as before', async () => {
  on.any_exam = false;
  await newExam('Harbour Master', 6);
  const date = new Date(inDays(30));
  const { userId, cookie } = await student('off', { customExamName: 'Old exam', targetDate: date });
  expect((await api('get', 'student/my-exam', cookie)).body.error.code).toBe('FEATURE_PAUSED');
  expect((await ask(cookie)).body.error.code).toBe('FEATURE_PAUSED');
  await api('post', 'student/start', cookie, { path: 'exam', dateOfBirth: '1999-04-02', customExamName: `ZQTEST Harbour Master ${word}` }).expect(201);
  expect(await prisma.studentProfile.findUniqueOrThrow({ where: { userId } })).toMatchObject({ targetExamId: null, customExamName: `ZQTEST Harbour Master ${word}`, targetDate: date });
});

it('the report counts each exam once per student, and leaves out covered exams, classes and demo institutes', async () => {
  const admin = await staff('super-admin@rajyarank.dev');
  const listed = await newExam('Forest Ranger');
  const covered = await newExam('River Warden', 6);
  const demo = await prisma.organization.create({ data: { name: tag, code: tag, isDemo: true } });
  const a = await student('r1', { customExamName: `Balloon Pilot ${word}` });
  await student('r2', { customExamName: `balloon pilot ${word} Exam 2027` });
  await student('r3', { customExamName: `Balloon Pilot ${word}` }, demo.id);
  await student('r4', { targetExamId: listed.id });
  await student('r5', { customExamName: `Forest Ranger ZQTEST ${word}` });
  await student('r6', { targetExamId: covered.id });
  await student('r7', { customExamName: `Class 8 ${word}` });
  // The same student also saved a syllabus for it, twice.
  for (const title of [`Balloon Pilot ${word}`, `Balloon  Pilot ${word} syllabus`]) await prisma.syllabusDraft.create({ data: { studentId: a.userId, title, locale: 'en', status: 'SAVED', source: 'AI' } });

  const { exams } = (await api('get', 'admin/asked-exams', admin).expect(200)).body.data as AskedExamsView;
  const ours = exams.filter((x) => x.name.includes(word) && /Balloon|Ranger|Warden|Class/.test(x.name));
  expect(ours).toHaveLength(2);
  expect(ours.find((x) => x.name.includes('Balloon'))).toEqual({ name: `Balloon Pilot ${word}`, students: 2, examId: null, kept: null });
  expect(ours.find((x) => x.name.includes('Ranger'))).toMatchObject({ name: `ZQTEST Forest Ranger ${word}`, students: 2, examId: listed.id });
  // Asked for and read from an official page earlier in this file.
  expect(exams.find((x) => x.name === `Harbour Pilot ${word}`)).toMatchObject({ students: 2, kept: { sourceUrl: PAGE.url, checked: false } });

  await api('get', 'admin/asked-exams', a.cookie).expect(403);
  await api('get', 'admin/asked-exams', await staff('support@rajyarank.dev')).expect(403);
});
