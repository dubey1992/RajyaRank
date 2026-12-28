/**
 * OL-01 — every student has a way in: email codes, numbers from other
 * countries, a parent's email, and a suspended institute.
 *
 * Leaves its own accounts behind (the audit log can't be deleted from), so use
 * a disposable database. Requires Postgres + a seeded DB. Run:
 * pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AuthorizationService } from '../src/authz/authorization.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { RedisService } from '../src/redis/redis.service';
import { SMS_DOWN_KEY } from '../src/auth/student-sign-in.service';

const prisma = new PrismaClient();
const tag = `ol01-${randomUUID().slice(0, 8)}`;
const PASSWORD = 'Test@12345';
const mail = (name: string) => `${tag}-${name}@example.com`;
const digits = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const CODE = '555555'; // accepted on local only
const on = { sign_in_options: true, phone_codes: true, suspended_student_access: true };
let app: INestApplication;
let orgId: string;

const post = (path: string, body: object, cookie = '') => request(app.getHttpServer()).post(`/api/v1/auth/${path}`).set('Cookie', cookie).send(body);
const get = (path: string, cookie = '') => request(app.getHttpServer()).get(`/api/v1/${path}`).set('Cookie', cookie);
// By hand: the cookies are for localhost, and supertest calls 127.0.0.1.
const cookieOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
/** Straight into the table, because the request routes allow 5 a minute. */
const codeFor = (destination: string, purpose: 'STUDENT_LOGIN' | 'PARENT_CONSENT' = 'STUDENT_LOGIN') =>
  prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose, destination, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
async function emailIn(email: string) {
  await codeFor(email);
  return post('student/email-code/verify', { email, code: CODE });
}

async function setOrg(status: 'ACTIVE' | 'SUSPENDED') {
  await prisma.organization.update({ where: { id: orgId }, data: { status } });
  await app.get(AuthorizationService).invalidateOrg(orgId);
}

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => (key in on ? on[key as keyof typeof on] : real(key, viewer)));
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  orgId = (await prisma.organization.create({ data: { name: tag, code: tag, status: 'SUSPENDED' } })).id;
}, 60_000);
beforeEach(() => Object.assign(on, { sign_in_options: true, phone_codes: true, suspended_student_access: true }));
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('email code', () => {
  it('a new address gets an account, and the next code opens the same one', async () => {
    const email = mail('new');
    const asked = await post('student/email-code/request', { email: ` ${email.toUpperCase()} `, locale: 'hi' });
    expect(asked.body.data).toEqual({ requested: true, expiresInSeconds: expect.any(Number) });
    const first = await post('student/email-code/verify', { email, code: CODE, locale: 'hi' });
    expect(first.body.data).toMatchObject({ status: 'SIGNED_IN', homeRoute: expect.any(String) });
    const again = await emailIn(email);
    const [a, b] = await Promise.all([first, again].map((r) => get('auth/me', cookieOf(r))));
    expect(a!.body.data).toMatchObject({ kind: 'STUDENT', roleKeys: ['STUDENT'] });
    expect(b!.body.data.userId).toBe(a!.body.data.userId);
  });

  it('refuses a wrong code, a used code and a blocked account', async () => {
    const email = mail('blocked');
    await prisma.user.create({ data: { kind: 'STUDENT', status: 'SUSPENDED', email, studentProfile: { create: {} } } });
    await codeFor(email);
    expect((await post('student/email-code/verify', { email, code: '123456' })).body.error.code).toBe('AUTH_OTP_INVALID');
    expect((await post('student/email-code/verify', { email, code: CODE })).body.error.code).toBe('ACCOUNT_DISABLED');
    expect((await post('student/email-code/verify', { email, code: CODE })).body.error.code).toBe('AUTH_OTP_INVALID');
    expect((await prisma.user.findFirstOrThrow({ where: { email } })).status).toBe('SUSPENDED');
  });

  it('never opens a staff account', async () => {
    const email = mail('staff');
    const staff = await prisma.user.create({ data: { kind: 'STAFF', status: 'ACTIVE', email } });
    const res = await emailIn(email);
    if (res.status < 400) expect((await get('auth/me', cookieOf(res))).body.data).toMatchObject({ kind: 'STUDENT', roleKeys: ['STUDENT'] });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: staff.id } })).lastLoginAt).toBeNull();
  });
});

describe('phone', () => {
  it('a UAE number signs in, however it is typed, and an Indian one stays 10 digits', async () => {
    const local = `50${digits(7)}`;
    expect((await post('student/otp/request', { phone: `+971 0${local}` })).status).toBeLessThan(300);
    const res = await post('student/otp/verify', { phone: `+971-${local}`, code: CODE });
    expect(res.status).toBeLessThan(300);
    expect(await prisma.user.count({ where: { phone: `+971${local}`, kind: 'STUDENT' } })).toBe(1);
    const indian = `93${digits(8)}`;
    await post('student/otp/request', { phone: `+91 ${indian}` });
    expect((await post('student/otp/verify', { phone: indian, code: CODE })).status).toBeLessThan(300);
    expect(await prisma.user.count({ where: { phone: indian } })).toBe(1);
  });

  it('a code no longer unblocks a blocked student', async () => {
    const phone = `93${digits(8)}`;
    const user = await prisma.user.create({ data: { kind: 'STUDENT', status: 'SUSPENDED', phone, studentProfile: { create: {} } } });
    await codeFor(phone);
    expect((await post('student/otp/verify', { phone, code: CODE })).body.error.code).toBe('ACCOUNT_DISABLED');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe('SUSPENDED');
  });
});

describe('a child on a parent’s email', () => {
  const parentEmail = mail('parent');
  const child = (childName: string, extra: object = {}) => ({ childName, dateOfBirth: '2018-05-04', parentEmail, parentPhone: '9876512345', ...extra });
  const signUp = async (body: object) => {
    await codeFor(parentEmail, 'PARENT_CONSENT');
    return post('student/child/verify', { ...body, code: CODE });
  };

  it('makes the child’s own account, saves the parent as consent contact, and opens it again by email code', async () => {
    expect((await post('student/child/request', child('Asha'))).body.data.expiresInSeconds).toBe(1800);
    const res = await post('student/child/verify', { ...child('Asha'), code: CODE });
    const me = (await get('auth/me', cookieOf(res))).body.data;
    expect(me).toMatchObject({ displayName: 'Asha', isMinor: true, parentConsentNeeded: false });
    const profile = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: me.userId }, include: { parentConsent: true } });
    expect(profile).toMatchObject({ signInEmail: parentEmail, parentConsent: { parentEmail, verifiedBy: 'EMAIL', otpVerifiedAt: expect.any(Date) } });
    expect((await get('auth/me', cookieOf(await emailIn(parentEmail)))).body.data.userId).toBe(me.userId);
    expect((await get('auth/me', cookieOf(await signUp(child('asha'))))).body.data.userId).toBe(me.userId);
  });

  it('asks which child when there are two, and one token opens only a listed account, once', async () => {
    await signUp(child('Ravi', { dateOfBirth: '2014-01-09' }));
    const { data } = (await emailIn(parentEmail)).body;
    expect(data).toMatchObject({ status: 'CHOOSE', accounts: [{ name: 'Asha' }, { name: 'Ravi' }] });
    const ravi = data.accounts[1].id;
    const res = await post('student/email-code/choose', { pickToken: data.pickToken, userId: ravi });
    expect((await get('auth/me', cookieOf(res))).body.data.userId).toBe(ravi);
    expect((await post('student/email-code/choose', { pickToken: data.pickToken, userId: ravi })).status).toBe(400);
    const other = (await emailIn(parentEmail)).body.data;
    const stranger = await prisma.user.findFirstOrThrow({ where: { email: mail('new') } });
    expect((await post('student/email-code/choose', { pickToken: other.pickToken, userId: stranger.id })).status).toBe(400);
  });

  it('is for under-18s only', async () => {
    const res = await post('student/child/request', child('Grown', { dateOfBirth: '1990-01-01' }));
    expect(res.status).toBe(422);
    expect(res.body.error.fieldErrors[0].path).toBe('dateOfBirth');
  });
});

describe('a suspended institute', () => {
  const email = mail('pupil');
  const teacher = mail('teacher');
  const paper = randomUUID();
  const courseId = randomUUID();
  beforeAll(async () => {
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    const role = (key: 'STUDENT' | 'TEACHER') => prisma.role.findUniqueOrThrow({ where: { key } });
    const pupil = await prisma.user.create({
      data: { kind: 'STUDENT', status: 'ACTIVE', email, passwordHash, emailVerified: true, displayName: 'Pupil', orgId, studentProfile: { create: {} }, roles: { create: { roleId: (await role('STUDENT')).id } } },
    });
    const staff = await prisma.user.create({ data: { kind: 'STAFF', status: 'ACTIVE', email: teacher, passwordHash, emailVerified: true, displayName: 'T', orgId, roles: { create: { roleId: (await role('TEACHER')).id } } } });
    const seed = await prisma.course.findFirstOrThrow();
    await prisma.course.create({ data: { id: courseId, code: courseId, stateId: seed.stateId, examId: seed.examId, titleHi: tag, titleEn: tag, status: 'ACTIVE', visibility: 'PUBLIC', orgId } });
    const { id: productId } = await prisma.product.findFirstOrThrow();
    await prisma.entitlement.create({ data: { userId: pupil.id, productId, courseId, source: 'ADMIN' } });
    const asset = await prisma.mediaAsset.create({ data: { assetType: 'DOCUMENT', status: 'READY', storageKey: paper, mimeType: 'application/pdf', ownerUserId: staff.id } });
    await prisma.previousYearPaper.create({ data: { id: paper, examId: seed.examId, orgId, titleHi: tag, titleEn: tag, year: 2025, assetId: asset.id, status: 'PUBLISHED', createdBy: staff.id } });
  });

  it('its student signs in and learns, without the institute’s content', async () => {
    const res = await post('student/login', { email, password: PASSWORD });
    expect(res.status).toBeLessThan(300);
    const cookie = cookieOf(res);
    expect((await get('auth/me', cookie)).body.data).toMatchObject({ orgId: null, orgSuspended: true });
    for (const path of ['student/dashboard', 'student/current-affairs', 'student/study-plan/today', 'self-learning/exam-options']) expect((await get(path, cookie)).status).toBe(200);
    const [courses, papers] = await Promise.all([get('student/courses', cookie), get('student/pyq-papers', cookie)]);
    expect([courses.status, papers.status]).toEqual([200, 200]);
    expect(JSON.stringify([courses.body, papers.body])).not.toContain(tag);
    expect((await get(`student/courses/${courseId}/curriculum`, cookie)).status).toBeGreaterThanOrEqual(400);

    // The same student sees both again once the institute is back.
    await setOrg('ACTIVE');
    const back = await Promise.all([get('student/courses', cookie), get('student/pyq-papers', cookie)]);
    await setOrg('SUSPENDED');
    expect(JSON.stringify(back[0].body)).toContain(courseId);
    expect(JSON.stringify(back[1].body)).toContain(paper);
  });

  it('its staff are still refused', async () => {
    const res = await post('staff/login', { workEmail: teacher, password: PASSWORD });
    if (res.status < 400) expect((await get('staff/pyq-papers', cookieOf(res))).status).toBe(403);
    else expect(res.body.error.code).toBe('INSTITUTION_SUSPENDED');
  });

  it('a student of no institute never sees an institute’s papers', async () => {
    const cookie = cookieOf(await emailIn(mail('alone')));
    expect(JSON.stringify((await get('student/pyq-papers', cookie)).body)).not.toContain(paper);
    expect((await get(`student/pyq-papers/${paper}/download`, cookie)).status).toBe(404);
  });

  it('with the switch off its student is refused, as before', async () => {
    on.suspended_student_access = false;
    expect((await post('student/login', { email, password: PASSWORD })).body.error.code).toBe('INSTITUTION_SUSPENDED');
  });
});

describe('what the screen offers', () => {
  const methods = async () => (await get('auth/student/methods')).body.data;
  it('says when phone codes aren’t arriving: reported by the owner, or seen by the worker', async () => {
    const redis = app.get(RedisService).client;
    await redis.del(SMS_DOWN_KEY);
    expect(await methods()).toMatchObject({ emailCode: true, phone: true, smsDown: false });
    await redis.set(SMS_DOWN_KEY, '1');
    expect((await methods()).smsDown).toBe(true);
    await redis.del(SMS_DOWN_KEY);
    on.phone_codes = false;
    expect((await methods()).smsDown).toBe(true);
  });

  it('switched off, nothing new works', async () => {
    on.sign_in_options = false;
    expect(await methods()).toEqual({ emailCode: false, phone: false, google: false, smsDown: false });
    expect((await post('student/email-code/request', { email: mail('off') })).body.error.code).toBe('FEATURE_PAUSED');
    expect((await post('student/otp/request', { phone: '+971501234567' })).status).toBe(422);
  });
});

describe('a name on account creation (RV-02)', () => {
  it('names a new account made by email code, but never renames one that already exists', async () => {
    const email = mail('named-email');
    await codeFor(email);
    const first = await post('student/email-code/verify', { email, code: CODE, name: 'Priya Sharma' });
    const me = (await get('auth/me', cookieOf(first))).body.data;
    expect(me.displayName).toBe('Priya Sharma');
    await codeFor(email);
    const again = await post('student/email-code/verify', { email, code: CODE, name: 'A Different Name' });
    expect((await get('auth/me', cookieOf(again))).body.data.displayName).toBe('Priya Sharma');
  });

  it('names a new account made by phone code', async () => {
    const phone = `93${digits(8)}`;
    await post('student/otp/request', { phone: `+91 ${phone}` });
    const res = await post('student/otp/verify', { phone, code: CODE, name: 'Rahul Verma' });
    expect((await get('auth/me', cookieOf(res))).body.data.displayName).toBe('Rahul Verma');
  });

  it('leaves the name off when none is sent', async () => {
    const email = mail('unnamed');
    await codeFor(email);
    const res = await post('student/email-code/verify', { email, code: CODE });
    expect((await get('auth/me', cookieOf(res))).body.data.displayName).toBeNull();
  });

  it('names a new account made by email + password signup', async () => {
    const email = mail('named-password');
    await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'EMAIL_VERIFY', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
    const res = await post('student/signup/verify', { email, code: CODE, password: PASSWORD, name: 'Sana Khan' });
    expect((await get('auth/me', cookieOf(res))).body.data.displayName).toBe('Sana Khan');
  });
});
