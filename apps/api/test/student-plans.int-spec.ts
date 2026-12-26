/**
 * One student plan — buying a plan once for 1, 3 or 12 months, what it opens,
 * and what happens when it ends, is bought again, changed or refunded. The real
 * API and database run; only Razorpay's own answers are faked.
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
import { PLAN_MONTHS, planPriceMinor, type BuyStudentPlanResult, type MyStudentSubscriptionView, type StudentSubscriptionPlanView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { addMonths } from '../src/billing/student-plan.util';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { EntitlementService } from '../src/payments/entitlement.service';
import { PaymentsService } from '../src/payments/payments.service';
import { RazorpayService } from '../src/payments/razorpay.service';

const prisma = new PrismaClient();
const tag = `plans-${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;
const on: Record<string, boolean> = {};
const razorpay = jest.fn();
const emails = jest.fn();
let app: INestApplication;
let access: EntitlementService;
let payments: PaymentsService;
let plan: Record<string, StudentSubscriptionPlanView>;
/** RajyaRank's own courses for two exams, and an institute's for the first. */
let world: { examA: string; examB: string; ownA: string; ownB: string; institute: string };

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post' | 'patch', path: string, cookie = '') =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string, profile: object = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { id, userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  // Free days are tested in student-plan-reminders. Here they are over.
  const over = { startsAt: new Date(Date.now() - 40 * DAY), endsAt: new Date(Date.now() - 10 * DAY) };
  await prisma.studentFreeDays.upsert({ where: { userId }, update: over, create: { userId, ...over } });
  return { userId, cookie, profileId: id };
}
type Student = Awaited<ReturnType<typeof student>>;
const sign = (text: string, key = 'secret') => createHmac('sha256', key).update(text).digest('hex');
const buy = (me: Student, code: string, months: number, more: object = {}) => api('post', 'self-learning/plans/buy', me.cookie).send({ planId: plan[code]!.id, months, ...more });
/** Opens the payment and pays it, the way the browser does. */
async function pay(me: Student, code: string, months: number, more: object = {}) {
  const made = (await buy(me, code, months, more).expect(201)).body.data as Extract<BuyStudentPlanResult, { kind: 'ORDER' }>;
  expect(made.kind).toBe('ORDER');
  await api('post', 'payments/razorpay/verify', me.cookie).send({ orderId: made.orderId, razorpayPaymentId: `pay_${made.orderId}`, razorpaySignature: sign(`${made.providerId}|pay_${made.orderId}`) }).expect(201);
  return made;
}
const mine = async (me: Student): Promise<MyStudentSubscriptionView | null> => (await api('get', 'self-learning/plans/mine', me.cookie).expect(200)).body.data;
const row = (me: Student) => prisma.studentSubscription.findUniqueOrThrow({ where: { userId: me.userId } });
const endsInDays = (me: Student, days: number) => prisma.studentSubscription.update({ where: { userId: me.userId }, data: { currentPeriodStart: new Date(Date.now() - 40 * DAY), currentPeriodEnd: new Date(Date.now() + days * DAY) } });
const opens = async (me: Student) => ({
  ownA: await access.hasCourseAccess(me.userId, world.ownA),
  ownB: await access.hasCourseAccess(me.userId, world.ownB),
  institute: await access.hasCourseAccess(me.userId, world.institute),
});
const near = (d: Date | string | null, expected: Date) => expect(Math.abs(new Date(d!).getTime() - expected.getTime())).toBeLessThan(60_000);
const webhook = (event: string, payload: object) => {
  const raw = JSON.stringify({ event, payload });
  return payments.handleWebhook(raw, sign(raw, 'hook'), randomUUID());
};

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const isOn = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  (moduleRef.get(RazorpayService) as unknown as { request: object }).request = razorpay;
  jest.spyOn(moduleRef.get(NotifierService), 'sendEmail').mockImplementation(emails);
  access = moduleRef.get(EntitlementService);
  payments = moduleRef.get(PaymentsService);
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();

  plan = Object.fromEntries((await prisma.studentSubscriptionPlan.findMany()).map((p) => [p.code, p as StudentSubscriptionPlanView]));
  const [state, body, org] = await Promise.all([prisma.state.findFirstOrThrow(), prisma.examBody.findFirstOrThrow(), prisma.organization.create({ data: { name: tag, code: tag } })]);
  const exam = (n: string) => prisma.exam.create({ data: { code: `${tag}-${n}`, nameEn: `Exam ${n}`, nameHi: `परीक्षा ${n}`, examBodyId: body.id } });
  const [a, b] = [await exam('A'), await exam('B')];
  const course = (n: string, examId: string, orgId: string | null) => prisma.course.create({ data: { code: `${tag}-${n}`, titleHi: n, titleEn: n, stateId: state.id, examId, orgId, status: 'ACTIVE', visibility: 'PUBLIC' } });
  world = { examA: a.id, examB: b.id, ownA: (await course('ownA', a.id, null)).id, ownB: (await course('ownB', b.id, null)).id, institute: (await course('inst', a.id, org.id)).id };
}, 60_000);
beforeEach(() => {
  let n = 0;
  razorpay.mockReset().mockImplementation(async (_m: string, path: string) => ({ id: `${path.split('/')[1]}_${tag}_${Date.now()}_${n++}`, short_url: 'https://pay.example' }));
  emails.mockReset();
  Object.assign(on, { one_student_plan: true, self_learning: true, parent_pays: true, sign_in_options: true });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

it('charges exactly the price on the card for 1, 3 and 12 months, and sets the end date', async () => {
  for (const months of PLAN_MONTHS) {
    const me = await student(`len${months}`);
    const card = planPriceMinor(plan.CLASS!, months)!;
    expect(await opens(me)).toEqual({ ownA: false, ownB: false, institute: false });
    const made = await pay(me, 'CLASS', months);
    expect(made.amountMinor).toBe(card);
    expect(razorpay).toHaveBeenCalledWith('POST', '/orders', expect.objectContaining({ amount: card }));
    const now = new Date();
    expect(await mine(me)).toMatchObject({ planCode: 'CLASS', status: 'ACTIVE', months, autopay: false, examAccess: 'ALL_EXAMS', next: null, graceEndsAt: null });
    near((await row(me)).currentPeriodEnd, addMonths(now, months));
    expect(await prisma.auditLog.count({ where: { actorUserId: me.userId, action: 'self_learning.plan_paid' } })).toBe(1);
  }
});

it('opens what each plan includes, and never an institute’s course', async () => {
  const [cls, one, maths, early] = [await student('cls'), await student('one'), await student('maths'), await student('early')];
  await pay(cls, 'CLASS', 1);
  await pay(one, 'SUBJECT', 1, { examId: world.examA });
  await pay(maths, 'SUBJECT', 1, { subject: 'MATHS' });
  await pay(early, 'EARLY_YEARS', 1);
  expect(await opens(cls)).toEqual({ ownA: true, ownB: true, institute: false });
  expect(await opens(one)).toEqual({ ownA: true, ownB: false, institute: false });
  expect(await opens(maths)).toEqual({ ownA: false, ownB: false, institute: false });
  expect(await opens(early)).toEqual({ ownA: false, ownB: false, institute: false });
  expect(await access.hasAnyActiveSubscription(cls.userId)).toBe(true);
  expect(await access.hasAnyActiveSubscription(maths.userId)).toBe(false);
  expect(await mine(maths)).toMatchObject({ subject: 'MATHS', examNameEn: null });
  const reached = await access.entitledUserIdsForCourse(world.ownA, world.examA);
  expect(reached).toEqual(expect.arrayContaining([cls.userId, one.userId]));
  expect(reached).not.toContain(maths.userId);
  expect(await access.entitledUserIdsForCourse(world.institute, world.examA)).not.toContain(cls.userId);
  // Turning the switch off takes nothing from someone who has paid.
  on.one_student_plan = false;
  expect(await opens(cls)).toEqual({ ownA: true, ownB: true, institute: false });
});

it('asks for one exam or one subject, and refuses what isn’t sold', async () => {
  const me = await student('ask');
  await buy(me, 'SUBJECT', 1).expect(409);
  await buy(me, 'SUBJECT', 1, { examId: world.examA, subject: 'MATHS' }).expect(409);
  await buy(me, 'SUBJECT', 1, { examId: 'no-such-exam' }).expect(409);
  await buy(me, 'EARLY_YEARS', 12).expect(409); // has no 12-month price
  await buy(me, 'FAMILY', 1).expect(404); // until parents can add children
  await buy(me, 'FREE', 1).expect(404);
  await buy(me, 'CLASS', 2).expect(422);
  on.one_student_plan = false;
  await buy(me, 'CLASS', 1).expect(409);
  expect(razorpay).not.toHaveBeenCalled();
});

it('trying again pays for the same order, and a wrong signature gives nothing', async () => {
  const me = await student('retry');
  const first = (await buy(me, 'CLASS', 3).expect(201)).body.data;
  const again = (await buy(me, 'CLASS', 3).expect(201)).body.data;
  expect(again.orderId).toBe(first.orderId);
  await api('post', 'payments/razorpay/verify', me.cookie).send({ orderId: first.orderId, razorpayPaymentId: 'pay_1', razorpaySignature: 'bad' }).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
  expect(await mine(me)).toBeNull();
});

it('counts one payment once, from the browser and both webhooks together', async () => {
  const me = await student('race');
  const made = (await buy(me, 'CLASS', 1).expect(201)).body.data;
  const entity = { payment: { entity: { id: `pay9_${tag}`, order_id: made.providerId } } };
  await Promise.all([
    webhook('payment.captured', entity),
    webhook('order.paid', entity),
    api('post', 'payments/razorpay/verify', me.cookie).send({ orderId: made.orderId, razorpayPaymentId: `pay9_${tag}`, razorpaySignature: sign(`${made.providerId}|pay9_${tag}`) }).expect(201),
  ]);
  near((await row(me)).currentPeriodEnd, addMonths(new Date(), 1));
  // The money was marked received but the plan never started: the next webhook starts it.
  await prisma.studentPlanPurchase.update({ where: { orderId: made.orderId }, data: { appliedAt: null, startsAt: null, endsAt: null } });
  await prisma.studentSubscription.delete({ where: { userId: me.userId } });
  await webhook('order.paid', entity);
  expect(await mine(me)).toMatchObject({ planCode: 'CLASS', status: 'ACTIVE' });
});

it('buying the same plan again adds the time after the current end', async () => {
  const me = await student('again');
  await pay(me, 'CLASS', 1);
  await endsInDays(me, 10);
  const end = (await row(me)).currentPeriodEnd!;
  await pay(me, 'CLASS', 3);
  near((await row(me)).currentPeriodEnd, addMonths(end, 3));
});

it('a different plan waits, starts when the current one ends, and only one can wait', async () => {
  const me = await student('switch');
  await pay(me, 'SUBJECT', 1, { examId: world.examA });
  await endsInDays(me, 5);
  const end = (await row(me)).currentPeriodEnd!;
  await pay(me, 'CLASS', 1);
  expect(await mine(me)).toMatchObject({ planCode: 'SUBJECT', next: { months: 1, startsAt: end.toISOString() } });
  expect(await opens(me)).toMatchObject({ ownA: true, ownB: false });
  await buy(me, 'CLASS', 1).expect(409);

  const over = await endsInDays(me, -1);
  expect(await opens(me)).toMatchObject({ ownA: true, ownB: true });
  expect(await mine(me)).toMatchObject({ planCode: 'CLASS', next: null });
  near((await row(me)).currentPeriodEnd, addMonths(over.currentPeriodEnd!, 1));
});

it('stays open 3 days after the end, then closes; paying again opens it', async () => {
  const me = await student('grace');
  await pay(me, 'CLASS', 1);
  await endsInDays(me, -2);
  expect(await opens(me)).toMatchObject({ ownA: true });
  expect(await mine(me)).toMatchObject({ status: 'ACTIVE', graceEndsAt: expect.any(String) });
  await endsInDays(me, -4);
  expect(await opens(me)).toMatchObject({ ownA: false });
  expect(await mine(me)).toMatchObject({ status: 'EXPIRED', graceEndsAt: null });
  await pay(me, 'CLASS', 1);
  expect(await opens(me)).toMatchObject({ ownA: true });
  near((await row(me)).currentPeriodEnd, addMonths(new Date(), 1));
});

it('a refund takes back only the time it paid for', async () => {
  const admin = { userId: 'seed-super-admin', roleKeys: ['SUPER_ADMIN'] } as never;
  const paymentOf = async (orderId: string) => (await prisma.payment.findFirstOrThrow({ where: { orderId } })).id;
  const me = await student('refund');
  const first = await pay(me, 'CLASS', 1);
  const end = (await row(me)).currentPeriodEnd!;
  const second = await pay(me, 'CLASS', 3);
  await payments.refund(admin, { paymentId: await paymentOf(second.orderId) });
  near((await row(me)).currentPeriodEnd, end);
  await payments.refund(admin, { paymentId: await paymentOf(first.orderId) });
  expect(await opens(me)).toMatchObject({ ownA: false });

  const other = await student('refundorder'); // the first payment refunded first
  const [a, b] = [await pay(other, 'CLASS', 1), await pay(other, 'CLASS', 3)];
  for (const p of [a, b]) await payments.refund(admin, { paymentId: await paymentOf(p.orderId) });
  expect(await opens(other)).toMatchObject({ ownA: false });

  const waiting = await student('refundwait');
  await pay(waiting, 'SUBJECT', 1, { subject: 'MATHS' });
  const next = await pay(waiting, 'CLASS', 1);
  await payments.refund(admin, { paymentId: await paymentOf(next.orderId) });
  expect(await mine(waiting)).toMatchObject({ planCode: 'SUBJECT', next: null });
});

it('old Pro and Plus keep working, new ones can’t be bought or seen', async () => {
  const pro = await prisma.product.create({ data: { kind: 'SUBSCRIPTION', accessType: 'SUBSCRIPTION', titleHi: tag, titleEn: tag, priceMinor: 29900, validityDays: 30, active: true } });
  const me = await student('oldpro');
  await prisma.entitlement.create({ data: { userId: me.userId, productId: pro.id, source: 'PURCHASE', status: 'ACTIVE', accessType: 'SUBSCRIPTION', endsAt: new Date(Date.now() + 5 * DAY) } });
  expect(await opens(me)).toEqual({ ownA: true, ownB: true, institute: true });
  const buyer = await student('newpro');
  const listed = async () => (await api('get', 'products').expect(200)).body.data.some((p: { id: string }) => p.id === pro.id);
  await api('post', 'orders', buyer.cookie).send({ productId: pro.id }).expect(409);
  expect(await listed()).toBe(false);
  on.one_student_plan = false;
  expect(await listed()).toBe(true);
  await api('post', 'orders', buyer.cookie).send({ productId: pro.id }).expect(201);
  await prisma.product.update({ where: { id: pro.id }, data: { active: false } });
});

it('someone on the old autopay keeps it, and moving over stops it without losing paid days', async () => {
  const me = await student('oldautopay');
  const end = new Date(Date.now() + 12 * DAY);
  await prisma.studentSubscription.create({ data: { userId: me.userId, planId: plan.CLASS!.id, billingCycle: 'MONTHLY', status: 'ACTIVE', razorpaySubscriptionId: `sub_${tag}`, currentPeriodStart: new Date(), currentPeriodEnd: end } });
  expect(await mine(me)).toMatchObject({ planCode: 'CLASS', months: null, autopay: true });
  expect(await opens(me)).toMatchObject({ ownA: false }); // the old price never included exams
  await buy(me, 'CLASS', 1).expect(409);
  await api('post', 'self-learning/plans/cancel', me.cookie).expect(201);
  expect(razorpay).toHaveBeenCalledWith('POST', `/subscriptions/sub_${tag}/cancel`, {});
  await webhook('subscription.cancelled', { subscription: { entity: { id: `sub_${tag}` } } });
  expect(await mine(me)).toMatchObject({ status: 'ACTIVE', autopay: false, currentPeriodEnd: end.toISOString() });
  await pay(me, 'CLASS', 1);
  expect(await mine(me)).toMatchObject({ months: null, next: { months: 1 } });
});

it('autopay only when asked for, at the same price, and turning it off keeps the plan', async () => {
  const me = await student('autopay');
  await buy(me, 'CLASS', 3, { autopay: true }).expect(409);
  const made = (await buy(me, 'CLASS', 1, { autopay: true }).expect(201)).body.data as BuyStudentPlanResult;
  expect(made).toMatchObject({ kind: 'SUBSCRIPTION', amountMinor: plan.CLASS!.priceMonthlyMinor });
  await api('post', 'self-learning/plans/subscribe/verify', me.cookie).send({ subscriptionId: made.providerId, razorpayPaymentId: 'pay_2', razorpaySignature: sign(`pay_2|${made.providerId}`) }).expect(201);
  expect(await mine(me)).toMatchObject({ status: 'ACTIVE', months: 1, autopay: true, examAccess: 'ALL_EXAMS' });
  expect(await opens(me)).toMatchObject({ ownA: true });
  await api('post', 'self-learning/plans/cancel', me.cookie).expect(201);
  expect(await mine(me)).toMatchObject({ status: 'ACTIVE', autopay: false });
  await api('post', 'self-learning/plans/cancel', me.cookie).expect(409);
  // The old way of subscribing is closed, and can't replace paid time.
  await api('post', 'self-learning/plans/subscribe', me.cookie).send({ planId: plan.SUBJECT!.id, billingCycle: 'MONTHLY' }).expect(409);
  await api('post', 'self-learning/plans/subscribe', me.cookie).send({ planId: plan.FREE!.id, billingCycle: 'MONTHLY' }).expect(409);
});

it('a parent sees the same prices, can pick another length, and pays once', async () => {
  const child = await student('child', { isMinor: true, dateOfBirth: new Date(Date.now() - 12 * 365 * DAY) });
  await prisma.parentConsent.create({ data: { studentId: child.profileId, parentPhone: '', parentEmail: 'parent@example.com', otpVerifiedAt: new Date(), verifiedBy: 'EMAIL' } });
  expect((await buy(child, 'CLASS', 1)).body.error.code).toBe('PARENT_PAYMENT_REQUIRED');
  const asked = await api('post', 'student/parent-payments', child.cookie).send({ planId: plan.SUBJECT!.id, months: 1, subject: 'MATHS' }).expect(201);
  expect(asked.body.data).toMatchObject({ months: 1, billingCycle: null, titleEn: `${plan.SUBJECT!.nameEn} plan (Maths), 1 month` });
  const token = /\/pay#([\w-]+)/.exec(emails.mock.calls.at(-1)![0].html)![1]!;
  const view = (await api('post', 'parent-payments/view').send({ token }).expect(200)).body.data;
  expect(view).toMatchObject({ open: true, billingCycle: null, amountMinor: plan.SUBJECT!.priceMonthlyMinor });
  expect(view.plan.options).toEqual(PLAN_MONTHS.map((months) => ({ months, amountMinor: planPriceMinor(plan.SUBJECT!, months) })));
  const one = (await api('post', 'parent-payments/checkout').send({ token }).expect(201)).body.data;
  const three = (await api('post', 'parent-payments/checkout').send({ token, months: 3 }).expect(201)).body.data;
  expect(three).toMatchObject({ kind: 'ORDER', amountMinor: plan.SUBJECT!.priceQuarterlyMinor });
  expect(one.providerId).not.toBe(three.providerId);
  await api('post', 'parent-payments/confirm').send({ token, providerId: three.providerId, razorpayPaymentId: `pay3_${tag}`, razorpaySignature: sign(`${three.providerId}|pay3_${tag}`) }).expect(200);
  expect(await mine(child)).toMatchObject({ planCode: 'SUBJECT', months: 3, subject: 'MATHS', autopay: false });
  expect((await api('post', 'parent-payments/view').send({ token })).body.data).toEqual({ open: false });
  expect((await api('get', 'student/parent-payments', child.cookie)).body.data).toEqual([]);
});

it('only someone who manages payments can change a plan, and it is written down', async () => {
  const me = await student('nosy');
  const EARLY = plan.EARLY_YEARS!;
  await api('get', 'admin/student-plans/settings', me.cookie).expect(403);
  await api('patch', `admin/student-plans/settings/${EARLY.id}`, me.cookie).send({ priceQuarterlyMinor: 100 }).expect(403);
  const { StudentPlansService } = await import('../src/student-plans/student-plans.service');
  const plans = app.get(StudentPlansService, { strict: false });
  const admin = { userId: 'seed-super-admin', roleKeys: ['SUPER_ADMIN'] } as never;
  await expect(plans.updateSettings(admin, plan.FREE!.id, { priceMonthlyMinor: 100 })).rejects.toMatchObject({ code: 'CONFLICT' });
  await expect(plans.updateSettings(admin, EARLY.id, { priceMonthlyMinor: 0 })).rejects.toMatchObject({ code: 'CONFLICT' });
  try {
    await plans.updateSettings(admin, EARLY.id, { priceQuarterlyMinor: 28800 });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'student_plan.settings_updated', targetId: EARLY.id }, orderBy: { createdAt: 'desc' } });
    expect(log).toMatchObject({ before: { priceQuarterlyMinor: EARLY.priceQuarterlyMinor }, after: { priceQuarterlyMinor: 28800 } });
    expect((await pay(me, 'EARLY_YEARS', 3)).amountMinor).toBe(28800);
  } finally {
    await prisma.studentSubscriptionPlan.update({ where: { id: EARLY.id }, data: { priceQuarterlyMinor: EARLY.priceQuarterlyMinor } });
  }
});

it('adding months never skips past a short month', () => {
  expect(addMonths(new Date('2027-01-31T10:00:00Z'), 1).toISOString()).toBe('2027-02-28T10:00:00.000Z');
  expect(addMonths(new Date('2026-11-30T10:00:00Z'), 3).toISOString()).toBe('2027-02-28T10:00:00.000Z');
  expect(addMonths(new Date('2028-02-29T10:00:00Z'), 12).toISOString()).toBe('2029-02-28T10:00:00.000Z');
});
