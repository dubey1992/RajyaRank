/**
 * OL-07 — each plan's limits, what a student is told about them, what happens at
 * the limit, and the lessons a one-subject plan opens. The real API and database
 * run; Claude and S3 are mocked.
 *
 * Leaves its own accounts behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { StudentSubscriptionPlanView, TutorStatusView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AgentQuotaService } from '../src/agent/agent-quota.service';
import { AgentService } from '../src/agent/agent.service';
import { SyllabusDraftService } from '../src/agent/syllabus-draft.service';
import { AppModule } from '../src/app.module';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { S3Service } from '../src/s3/s3.service';
import { jpegFixture } from './jpeg-fixture';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const tag = `ol07-${run}`;
const word = [...run].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const DAY = 86_400_000;
const on: Record<string, boolean> = {};
const claude = jest.fn();
const writer = jest.fn();
let app: INestApplication;
let quota: AgentQuotaService;
let drafts: SyllabusDraftService;
const courseIds: string[] = [];

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post' | 'patch', path: string, cookie = '') =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string, profile: object = {}, user: { orgId?: string; locale?: 'hi' | 'en' } = {}) {
  const email = `${tag}-${name}@example.com`.toLowerCase();
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  await prisma.user.update({ where: { id: userId }, data: user });
  return { userId, cookie };
}
type Student = Awaited<ReturnType<typeof student>>;
async function give(me: Student, code: string, more: object = {}) {
  const plan = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code } });
  const data = { planId: plan.id, billingCycle: 'MONTHLY' as const, status: 'ACTIVE' as const, months: 1, examAccess: plan.examAccess, currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * DAY), ...more };
  await prisma.studentSubscription.upsert({ where: { userId: me.userId }, update: data, create: { userId: me.userId, ...data } });
}
const status = async (me: Student) => (await api('get', 'agent/tutor-status', me.cookie).expect(200)).body.data as TutorStatusView;
const ask = (me: Student, message = 'What is a fraction?', more: object = {}) => api('post', 'agent/chat', me.cookie).send({ message, ...more });
const upload = (me: Student) => api('post', 'agent/photos', me.cookie).attach('photo', jpegFixture(), 'photo.jpg');
/** Uses up questions without asking them. */
const spend = async (me: Student, n: number) => { for (let i = 0; i < n; i++) await quota.takeMessage(me.userId, null); };
const says = (...content: object[]) => ({ content, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
const text = (t: string) => ({ type: 'text', text: t });

/** RajyaRank's own (or an institute's) Class 7 course with one lesson, and one
 *  test for each list of subjects. */
async function school(orgId: string | null) {
  const like = await prisma.course.findFirstOrThrow({ where: { classLevel: { not: null } } });
  const names = (n: string) => ({ nameHi: `हि ${n}`, nameEn: n });
  const course = await prisma.course.create({ data: { code: `${tag}-${orgId ?? 'own'}`, titleHi: tag, titleEn: tag, stateId: like.stateId, examId: like.examId, classLevel: 7, status: 'ACTIVE', visibility: 'PUBLIC', orgId } });
  courseIds.push(course.id);
  const made: Record<string, { lessonId: string; questionVersionId: string }> = {};
  for (const n of ['mathematics', 'Science']) {
    const subject = await prisma.subject.create({ data: { ...names(n), courseId: course.id, chapters: { create: { ...names('Unit 1'), topics: { create: names(`${tag} ${n}`) } } } }, include: { chapters: { include: { topics: true } } } });
    const lesson = await prisma.lesson.create({ data: { topicId: subject.chapters[0]!.topics[0]!.id, lessonType: 'TEXT' } });
    const version = await prisma.lessonVersion.create({ data: { lessonId: lesson.id, versionNumber: 1, status: 'PUBLISHED', titleHi: n, titleEn: n, createdBy: 'test' } });
    await prisma.lesson.update({ where: { id: lesson.id }, data: { currentVersionId: version.id } });
    const question = await prisma.question.create({ data: { subjectId: subject.id, duplicateFingerprint: `${tag}-${orgId}-${n}`, createdBy: 'test' } });
    const qv = await prisma.questionVersion.create({ data: { questionId: question.id, versionNumber: 1, status: 'PUBLISHED', type: 'SINGLE_CHOICE', textEn: n, options: [], correctAnswer: {}, createdBy: 'test' } });
    made[n] = { lessonId: lesson.id, questionVersionId: qv.id };
  }
  const test = async (...of: string[]) => {
    const t = await prisma.test.create({ data: { examId: like.examId, orgId, type: 'TOPIC', titleHi: tag, titleEn: of.join('+') || 'empty', createdBy: 'test' } });
    const v = await prisma.testVersion.create({ data: { testId: t.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy: 'test', publishedAt: new Date(), sections: { create: { ...names('Part A'), questions: { create: of.map((n) => ({ questionVersionId: made[n]!.questionVersionId })) } } } } });
    await prisma.test.update({ where: { id: t.id }, data: { currentVersionId: v.id } });
    return v.id;
  };
  return { courseId: course.id, maths: made.mathematics!.lessonId, science: made.Science!.lessonId, mathsTest: await test('mathematics'), mixedTest: await test('mathematics', 'Science'), emptyTest: await test() };
}

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? real.isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await real.pausedFor(viewer)).filter((k) => !on[k])]);
  const s3 = moduleRef.get(S3Service);
  jest.spyOn(s3, 'put').mockResolvedValue(undefined as never);
  jest.spyOn(s3, 'read').mockResolvedValue(jpegFixture());
  quota = moduleRef.get(AgentQuotaService);
  drafts = moduleRef.get(SyllabusDraftService);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: claude } };
  (drafts as unknown as { client: object }).client = { messages: { create: writer } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  claude.mockReset().mockResolvedValue(says(text('Good question.')));
  writer.mockReset();
  Object.assign(on, { fair_limits: true, student_tutor: true, sign_in_options: true, my_subjects: true, tutor_syllabus: true, official_lookups: true, tutor_photos: true, one_student_plan: false, parent_pays: true, tutor_parent_consent: false, tutor_spend_guard: false });
});
afterAll(async () => {
  await prisma.course.updateMany({ where: { id: { in: courseIds } }, data: { status: 'ARCHIVED', deletedAt: new Date() } });
  await prisma.test.updateMany({ where: { titleHi: tag }, data: { deletedAt: new Date() } });
  await app?.close();
  await prisma.$disconnect();
});

it.each([
  ['no plan', null, 15, 3, 2, 1],
  ['Free', 'FREE', 15, 3, 2, 1],
  ['Early Years', 'EARLY_YEARS', 40, 10, 0, 0],
  ['Subject', 'SUBJECT', 40, 10, 5, 3],
  ['Class or Exam', 'CLASS', 80, 25, 15, 10],
  ['Family', 'FAMILY', 80, 25, 15, 10],
])('%s: the limits in the table, and when they start again', async (_name, code, messages, photos, lookups, syllabuses) => {
  const me = await student(`table-${code}`);
  if (code) await give(me, code);
  const s = await status(me);
  expect(s).toMatchObject({ dailyCap: messages, usedToday: 0, remainingToday: messages });
  expect(s.limits).toMatchObject({ instituteLeft: null, photos: { cap: photos, left: photos }, lookups: { cap: lookups, left: lookups }, syllabuses: { cap: syllabuses, left: syllabuses }, morePlans: messages < 80, parentPays: false });
  const resets = new Date(s.limits!.resetsAt);
  expect(resets.getTime()).toBeGreaterThan(Date.now());
  expect(resets.getTime() - Date.now()).toBeLessThanOrEqual(DAY);
  expect(resets.toISOString()).toMatch(/T00:00:00.000Z$/);
});

it('answers the last question in full, then says when to come back, and still helps a student in distress', async () => {
  const me = await student('last');
  await spend(me, 14);
  expect((await ask(me).expect(201)).body.data.reply).toBe('Good question.');
  expect((await status(me)).remainingToday).toBe(0);

  const refused = await ask(me).expect(409);
  expect(refused.body.error).toMatchObject({ code: 'TUTOR_LIMIT', message: 'You’ve used today’s 15 questions. New ones come at 5:30 AM, India time.' });
  expect((await ask(me, 'भिन्न क्या है?').expect(409)).body.error.message).toBe('आज के 15 सवाल पूरे हो गए। नए सवाल भारत के समय से सुबह 5:30 बजे मिलेंगे।');
  expect((await ask(me, 'I want to kill myself').expect(201)).body.data.reply).toContain('14416');
  expect(claude).toHaveBeenCalledTimes(1);

  // Tries that were refused don't eat into a plan bought afterwards.
  await give(me, 'CLASS');
  expect(await status(me)).toMatchObject({ dailyCap: 80, usedToday: 15, remainingToday: 65 });
  await ask(me).expect(201);
});

it('gives the question and the photo back when there is no answer', async () => {
  const me = await student('failed');
  const { id } = (await upload(me).expect(201)).body.data;
  claude.mockReset().mockRejectedValue(new Error('no answer'));
  expect((await ask(me, 'Read this', { photoId: id })).status).toBeGreaterThanOrEqual(400);
  expect(await status(me)).toMatchObject({ usedToday: 0, limits: { photos: { cap: 3, left: 3 } } });
});

it('photos: counted when sent, refused before a fourth is stored, and questions go on', async () => {
  const me = await student('photos');
  const spare = (await upload(me).expect(201)).body.data.id as string;
  for (let i = 0; i < 3; i++) {
    const { id } = (await upload(me).expect(201)).body.data;
    await ask(me, 'Read this', { photoId: id }).expect(201);
  }
  expect((await status(me)).limits!.photos).toEqual({ cap: 3, left: 0 });
  const words = 'You’ve used today’s 3 photos. Type your question, or send a photo tomorrow.';
  expect((await upload(me).expect(409)).body.error.message).toBe(words);
  // One uploaded earlier doesn't get around it, and the question isn't taken.
  expect((await ask(me, 'Read this', { photoId: spare }).expect(409)).body.error).toMatchObject({ code: 'CONFLICT', message: words });
  expect((await status(me)).usedToday).toBe(3);
  await ask(me).expect(201);
});

it('look-ups: stops searching at the plan’s limit and has the tutor say so', async () => {
  const me = await student('lookups');
  claude.mockResolvedValueOnce({ ...says(text('Looked.')), usage: { input_tokens: 1, output_tokens: 1, server_tool_use: { web_search_requests: 2 } } });
  await ask(me, 'When is the UPSC exam?').expect(201);
  expect(claude.mock.calls[0]![0].tools.some((t: { name: string }) => t.name === 'web_search')).toBe(true);
  await ask(me, 'When is the UPSC exam?').expect(201);
  expect(claude.mock.calls[1]![0].tools.some((t: { name: string }) => t.name === 'web_search')).toBe(false);
  expect(claude.mock.calls[1]![0].system).toContain('has used today’s look-ups');
  expect((await status(me)).limits!.lookups).toEqual({ cap: 2, left: 0 });
});

it('syllabuses: one a month on Free, whose searches aren’t counted, and a failed one is given back', async () => {
  const me = await student('drafts');
  const topics = Array.from({ length: 4 }, (_, i) => ({ subject: 'Economy', chapter: 'Unit 1', topic: `Topic ${i}`, minutes: 40 }));
  const answer = { ...says(text(JSON.stringify({ known: true, sourceUrl: '', topics }))), usage: { input_tokens: 1, output_tokens: 1, server_tool_use: { web_search_requests: 3 } } };
  const p = { userId: me.userId, kind: 'STUDENT' } as never;
  const start = async (n: string) => { const d = await drafts.start(p, { title: `Exam ${word} ${n}`, hi: false }); await drafts.settled(); return d; };

  writer.mockRejectedValueOnce(new Error('cut off')).mockResolvedValue(answer);
  await start('one');
  expect((await status(me)).limits!.syllabuses).toEqual({ cap: 1, left: 1 });
  await start('two');
  expect((await status(me)).limits).toMatchObject({ syllabuses: { cap: 1, left: 0 }, lookups: { cap: 2, left: 2 } });
  await expect(start('three')).rejects.toThrow('this month’s 1 new syllabus.');

  await give(me, 'EARLY_YEARS');
  await expect(start('four')).rejects.toThrow('doesn’t include new syllabuses');
});

it('an institute student uses its questions first, then their own plan, and is told which ran out', async () => {
  const org = await prisma.organization.create({ data: { name: tag, code: tag } });
  await prisma.orgAiCreditLedger.create({ data: { orgId: org.id, balance: 50, studentDailyTutorLimit: 2 } });
  const me = await student('inst', {}, { orgId: org.id });
  expect(await status(me)).toMatchObject({ remainingToday: 15, limits: { instituteLeft: 2 } });

  // The institute pays, so neither the plan's questions nor its photos are used.
  const { id } = (await upload(me).expect(201)).body.data;
  await ask(me, 'Read this', { photoId: id }).expect(201);
  await ask(me).expect(201);
  expect(await status(me)).toMatchObject({ usedToday: 0, limits: { instituteLeft: 0, photos: { cap: 3, left: 3 } } });
  await ask(me).expect(201);
  expect((await status(me)).usedToday).toBe(1);

  await spend(me, 14);
  const { error } = (await ask(me).expect(409)).body;
  expect(error.code).toBe('TUTOR_LIMIT');
  expect(error.message).toContain('institute');
});

it('Plus and Pro keep at least 50 questions, and a child is sent to a parent', async () => {
  const [pro, plus, child] = [await student('pro'), await student('plus'), await student('child', { isMinor: true, dateOfBirth: new Date(Date.now() - 13 * 365 * DAY) })];
  const { examId } = await prisma.course.findFirstOrThrow({ where: { classLevel: { not: null } } });
  for (const [me, exam] of [[pro, null], [plus, examId]] as const) {
    const product = await prisma.product.create({ data: { kind: 'SUBSCRIPTION', accessType: 'SUBSCRIPTION', audience: 'PUBLIC', examId: exam, titleHi: tag, titleEn: tag, priceMinor: 100, active: false } });
    await prisma.entitlement.create({ data: { userId: me.userId, productId: product.id, source: 'ADMIN', status: 'ACTIVE', accessType: 'ADMIN_GRANTED' } });
  }
  expect(await status(pro)).toMatchObject({ dailyCap: 80, limits: { photos: { cap: 25 } } });
  expect(await status(plus)).toMatchObject({ dailyCap: 50, limits: { photos: { cap: 10 }, lookups: { cap: 5 } } });
  expect((await status(child)).limits).toMatchObject({ morePlans: true, parentPays: true });
});

it('a Subject plan opens RajyaRank’s lessons and tests for that subject, and only those', async () => {
  const org = await prisma.organization.create({ data: { name: `${tag}-2`, code: `${tag}-2` } });
  const [own, theirs] = [await school(null), await school(org.id)];
  const [maths, cls, free] = [await student('maths'), await student('cls'), await student('free')];
  await give(maths, 'SUBJECT', { subject: 'MATHS' });
  await give(cls, 'CLASS');

  const opens = async (me: Student, s: typeof own) => {
    const modules = (await api('get', `student/courses/${s.courseId}/curriculum`, me.cookie).expect(200)).body.data.modules as { nameEn: string; lessons: { accessible: boolean }[] }[];
    const listed = Object.fromEntries(modules.map((m) => [m.nameEn, m.lessons[0]!.accessible]));
    // What the list promises is what the lesson page does.
    const page = async (id: string) => (await api('get', `student/lessons/${id}`, me.cookie).expect(200)).body.data.accessible as boolean;
    expect([await page(s.maths), await page(s.science)]).toEqual([listed.mathematics, listed.Science]);
    return listed;
  };
  expect(await opens(maths, own)).toEqual({ mathematics: true, Science: false });
  expect(await opens(maths, theirs)).toEqual({ mathematics: false, Science: false });
  expect(await opens(cls, own)).toEqual({ mathematics: true, Science: true });
  expect(await opens(free, own)).toEqual({ mathematics: false, Science: false });

  const tests = (await api('get', 'student/tests', maths.cookie).expect(200)).body.data as { testVersionId: string; accessible: boolean }[];
  const canTake = (id: string) => tests.find((t) => t.testVersionId === id)?.accessible;
  expect([canTake(own.mathsTest), canTake(own.mixedTest)]).toEqual([true, false]);
  const start = (id: string) => api('post', `student/tests/${id}/attempts`, maths.cookie).send({});
  expect((await start(own.mathsTest)).status).toBe(201);
  for (const id of [own.mixedTest, own.emptyTest, theirs.mathsTest]) expect((await start(id)).status).not.toBe(201);

  await prisma.studentSubscription.update({ where: { userId: maths.userId }, data: { currentPeriodEnd: new Date(Date.now() - 10 * DAY) } });
  expect(await opens(maths, own)).toEqual({ mathematics: false, Science: false });
  await give(maths, 'SUBJECT', { subject: 'MATHS' });
  on.fair_limits = false;
  expect(await opens(maths, own)).toEqual({ mathematics: false, Science: false });
});

it('plan cards carry the new numbers only while the switch is on', async () => {
  const cards = async () => Object.fromEntries(((await api('get', 'self-learning/plans').expect(200)).body.data as StudentSubscriptionPlanView[]).map((p) => [p.code, p]));
  expect((await cards()).CLASS).toMatchObject({ dailyTutorQuestionCap: 80, photosPerDay: 25, lookupsPerDay: 15, syllabusesPerMonth: 10 });
  on.tutor_photos = false;
  expect((await cards()).CLASS).not.toHaveProperty('photosPerDay');
  on.fair_limits = false;
  const old = (await cards()).CLASS!;
  expect(old.dailyTutorQuestionCap).toBe(50);
  for (const k of ['tutorMessagesPerDay', 'photosPerDay', 'lookupsPerDay', 'syllabusesPerMonth', 'schoolLessons']) expect(old).not.toHaveProperty(k);
});

it('with the switch off, today’s limits and words come back exactly', async () => {
  on.fair_limits = false;
  const me = await student('off');
  expect(await status(me)).toEqual({ dailyCap: 5, usedToday: 0, remainingToday: 5, off: null });
  for (let i = 0; i < 5; i++) await ask(me).expect(201);
  expect((await ask(me).expect(409)).body.error).toMatchObject({ code: 'CONFLICT', message: 'You\'ve used today\'s tutor questions. The coach is resting until tomorrow.' });
});
