/**
 * OL-02 — the start screen's answers: every class can be picked with no
 * content behind it, every path asks for a date of birth, and the placement
 * test is offered only for a class that is ready.
 *
 * Leaves its own accounts behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { CLASS_LEVELS } from '@rajyarank/contracts';
import { AppModule } from '../src/app.module';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { SelfLearningService } from '../src/self-learning/self-learning.service';
import { StudyPlanService } from '../src/student/study-plan.service';

const prisma = new PrismaClient();
const tag = `ol02-${randomUUID().slice(0, 8)}`;
const CHILD = `${new Date().getFullYear() - 8}-01-05`;
const ADULT = '1999-04-02';
const on = { sign_in_options: true, simple_start: true, tutor_parent_consent: true };
let app: INestApplication;
let schoolExamId: string;
let jobExamId: string;

const api = (method: 'get' | 'post', path: string, cookie: string, body?: object) => request(app.getHttpServer())[method](`/api/v1/${path}`).set('Cookie', cookie).set('x-csrf-token', /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '').send(body);
const start = (cookie: string, body: object) => api('post', 'student/start', cookie, body);
const profileOf = (email: string) => prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
/** A brand-new student, signed in. */
async function student(name: string) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const res = await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555' });
  return { email, cookie: (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ') };
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => (key in on ? on[key as keyof typeof on] : real.isOn(key, viewer)));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [
    ...(await real.pausedFor(viewer)).filter((k) => !(k in on)),
    ...(Object.keys(on) as (keyof typeof on)[]).filter((k) => !on[k]),
  ]);
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  schoolExamId = (await prisma.course.findFirstOrThrow({ where: { classLevel: 7, status: 'ACTIVE' } })).examId;
  jobExamId = (await prisma.exam.findFirstOrThrow({ where: { courses: { none: { classLevel: { not: null } } } } })).id;
}, 60_000);
beforeEach(() => Object.assign(on, { simple_start: true, tutor_parent_consent: true }));
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('school', () => {
  it('takes every class, Nursery to 12 and college, with or without content', async () => {
    const { email, cookie } = await student('classes');
    for (const classLevel of CLASS_LEVELS) {
      const res = await start(cookie, { path: 'school', classLevel, dateOfBirth: CHILD, collegeCourse: 'B.Sc. Physics' });
      expect(res.body.data).toMatchObject({ classLevel, onboarded: true, board: classLevel === 'COLLEGE' ? null : 'CBSE', collegeCourse: classLevel === 'COLLEGE' ? 'B.Sc. Physics' : null });
      if (['NURSERY', '12'].includes(classLevel)) expect(res.body.data).toMatchObject({ placementExamId: null, exam: null });
    }
    expect(await profileOf(email)).toMatchObject({ isMinor: true, targetExamId: null });
  });

  it('offers the placement test only when the class is ready', async () => {
    const { cookie } = await student('ready');
    const spy = jest.spyOn(app.get(SelfLearningService), 'examOptions');
    const option = (ready: boolean) => [{ examId: schoolExamId, classLevel: 7, nameHi: 'x', nameEn: 'x', ready }];
    spy.mockResolvedValueOnce(option(false));
    expect((await start(cookie, { path: 'school', classLevel: '7', dateOfBirth: CHILD })).body.data.placementExamId).toBeNull();
    spy.mockResolvedValueOnce(option(true));
    expect((await api('get', 'student/start', cookie)).body.data.placementExamId).toBe(schoolExamId);
    spy.mockRestore();
  });

  it('attaches RajyaRank’s CBSE class to CBSE students only, and keeps an exam goal beside the class', async () => {
    const { email, cookie } = await student('goal');
    await start(cookie, { path: 'school', classLevel: '7', board: 'CBSE', dateOfBirth: CHILD });
    expect(await profileOf(email)).toMatchObject({ targetExamId: schoolExamId, learningGoal: null });
    await start(cookie, { path: 'school', classLevel: '8', board: 'ICSE', dateOfBirth: CHILD });
    expect(await profileOf(email)).toMatchObject({ targetExamId: null, board: 'ICSE' });
    await start(cookie, { path: 'exam', targetExamId: jobExamId, dateOfBirth: CHILD });
    const res = await start(cookie, { path: 'school', classLevel: '9', dateOfBirth: CHILD });
    expect(res.body.data).toMatchObject({ classLevel: '9', exam: { id: jobExamId } });
    expect((await api('get', 'student/profile/goals', cookie)).body.data).toMatchObject({ classLevel: '9', board: 'CBSE', targetExamId: jobExamId });
  });

  it('puts the student’s own topics in the study plan', async () => {
    const { email, cookie } = await student('topics');
    await start(cookie, { path: 'school', classLevel: 'NURSERY', dateOfBirth: CHILD });
    const added = await api('post', 'student/study-plan/custom-topics', cookie, { name: 'Counting to 10' });
    expect(added.status).toBeLessThan(300);
    const { userId } = await profileOf(email);
    const plan = await app.get(StudyPlanService).generate(userId);
    expect(await prisma.planItem.count({ where: { planId: plan.id, kind: 'CUSTOM' } })).toBe(1);
  });
});

describe('exam', () => {
  it('takes a listed exam or a typed name, and refuses a school class or nothing', async () => {
    const { email, cookie } = await student('exam');
    expect((await start(cookie, { path: 'exam', targetExamId: jobExamId, dateOfBirth: ADULT })).body.data).toMatchObject({ exam: { id: jobExamId }, onboarded: true });
    expect((await start(cookie, { path: 'exam', customExamName: 'SBI PO', dateOfBirth: ADULT })).body.data.exam).toEqual({ id: null, nameHi: 'SBI PO', nameEn: 'SBI PO' });
    expect(await profileOf(email)).toMatchObject({ targetExamId: null, learningGoal: 'EXAM_PREP', isMinor: false });
    expect((await start(cookie, { path: 'exam', targetExamId: schoolExamId, dateOfBirth: ADULT })).body.error.code).toBe('NOT_FOUND');
    expect((await start(cookie, { path: 'exam', dateOfBirth: ADULT })).body.error.code).toBe('VALIDATION_FAILED');
  });

  it('a 16-year-old preparing for an exam is a child, not an adult', async () => {
    const { cookie } = await student('teen');
    await start(cookie, { path: 'exam', targetExamId: jobExamId, dateOfBirth: `${new Date().getFullYear() - 16}-01-01` });
    expect((await api('get', 'auth/me', cookie)).body.data).toMatchObject({ isMinor: true, parentConsentNeeded: true, ageUnknown: false });
  });
});

describe('date of birth', () => {
  it('is needed on every path, and must make sense', async () => {
    const { cookie } = await student('dob');
    for (const body of [{ path: 'school', classLevel: '5' }, { path: 'exam', customExamName: 'SBI PO' }, { path: 'doubt' }]) {
      for (const dateOfBirth of [undefined, '2999-01-01', '1850-01-01', 'yesterday']) {
        expect((await start(cookie, { ...body, dateOfBirth })).body.error.code).toBe('VALIDATION_FAILED');
      }
    }
    expect((await api('get', 'student/start', cookie)).body.data.onboarded).toBe(false);
  });

  it('a child can’t become an adult by changing it', async () => {
    const { email, cookie } = await student('older');
    await start(cookie, { path: 'doubt', dateOfBirth: CHILD });
    const res = await start(cookie, { path: 'exam', customExamName: 'SBI PO', dateOfBirth: ADULT, locale: 'hi' });
    expect(res.body.error).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('18 साल') });
    expect(await profileOf(email)).toMatchObject({ isMinor: true, customExamName: null });
  });

  it('is unknown after a skip, until the student gives it', async () => {
    const { cookie } = await student('skip');
    await api('post', 'student/onboarding/skip', cookie);
    expect((await api('get', 'auth/me', cookie)).body.data).toMatchObject({ ageUnknown: true, isMinor: false });
    await start(cookie, { path: 'doubt', dateOfBirth: ADULT });
    expect((await api('get', 'auth/me', cookie)).body.data).toMatchObject({ ageUnknown: false, isMinor: false, parentConsentNeeded: false });
  });
});

it('with the switch off, nothing is saved and nobody’s age is unknown', async () => {
  const { cookie } = await student('off');
  on.simple_start = false;
  expect((await start(cookie, { path: 'doubt', dateOfBirth: ADULT })).body.error.code).toBe('FEATURE_PAUSED');
  expect((await api('get', 'auth/me', cookie)).body.data.ageUnknown).toBe(false);
});
