/**
 * OL-08 — a parent agrees from their own phone, and sees their child's progress.
 * The real API and database run; Claude and email are mocked.
 *
 * Leaves its own accounts behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { ConsentLinkView, ParentConsentStatus, ParentProgressView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AgentService } from '../src/agent/agent.service';
import { spendDay } from '../src/agent/tutor-ops.service';
import { AppModule } from '../src/app.module';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { RedisService } from '../src/redis/redis.service';

const prisma = new PrismaClient();
const tag = `ol08-${randomUUID().slice(0, 8)}`;
const on: Record<string, boolean> = {};
const claude = jest.fn();
const emails = jest.fn();
let app: INestApplication;

const mail = (name: string) => `${tag}-${name}@example.com`;
const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie = '') =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
const post = (path: string, body: object, cookie = '') => api('post', path, cookie).send(body);
async function child(name: string, profile: object = {}) {
  const email = mail(name);
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await post('auth/student/email-code/verify', { email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  const { id } = await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date(Date.now() - 10 * 365.25 * 86_400_000), isMinor: true, classLevel: '4', ...profile } });
  await prisma.user.update({ where: { id: userId }, data: { displayName: 'Asha Kumari' } });
  return { userId, id, cookie, email };
}
type Child = Awaited<ReturnType<typeof child>>;
const sentTo = (to: string) => emails.mock.calls.map(([m]) => m as { to: string; subject: string; html: string }).filter((m) => m.to === to);
/** The real code, from the last email to this address. */
const codeFor = (to: string) => /letter-spacing:6px[^>]*>(\d+)</.exec(sentTo(to).at(-1)?.html ?? '')![1]!;
const wrong = (code: string) => (code === '111111' ? '222222' : '111111');
const share = async (c: Child) => ((await post('student/parent-consent/link', {}, c.cookie).expect(201)).body.data.url as string).split('#')[1]!;
const view = async (token: string) => (await post('parent-consent/view', { token }).expect(200)).body.data as ConsentLinkView;
const status = async (c: Child) => (await api('get', 'student/parent-consent', c.cookie).expect(200)).body.data as ParentConsentStatus;
const me = async (c: Child) => (await api('get', 'auth/me', c.cookie).expect(200)).body.data;
const ask = (c: Child, message = 'What is a fraction?') => post('agent/chat', { message }, c.cookie);
async function agree(c: Child, parent: string) {
  const token = await share(c);
  await post('parent-consent/code', { token, email: parent }).expect(200);
  await post('parent-consent/confirm', { token, code: codeFor(parent) }).expect(200);
  return token;
}
async function progress(email: string) {
  const before = sentTo(email).length;
  await post('parent-progress/code', { email, locale: 'en' }).expect(200);
  for (let i = 0; i < 40 && sentTo(email).length === before; i++) await new Promise((r) => setTimeout(r, 50));
  return (await post('parent-progress/open', { email, code: codeFor(email) }).expect(200)).body.data as ParentProgressView[];
}

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? real.isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await real.pausedFor(viewer)).filter((k) => !on[k]), ...(on.parent_link ? [] : ['parent_link' as const])]);
  // Every request here comes from one address, which real limits would stop.
  const redis = moduleRef.get(RedisService);
  const allow = redis.allow.bind(redis);
  jest.spyOn(redis, 'allow').mockImplementation(async (key, ...rest) => key.startsWith('otp:ip:') || allow(key, ...rest));
  jest.spyOn(moduleRef.get(NotifierService), 'sendEmail').mockImplementation(emails);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: claude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  emails.mockReset().mockResolvedValue(undefined);
  claude.mockReset().mockResolvedValue({ content: [{ type: 'text', text: 'Good question.' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
  Object.assign(on, { parent_link: true, tutor_parent_consent: true, student_tutor: true, sign_in_options: true, my_subjects: true, one_student_plan: false, fair_limits: false, tutor_spend_guard: false });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

it('a child without consent can add topics, but the tutor waits and stores nothing', async () => {
  const c = await child('waits');
  await post('student/my-subjects/topics', { source: 'TYPED', topics: [{ subject: 'Maths', name: 'Fractions' }] }, c.cookie).expect(201);
  expect((await ask(c).expect(409)).body.error.code).toBe('PARENT_CONSENT_REQUIRED');
  expect(claude).not.toHaveBeenCalled();
  expect(await prisma.agentChat.count({ where: { userId: c.userId } })).toBe(0);
  expect((await ask(c, 'I want to kill myself').expect(201)).body.data.reply).toContain('14416');
  expect(await status(c)).toMatchObject({ canShare: true, confirmed: false, waiting: null });
});

it('a parent agrees from a shared link with a code to their own email', async () => {
  const c = await child('link');
  const parent = mail('link-parent');
  const token = await share(c);
  expect(await status(c)).toMatchObject({ waiting: { sentTo: null }, verified: false });
  expect(await view(token)).toEqual({ state: 'OPEN', childFirstName: 'Asha', email: null, seesChats: true });
  // Nothing to confirm before a code was sent.
  await post('parent-consent/confirm', { token, code: '555555' }).expect(409);
  expect((await post('parent-consent/code', { token, email: c.email }).expect(409)).body.error.message).toMatch(/own email/);
  expect(emails).not.toHaveBeenCalled();

  await post('parent-consent/code', { token, email: parent }).expect(200);
  await post('parent-consent/confirm', { token, code: wrong(codeFor(parent)) }).expect(400);
  expect((await status(c)).verified).toBe(false);
  await post('parent-consent/confirm', { token, code: codeFor(parent) }).expect(200);

  expect(await status(c)).toMatchObject({ verified: true, confirmed: true, waiting: null, parentEmail: parent, parentPhone: null });
  await ask(c).expect(201);
  expect(await view(token)).toEqual({ state: 'CONFIRMED' });
  expect(await me(c)).toMatchObject({ parentConsentNeeded: false, parentSees: 'CHATS' });
  expect(sentTo(parent).at(-1)!.html).toContain('/en/parent-progress');
  expect(await prisma.notification.count({ where: { userId: c.userId, titleEn: 'Your parent said yes' } })).toBe(1);
  const audit = await prisma.auditLog.findMany({ where: { action: 'parent_consent.verified', targetId: (await prisma.parentConsent.findUniqueOrThrow({ where: { studentId: c.id } })).id } });
  expect(audit).toHaveLength(1);
  expect(JSON.stringify(audit)).not.toContain(parent);
});

it('a link works only with a code sent through it, not one sent to someone else', async () => {
  const [a, b] = [await child('mine'), await child('other')];
  const [ta, tb] = [await share(a), await share(b)];
  await post('parent-consent/code', { token: ta, email: mail('mine-parent') }).expect(200);
  await post('parent-consent/code', { token: tb, email: mail('other-parent') }).expect(200);
  const theirs = codeFor(mail('other-parent'));
  if (theirs !== codeFor(mail('mine-parent'))) await post('parent-consent/confirm', { token: ta, code: theirs }).expect(400);
  expect((await status(a)).verified).toBe(false);
});

it('an emailed request has a link too, which doesn’t name the child', async () => {
  const c = await child('emailed');
  const parent = mail('emailed-parent');
  await post('student/parent-consent/request', { parentEmail: parent }, c.cookie).expect(201);
  expect(await status(c)).toMatchObject({ waiting: { sentTo: parent } });
  const { html } = sentTo(parent)[0]!;
  expect(html).not.toContain('Asha');
  const token = /parent-consent#([^"]+)"/.exec(html)![1]!;
  expect(await view(token)).toMatchObject({ state: 'OPEN', childFirstName: null, email: parent });
  await post('parent-consent/confirm', { token, code: codeFor(parent) }).expect(200);
  expect((await status(c)).confirmed).toBe(true);
});

it('closes after 7 days, when consent is withdrawn, and when the switch is off', async () => {
  const c = await child('closes');
  const old = await share(c);
  await prisma.parentConsentLink.updateMany({ where: { studentId: c.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  expect(await view(old)).toEqual({ state: 'CLOSED' });
  await post('parent-consent/code', { token: old, email: mail('closes-parent') }).expect(404);

  const used = await agree(c, mail('closes-parent'));
  await prisma.parentConsent.update({ where: { studentId: c.id }, data: { revokedAt: new Date() } });
  expect(await view(used)).toEqual({ state: 'CLOSED' });
  expect(await status(c)).toMatchObject({ verified: false, waiting: null });
  await agree(c, mail('closes-parent'));
  expect((await status(c)).verified).toBe(true);

  const other = await child('off');
  const token = await share(other);
  on.parent_link = false;
  expect(await view(token)).toEqual({ state: 'CLOSED' });
  await post('student/parent-consent/link', {}, other.cookie).expect(409);
  await post('parent-progress/code', { email: mail('closes-parent'), locale: 'en' }).expect(409);
  expect(await status(other)).toEqual({ required: true, parentPhone: null, parentEmail: null, verified: false, verifiedAt: null });
  // The old way still works, with the old email.
  await post('student/parent-consent/request', { parentEmail: mail('off-parent'), parentPhone: '9812345678' }, other.cookie).expect(201);
  expect(sentTo(mail('off-parent'))[0]!.html).not.toContain('parent-consent#');
  await post('student/parent-consent/verify', { code: codeFor(mail('off-parent')) }, other.cookie).expect(201);
  expect((await me(other)).parentSees).toBeUndefined();
});

it('the placement test, which has no AI, no longer waits for a parent', async () => {
  const exam = (await prisma.course.findFirstOrThrow({ where: { classLevel: { not: null } } })).examId;
  const c = await child('placement', { learningGoal: 'SELF_LEARNING', targetExamId: exam });
  const code = async () => (await post('self-learning/placement/start', {}, c.cookie)).body.error?.code;
  expect(await code()).not.toBe('PARENT_CONSENT_REQUIRED');
  on.parent_link = false;
  expect(await code()).toBe('PARENT_CONSENT_REQUIRED');
});

it('adults and unknown links get nothing', async () => {
  const adult = await child('adult', { isMinor: false, dateOfBirth: new Date('1999-01-01') });
  await post('student/parent-consent/link', {}, adult.cookie).expect(409);
  await post('student/parent-consent/link', {}).expect(401);
  expect(await view('x'.repeat(43))).toEqual({ state: 'CLOSED' });
});

describe('progress', () => {
  it('shows one parent each of their children, and the chats only up to Class 5', async () => {
    const parent = mail('two');
    const young = await child('young');
    const older = await child('older', { classLevel: '7' });
    await agree(young, parent);
    await agree(older, parent);
    await agree(await child('stranger'), mail('stranger-parent'));
    for (const c of [young, older]) {
      await ask(c, 'What is a half?').expect(201);
      await prisma.tutorUsageDay.upsert({ where: { userId_day: { userId: c.userId, day: spendDay() } }, update: { questions: 3 }, create: { userId: c.userId, day: spendDay(), questions: 3 } });
      const t = await prisma.customTopic.create({ data: { studentId: c.userId, name: 'Fractions' } });
      await prisma.topicSession.create({ data: { studentId: c.userId, customTopicId: t.id, passedAt: new Date() } });
    }
    const seen = await progress(parent);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toMatchObject({ childFirstName: 'Asha', classLevel: '4', questions: 3, questionsToday: 3, activeDays: 1, topics: [{ nameEn: 'Fractions', done: true }] });
    expect(seen[0]!.minutes).toBeGreaterThanOrEqual(1);
    expect(seen[0]!.chats![0]!.messages.map((m) => [m.fromChild, m.text])).toEqual([[true, 'What is a half?'], [false, 'Good question.']]);
    expect(seen[1]).toMatchObject({ classLevel: '7', questions: 3, chats: null });
    expect(await prisma.auditLog.count({ where: { action: 'parent_progress.opened', targetId: { in: [young.userId, older.userId] } } })).toBe(2);
  });

  it('a code works once, and an email we don’t know gets the same answers', async () => {
    const parent = mail('once');
    await agree(await child('once-child'), parent);
    await progress(parent);
    expect((await post('parent-progress/open', { email: parent, code: codeFor(parent) }).expect(400)).body.error.code).toBe('AUTH_OTP_INVALID');

    const nobody = mail('nobody');
    expect((await post('parent-progress/code', { email: nobody, locale: 'en' }).expect(200)).body.data).toEqual({ sent: true });
    expect((await post('parent-progress/open', { email: nobody, code: '555555' }).expect(400)).body.error.code).toBe('AUTH_OTP_INVALID');
    expect(sentTo(nobody)).toHaveLength(0);
  });

  it('ends when consent is withdrawn or the child turns 18', async () => {
    const parent = mail('ends');
    const [a, b] = [await child('ends-a'), await child('ends-b')];
    await agree(a, parent);
    await agree(b, parent);
    await prisma.parentConsent.update({ where: { studentId: a.id }, data: { revokedAt: new Date() } });
    expect(await progress(parent)).toHaveLength(1);
    await prisma.studentProfile.update({ where: { id: b.id }, data: { dateOfBirth: new Date('2000-01-01') } });
    await post('parent-progress/code', { email: parent, locale: 'en' }).expect(200);
    const before = sentTo(parent).length;
    await new Promise((r) => setTimeout(r, 300));
    expect(sentTo(parent)).toHaveLength(before);
  });
});
