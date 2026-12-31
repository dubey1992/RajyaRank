/**
 * One student plan, part 2 — free days, what waits when they or a plan end,
 * reminders, and autopay for a plan already paid for. The real API and database
 * run; Razorpay, Claude and email are faked. Days pass by moving saved dates.
 *
 * Leaves its own accounts and courses behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
process.env.RAZORPAY_KEY_SECRET = 'secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'hook';
import { createHmac, randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import type { AutopayCheckout, MyStudentSubscriptionView, PlanAccessView, StudentSubscriptionPlanView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AgentService } from '../src/agent/agent.service';
import { AppModule } from '../src/app.module';
import { PlanRemindersService } from '../src/billing/plan-reminders.service';
import { holdFreeDays } from '../src/billing/student-plan-access';
import { addMonths } from '../src/billing/student-plan.util';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { PaymentsService } from '../src/payments/payments.service';
import { RazorpayService } from '../src/payments/razorpay.service';

const prisma = new PrismaClient();
const tag = `free-${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;
const on: Record<string, boolean> = {};
const razorpay = jest.fn();
const emails = jest.fn();
let app: INestApplication;
let payments: PaymentsService;
let reminders: PlanRemindersService;
let plan: Record<string, StudentSubscriptionPlanView>;
let world: { org: string; course: string; preview: string; paidLesson: string; demo: string };

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie = '') =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string, { locale = 'en', orgId, ...profile }: { locale?: 'hi' | 'en'; orgId?: string; isMinor?: boolean; dateOfBirth?: Date } = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const signIn = async () => cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale }));
  let cookie = await signIn();
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  await prisma.user.update({ where: { id: userId }, data: { locale, ...(orgId ? { orgId } : {}) } });
  if (orgId) {
    await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
    cookie = await signIn();
  }
  return { userId, cookie, email };
}
type Student = Awaited<ReturnType<typeof student>>;
const sign = (text: string, key = 'secret') => createHmac('sha256', key).update(text).digest('hex');
async function pay(me: Student, code: string, months: number, more: object = {}) {
  const made = (await api('post', 'self-learning/plans/buy', me.cookie).send({ planId: plan[code]!.id, months, ...more }).expect(201)).body.data;
  await api('post', 'payments/razorpay/verify', me.cookie).send({ orderId: made.orderId, razorpayPaymentId: `pay_${made.orderId}`, razorpaySignature: sign(`${made.providerId}|pay_${made.orderId}`) }).expect(201);
  return made as { orderId: string };
}
const stands = async (me: Student): Promise<PlanAccessView | null> => (await api('get', 'auth/me', me.cookie).expect(200)).body.data.planAccess;
const mine = async (me: Student): Promise<MyStudentSubscriptionView> => (await api('get', 'self-learning/plans/mine', me.cookie).expect(200)).body.data;
const freeEnds = async (me: Student, days: number) => {
  const dates = { startsAt: new Date(Date.now() - 20 * DAY), endsAt: new Date(Date.now() + days * DAY) };
  await prisma.studentFreeDays.upsert({ where: { userId: me.userId }, update: dates, create: { userId: me.userId, ...dates } });
};
const planEnds = (me: Student, days: number) => prisma.studentSubscription.update({ where: { userId: me.userId }, data: { currentPeriodStart: new Date(Date.now() - 40 * DAY), currentPeriodEnd: new Date(Date.now() + days * DAY) } });
const near = (d: Date | string | null | undefined, expected: Date) => expect(Math.abs(new Date(d!).getTime() - expected.getTime())).toBeLessThan(60_000);
const codeOf = async (call: request.Test) => (await call).body.error?.code ?? 'OK';
const logs = (me: Student, action: string) => prisma.auditLog.findMany({ where: { targetId: me.userId, action }, orderBy: { createdAt: 'asc' } });
const told = async (me: Student) => (await prisma.notification.findMany({ where: { userId: me.userId, category: 'EXPIRY' }, orderBy: { createdAt: 'asc' } })).map((n) => n.titleEn);
const mailed = (me: Student) => emails.mock.calls.map((c) => c[0]).filter((m) => m.to === me.email);
const webhook = (event: string, payload: object) => {
  const raw = JSON.stringify({ event, payload });
  return payments.handleWebhook(raw, sign(raw, 'hook'), randomUUID());
};
/** Everything a student starts, and how the API answers. */
const uses = async (me: Student) => ({
  // First: the tutor is off while a timed test runs.
  tutor: await codeOf(api('post', 'agent/chat', me.cookie).send({ message: 'What is a fraction?' })),
  preview: await codeOf(api('post', `student/lessons/${world.preview}/playback-token`, me.cookie)),
  test: await codeOf(api('post', `student/tests/${world.demo}/attempts`, me.cookie)),
});
const PAUSED = { preview: 'PLAN_ENDED', test: 'PLAN_ENDED', tutor: 'PLAN_ENDED' };
/** The lesson has no video here, so "not ready" means it was let through. */
const OPEN = { preview: 'ASSET_NOT_READY', test: 'OK', tutor: 'OK' };

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const [isOn, pausedFor] = [flags.isOn.bind(flags), flags.pausedFor.bind(flags)];
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => (await pausedFor(viewer)).filter((k) => !on[k]));
  (moduleRef.get(RazorpayService) as unknown as { request: object }).request = razorpay;
  (moduleRef.get(AgentService) as unknown as { client: object }).client = {
    messages: { create: async () => ({ content: [{ type: 'text', text: 'What do you think?' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }) },
  };
  jest.spyOn(moduleRef.get(NotifierService), 'sendEmail').mockImplementation(emails);
  payments = moduleRef.get(PaymentsService);
  reminders = moduleRef.get(PlanRemindersService);
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();

  plan = Object.fromEntries((await prisma.studentSubscriptionPlan.findMany()).map((p) => [p.code, p as StudentSubscriptionPlanView]));
  const [state, body, org] = await Promise.all([prisma.state.findFirstOrThrow(), prisma.examBody.findFirstOrThrow(), prisma.organization.create({ data: { name: tag, code: tag } })]);
  const exam = await prisma.exam.create({ data: { code: tag, nameEn: tag, nameHi: tag, examBodyId: body.id } });
  const names = { nameHi: tag, nameEn: tag };
  const course = await prisma.course.create({ data: { code: tag, titleHi: tag, titleEn: tag, stateId: state.id, examId: exam.id, status: 'ACTIVE', visibility: 'PUBLIC' } });
  const topic = await prisma.topic.create({ data: { ...names, chapter: { create: { ...names, subject: { create: { ...names, courseId: course.id } } } } } });
  const lesson = async (freePreview: boolean) => {
    const { id } = await prisma.lesson.create({ data: { topicId: topic.id, lessonType: 'VIDEO', freePreview } });
    const v = await prisma.lessonVersion.create({ data: { lessonId: id, versionNumber: 1, status: 'PUBLISHED', titleHi: tag, titleEn: tag, createdBy: 'test' } });
    await prisma.lesson.update({ where: { id }, data: { currentVersionId: v.id } });
    return id;
  };
  const made = await prisma.test.create({ data: { examId: exam.id, type: 'TOPIC', titleHi: tag, titleEn: tag, freeDemo: true, createdBy: 'test' } });
  const demo = await prisma.testVersion.create({ data: { testId: made.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy: 'test', publishedAt: new Date() } });
  // A test with no questions is never shown to students.
  const { subjectId } = await prisma.chapter.findUniqueOrThrow({ where: { id: topic.chapterId } });
  const question = await prisma.question.create({ data: { subjectId, duplicateFingerprint: tag, createdBy: 'test' } });
  const asked = await prisma.questionVersion.create({ data: { questionId: question.id, versionNumber: 1, status: 'PUBLISHED', type: 'SINGLE_CHOICE', textEn: tag, options: [], correctAnswer: {}, createdBy: 'test' } });
  const section = await prisma.testSection.create({ data: { testVersionId: demo.id, ...names } });
  await prisma.testQuestion.create({ data: { testSectionId: section.id, questionVersionId: asked.id } });
  world = { org: org.id, course: course.id, preview: await lesson(true), paidLesson: await lesson(false), demo: demo.id };
}, 60_000);
beforeEach(() => {
  let n = 0;
  razorpay.mockReset().mockImplementation(async (_m: string, path: string) => ({ id: `${path.split('/')[1]}_${tag}_${Date.now()}_${n++}`, short_url: 'https://pay.example' }));
  emails.mockReset();
  Object.assign(on, { one_student_plan: true, self_learning: true, parent_pays: true, sign_in_options: true, student_tutor: true, tutor_spend_guard: false, tutor_parent_consent: false });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

it('gives 30 free days at sign-up, and a changed setting only to students who start later', async () => {
  const me = await student('new');
  const now = await stands(me);
  expect(now).toMatchObject({ state: 'FREE', paused: false, renews: false });
  near(now!.endsAt, new Date(Date.now() + 30 * DAY));
  expect(now!.freeUntil).toBe(now!.endsAt);
  expect(await logs(me, 'student_plan.free_days_started')).toHaveLength(1);
  try {
    await prisma.studentSubscriptionPlan.update({ where: { code: 'FREE' }, data: { freeDays: 45 } });
    near((await stands(await student('later')))!.endsAt, new Date(Date.now() + 45 * DAY));
    expect((await stands(me))!.endsAt).toBe(now!.endsAt);
  } finally {
    await prisma.studentSubscriptionPlan.update({ where: { code: 'FREE' }, data: { freeDays: 30 } });
  }
  expect(await uses(me)).toEqual(OPEN);
});

it('students already here start on launch day, not on their sign-up day', async () => {
  on.one_student_plan = false;
  const me = await student('old');
  await prisma.user.update({ where: { id: me.userId }, data: { createdAt: new Date(Date.now() - 300 * DAY) } });
  expect(await stands(me)).toBeNull();
  await reminders.sweep();
  expect(await prisma.studentFreeDays.count({ where: { userId: me.userId } })).toBe(0);
  on.one_student_plan = true;
  await reminders.sweep();
  near((await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } })).endsAt, new Date(Date.now() + 30 * DAY));
});

it('after the free days lessons, tests and the tutor wait; bought items and records stay open', async () => {
  const me = await student('ended', { locale: 'hi' });
  const quiz = (await api('post', 'student/my-quizzes', me.cookie).send({ title: 'Mine' }).expect(201)).body.data;
  await api('post', `student/my-quizzes/${quiz.id}/questions`, me.cookie).send({ type: 'SINGLE_CHOICE', text: '2+2', options: [{ key: 'A', text: '4' }, { key: 'B', text: '5' }], correctAnswer: ['A'] }).expect(201);
  await api('post', `student/tests/${world.demo}/attempts`, me.cookie).expect(201); // still running
  await freeEnds(me, -0.01);
  expect(await stands(me)).toMatchObject({ state: 'FREE_ENDED', paused: true, freeUntil: null });
  expect(await uses(me)).toEqual({ ...PAUSED, test: 'OK' }); // a test already begun can be finished
  await prisma.attempt.updateMany({ where: { studentId: me.userId }, data: { status: 'ABANDONED' as never } }).catch(() => prisma.attempt.deleteMany({ where: { studentId: me.userId } }));
  expect(await uses(me)).toEqual(PAUSED);
  expect(await codeOf(api('post', `student/my-quizzes/${quiz.id}/attempts`, me.cookie))).toBe('PLAN_ENDED');
  const refused = await api('post', 'agent/chat', me.cookie).send({ message: 'भिन्न क्या है?' });
  expect(refused.body.error.message).toContain('मुफ़्त दिन पूरे हो गए');
  expect(await prisma.agentChatMessage.count({ where: { chat: { userId: me.userId } } })).toBe(0);
  // Someone in danger is always answered.
  const help = await api('post', 'agent/chat', me.cookie).send({ message: 'I want to kill myself' }).expect(201);
  expect(help.body.data.reply).toContain('14416');

  const lesson = (id: string) => api('get', `student/lessons/${id}`, me.cookie).expect(200).then((r) => r.body.data);
  expect(await lesson(world.preview)).toMatchObject({ accessible: false, planEnded: true });
  const listed = async () => (await api('get', 'student/tests', me.cookie).expect(200)).body.data.find((t: { testVersionId: string }) => t.testVersionId === world.demo);
  expect(await listed()).toMatchObject({ accessible: false });
  for (const path of ['auth/me/profile', 'student/study-plan/today', 'student/my-quizzes', 'student/notifications', 'self-learning/plans']) {
    const res = await api('get', path, me.cookie);
    if (res.status !== 404) expect(res.status).toBe(200);
  }
  const item = await prisma.product.create({ data: { kind: 'LESSON', accessType: 'PAID', titleHi: tag, titleEn: tag, priceMinor: 900, lessonId: world.paidLesson, active: true } });
  await prisma.entitlement.create({ data: { userId: me.userId, productId: item.id, lessonId: world.paidLesson, source: 'PURCHASE', status: 'ACTIVE', accessType: 'PAID' } });
  expect(await lesson(world.paidLesson)).toMatchObject({ accessible: true, planEnded: false });
  expect(await codeOf(api('post', `student/lessons/${world.paidLesson}/playback-token`, me.cookie))).toBe('ASSET_NOT_READY');

  // Off means as before.
  on.one_student_plan = false;
  expect(await stands(me)).toBeNull();
  expect(await uses(me)).toEqual(OPEN);
});

it('institute students and anyone with Pro or Plus are never paused', async () => {
  const theirs = await student('institute', { orgId: world.org });
  await prisma.studentFreeDays.deleteMany({ where: { userId: theirs.userId } });
  expect(await stands(theirs)).toBeNull();
  await reminders.sweep();
  expect(await prisma.studentFreeDays.count({ where: { userId: theirs.userId } })).toBe(0);
  await freeEnds(theirs, -5);
  expect(await uses(theirs)).toEqual(OPEN);

  const me = await student('pro');
  const pro = await prisma.product.create({ data: { kind: 'SUBSCRIPTION', accessType: 'SUBSCRIPTION', titleHi: tag, titleEn: tag, priceMinor: 29900, validityDays: 30, active: false } });
  await prisma.entitlement.create({ data: { userId: me.userId, productId: pro.id, source: 'PURCHASE', status: 'ACTIVE', accessType: 'SUBSCRIPTION', endsAt: new Date(Date.now() + 5 * DAY) } });
  await freeEnds(me, -5);
  expect(await stands(me)).toMatchObject({ state: 'ACTIVE', paused: false });
});

it('reminds 3 days before, 1 day before and on the day, once each', async () => {
  const me = await student('remind', { locale: 'hi', isMinor: true });
  await freeEnds(me, 10);
  await reminders.sweep();
  expect(await told(me)).toEqual([]);
  for (const [days, count] of [[3, 1], [1, 2], [0, 3]] as const) {
    // The same end date throughout, as in real life: only the clock moves.
    const { endsAt } = await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } });
    await freeEnds(me, days === 0 ? -0.0001 : days);
    await prisma.studentPlanReminder.updateMany({ where: { userId: me.userId, endsAt }, data: { endsAt: (await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } })).endsAt } });
    await Promise.all([reminders.sweep(), reminders.sweep()]); // two API copies
    await reminders.sweep();
    expect(await told(me)).toHaveLength(count);
    expect(mailed(me)).toHaveLength(count);
  }
  const titles = await told(me);
  expect(titles[0]).toMatch(/^Your free days end on /);
  expect(titles.slice(1)).toEqual(['Your free days end tomorrow', 'Your free days have ended']);
  const last = mailed(me).at(-1);
  expect(last).toMatchObject({ locale: 'hi', track: { planReminder: { userId: me.userId, kind: 'FREE_0' } } });
  expect(last.html).toContain('/hi/self-learning/plans');
  expect(last.html).toContain('अभिभावक');
  expect((await logs(me, 'student_plan.reminder_sent')).map((l) => (l.after as { kind: string }).kind)).toEqual(['FREE_3', 'FREE_1', 'FREE_0']);
  expect(await logs(me, 'student_plan.free_days_ended')).toHaveLength(1);
});

it('respects turned-off reminders and says so in the log', async () => {
  const quiet = await student('quiet');
  const noMail = await student('nomail');
  await prisma.notificationPreference.create({ data: { userId: quiet.userId, mutedCategories: ['EXPIRY'] } });
  await prisma.notificationPreference.create({ data: { userId: noMail.userId, emailEnabled: false, mutedCategories: [] } });
  await freeEnds(quiet, 1);
  await freeEnds(noMail, 1);
  await reminders.sweep();
  expect([await told(quiet), mailed(quiet)]).toEqual([[], []]);
  expect((await logs(quiet, 'student_plan.reminder_sent'))[0]!.after).toMatchObject({ inApp: false, email: 'TURNED_OFF' });
  expect([(await told(noMail)).length, mailed(noMail)]).toEqual([1, []]);
});

it('paying during the free days opens the plan now and loses none of them', async () => {
  const me = await student('early');
  await freeEnds(me, 12);
  const { endsAt } = await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } });
  const { orderId } = await pay(me, 'CLASS', 1);
  expect(await stands(me)).toMatchObject({ state: 'ACTIVE', paused: false, freeUntil: endsAt.toISOString() });
  near((await mine(me)).currentPeriodEnd, addMonths(endsAt, 1));
  // Autopay at checkout would charge today and lose the free days.
  const other = await student('earlyauto');
  await api('post', 'self-learning/plans/buy', other.cookie).send({ planId: plan.CLASS!.id, months: 1, autopay: true }).expect(409);
  // No "free days are ending" for someone who has paid.
  await freeEnds(me, 1);
  await reminders.sweep();
  expect(await told(me)).toEqual([]);
  // A refund brings back the free days, not a free plan.
  const payment = await prisma.payment.findFirstOrThrow({ where: { orderId } });
  await prisma.studentFreeDays.update({ where: { userId: me.userId }, data: { endsAt } });
  await payments.refund({ userId: 'seed-super-admin', roleKeys: ['SUPER_ADMIN'] } as never, { paymentId: payment.id });
  expect(await stands(me)).toMatchObject({ state: 'FREE', endsAt: endsAt.toISOString() });
});

it('a paid plan: reminders 7, 3 and 1 days before, 3 more days, then it waits until renewed', async () => {
  const me = await student('paid');
  await freeEnds(me, -60);
  await pay(me, 'SUBJECT', 1, { subject: 'MATHS' });
  const seen: number[] = [];
  for (const days of [9, 7, 3, 1]) {
    await planEnds(me, days);
    await reminders.sweep();
    seen.push((await told(me)).length);
  }
  expect(seen).toEqual([0, 1, 2, 3]);
  expect((await told(me)).at(-1)).toBe(`Your ${plan.SUBJECT!.nameEn} plan ends tomorrow`);
  await planEnds(me, -1);
  await reminders.sweep();
  await reminders.sweep();
  expect(await stands(me)).toMatchObject({ state: 'GRACE', paused: false });
  expect(await uses(me)).toEqual(OPEN);
  expect(await logs(me, 'student_plan.grace_started')).toHaveLength(1);
  await prisma.attempt.deleteMany({ where: { studentId: me.userId } });
  await planEnds(me, -3.1);
  await reminders.sweep();
  expect(await stands(me)).toMatchObject({ state: 'ENDED', paused: true });
  expect(await uses(me)).toEqual(PAUSED);
  expect(await logs(me, 'student_plan.paused')).toHaveLength(1);
  await pay(me, 'SUBJECT', 1, { subject: 'MATHS' });
  expect(await uses(me)).toEqual(OPEN);
});

it('no renewal reminder when autopay or a next plan carries on, and the next plan starts by itself', async () => {
  const me = await student('next');
  await freeEnds(me, -60);
  await pay(me, 'SUBJECT', 1, { subject: 'MATHS' });
  await planEnds(me, 2);
  await pay(me, 'CLASS', 1);
  expect(await stands(me)).toMatchObject({ state: 'ACTIVE', renews: true });
  await reminders.sweep();
  expect(await told(me)).toEqual([]);
  await planEnds(me, -0.01);
  await prisma.studentPlanPurchase.updateMany({ where: { userId: me.userId, appliedAt: null }, data: { startsAt: new Date(Date.now() - 1000) } });
  await reminders.sweep();
  expect(await prisma.studentSubscription.findUniqueOrThrow({ where: { userId: me.userId } })).toMatchObject({ planId: plan.CLASS!.id });
  expect(await told(me)).toEqual([]);
});

it('turns autopay on for a paid plan: nothing now, the shown price from the day it ends', async () => {
  const me = await student('auto');
  await freeEnds(me, -60);
  await pay(me, 'CLASS', 3);
  const { autopayOffer, currentPeriodEnd } = await mine(me);
  // Three months carry on month by month.
  expect(autopayOffer).toEqual({ amountMinor: plan.CLASS!.priceMonthlyMinor, months: 1, firstChargeAt: currentPeriodEnd });
  const open = async () => (await api('post', 'self-learning/plans/autopay', me.cookie).expect(201)).body.data as AutopayCheckout;
  const made = await open();
  expect((await open()).providerId).toBe(made.providerId);
  expect(razorpay).toHaveBeenCalledWith('POST', '/plans', expect.objectContaining({ period: 'monthly', item: expect.objectContaining({ amount: plan.CLASS!.priceMonthlyMinor }) }));
  expect(razorpay).toHaveBeenCalledWith('POST', '/subscriptions', expect.objectContaining({ start_at: Math.floor(new Date(currentPeriodEnd!).getTime() / 1000) }));
  expect((await mine(me)).autopay).toBe(false); // not until it is approved

  const verify = (id: string) => api('post', 'self-learning/plans/subscribe/verify', me.cookie).send({ subscriptionId: id, razorpayPaymentId: 'pay_a', razorpaySignature: sign(`pay_a|${id}`) });
  await verify(made.providerId).expect(201);
  await webhook('subscription.authenticated', { subscription: { entity: { id: made.providerId } } });
  await verify(made.providerId).expect(201);
  expect(await mine(me)).toMatchObject({ autopay: true, months: 3, currentPeriodEnd, autopayOffer: null });
  expect(await logs(me, 'self_learning.autopay_on')).toHaveLength(1);
  await api('post', 'self-learning/plans/autopay', me.cookie).expect(409);

  await planEnds(me, 0);
  const next = Math.floor(addMonths(new Date(), 1).getTime() / 1000);
  await webhook('subscription.charged', { subscription: { entity: { id: made.providerId, current_end: next } } });
  expect(await mine(me)).toMatchObject({ status: 'ACTIVE', months: 1, autopay: true, currentPeriodEnd: new Date(next * 1000).toISOString() });
  expect(await logs(me, 'self_learning.plan_renewed')).toHaveLength(1);
  await api('post', 'self-learning/plans/cancel', me.cookie).expect(201);
  expect(await mine(me)).toMatchObject({ status: 'ACTIVE', autopay: false });
});

it('an autopay approved after the plan changed is cancelled before it can charge', async () => {
  const me = await student('stale');
  await freeEnds(me, -60);
  await pay(me, 'CLASS', 1);
  const made = (await api('post', 'self-learning/plans/autopay', me.cookie).expect(201)).body.data as AutopayCheckout;
  await pay(me, 'CLASS', 1);
  await webhook('subscription.authenticated', { subscription: { entity: { id: made.providerId } } });
  expect(razorpay).toHaveBeenCalledWith('POST', `/subscriptions/${made.providerId}/cancel`, {});
  expect((await mine(me)).autopay).toBe(false);

  const child = await student('kid', { isMinor: true, dateOfBirth: new Date(Date.now() - 12 * 365 * DAY) });
  await prisma.studentSubscription.create({ data: { userId: child.userId, planId: plan.CLASS!.id, billingCycle: 'MONTHLY', status: 'ACTIVE', months: 1, currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 20 * DAY) } });
  expect((await mine(child)).autopayOffer).toBeNull();
  expect(await codeOf(api('post', 'self-learning/plans/autopay', child.cookie))).toBe('PARENT_PAYMENT_REQUIRED');
});

it('free days stop counting while the switch is off', async () => {
  const me = await student('held');
  await freeEnds(me, 8);
  await holdFreeDays(prisma, false);
  await prisma.studentFreeDays.update({ where: { userId: me.userId }, data: { heldAt: new Date(Date.now() - 60 * DAY) } });
  await holdFreeDays(prisma, true);
  const after = await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } });
  near(after.endsAt, new Date(Date.now() + 68 * DAY));
  expect(after.heldAt).toBeNull();
});
