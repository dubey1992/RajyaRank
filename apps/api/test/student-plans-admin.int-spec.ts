/**
 * One student plan, part 3 — the Super Admin's Student plans page, the four
 * actions on it, what is written to the log, launch prices and the parent's
 * "Not now". The real API and database run; Razorpay, Claude and email are
 * faked.
 *
 * Leaves its own accounts behind, so use a disposable database.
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
import type { PlanStudentDetail, PlanStudentsOverview, PlanStudentsPage, StudentSubscriptionPlanView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AgentService } from '../src/agent/agent.service';
import { AppModule } from '../src/app.module';
import { AuditService } from '../src/audit/audit.service';
import { PlanRemindersService } from '../src/billing/plan-reminders.service';
import { studentPlanAccess } from '../src/billing/student-plan-access';
import { applyLaunchPrices } from '../src/billing/student-plan-launch';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { PaymentsService } from '../src/payments/payments.service';
import { RazorpayService } from '../src/payments/razorpay.service';
import { PrismaService } from '../src/prisma/prisma.service';

const prisma = new PrismaClient();
const tag = `padm-${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;
const REASON = 'Asked on the phone';
const on: Record<string, boolean> = {};
const razorpay = jest.fn();
const emails = jest.fn();
let app: INestApplication;
let payments: PaymentsService;
let flags: FeatureFlagsService;
let reminders: PlanRemindersService;
let plan: Record<string, StudentSubscriptionPlanView>;
let admin: string;

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie = '') =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
const staff = async (name: string) => cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/staff/login').send({ workEmail: `${name}@rajyarank.dev`, password: 'RajyaRank@Dev1' }));
async function student(name: string, profile: { isMinor?: boolean; dateOfBirth?: Date } = {}, user: { orgId?: string; phone?: string } = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId, id: profileId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  await prisma.user.update({ where: { id: userId }, data: { displayName: `${tag} ${name}`, ...user } });
  await free({ userId }, 20);
  return { userId, profileId, cookie, email };
}
type Student = Awaited<ReturnType<typeof student>>;
const free = async ({ userId }: { userId: string }, days: number) => {
  const dates = { startsAt: new Date(Date.now() - 20 * DAY), endsAt: new Date(Date.now() + days * DAY) };
  await prisma.studentFreeDays.upsert({ where: { userId }, update: dates, create: { userId, ...dates } });
};
const sign = (text: string, key = 'secret') => createHmac('sha256', key).update(text).digest('hex');
const webhook = (event: string, payload: object) => {
  const raw = JSON.stringify({ event, payload });
  return payments.handleWebhook(raw, sign(raw, 'hook'), randomUUID());
};
async function pay(me: Student, code: string, months: number, more: object = {}) {
  const made = (await api('post', 'self-learning/plans/buy', me.cookie).send({ planId: plan[code]!.id, months, ...more }).expect(201)).body.data;
  await api('post', 'payments/razorpay/verify', me.cookie).send({ orderId: made.orderId, razorpayPaymentId: `pay_${made.orderId}`, razorpaySignature: sign(`${made.providerId}|pay_${made.orderId}`) }).expect(201);
  return made as { orderId: string; providerId: string };
}
const has = (me: Student, days: number, more: object = {}) => {
  const data = { planId: plan.CLASS!.id, billingCycle: 'MONTHLY' as const, status: 'ACTIVE' as const, months: 1 as number | null, currentPeriodStart: new Date(Date.now() - 40 * DAY), currentPeriodEnd: new Date(Date.now() + days * DAY), ...more };
  return prisma.studentSubscription.upsert({ where: { userId: me.userId }, update: data, create: { userId: me.userId, ...data } });
};
const list = async (query = ''): Promise<PlanStudentsPage> => (await api('get', `admin/plan-students?q=${tag}${query}`, admin).expect(200)).body.data;
const row = async (me: Student) => (await list()).rows.find((r) => r.userId === me.userId);
const detail = async (me: Student): Promise<PlanStudentDetail> => (await api('get', `admin/plan-students/${me.userId}`, admin).expect(200)).body.data;
const act = (me: Student, action: string, body: object, cookie = admin) => api('post', `admin/plan-students/${me.userId}/${action}`, cookie).send(body);
const logs = (me: Student, action: string) => prisma.auditLog.findMany({ where: { targetId: me.userId, action }, orderBy: { createdAt: 'asc' } });
const near = (d: Date | string | null | undefined, expected: Date) => expect(Math.abs(new Date(d!).getTime() - expected.getTime())).toBeLessThan(60_000);
const istDay = (days: number) => new Date(Date.now() + 5.5 * 3_600_000 + days * DAY).toISOString().slice(0, 10);

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  flags = moduleRef.get(FeatureFlagsService);
  const isOn = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  (moduleRef.get(RazorpayService) as unknown as { request: object }).request = razorpay;
  (moduleRef.get(AgentService) as unknown as { client: object }).client = {
    messages: { create: async () => ({ content: [{ type: 'text', text: 'What do you think?' }], stop_reason: 'end_turn', usage: { input_tokens: 100_000, output_tokens: 100_000 } }) },
  };
  jest.spyOn(moduleRef.get(NotifierService), 'sendEmail').mockImplementation(emails);
  payments = moduleRef.get(PaymentsService);
  reminders = moduleRef.get(PlanRemindersService);
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  plan = Object.fromEntries((await prisma.studentSubscriptionPlan.findMany()).map((p) => [p.code, p as StudentSubscriptionPlanView]));
  admin = await staff('super-admin');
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

it('opens for Super Admins only', async () => {
  const me = await student('nosy');
  for (const cookie of [me.cookie, await staff('content-admin'), await staff('support')]) {
    for (const path of ['', '/overview', '/export', '/exams', `/${me.userId}`]) await api('get', `admin/plan-students${path}`, cookie).expect(403);
    await act(me, 'free-days', { days: 5, reason: REASON }, cookie).expect(403);
    await act(me, 'refund', { paymentId: 'x', reason: REASON }, cookie).expect(403);
  }
  await api('get', 'admin/plan-students').expect(401);
});

it('refuses every action without a reason, and changes nothing', async () => {
  const me = await student('noreason');
  const before = await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } });
  for (const [action, body] of [['free-days', { days: 5 }], ['plan', { planId: plan.CLASS!.id, endsOn: istDay(20) }], ['reminder', {}], ['refund', { paymentId: 'x' }]] as const) {
    expect((await act(me, action, body)).body.error.code).toBe('VALIDATION_FAILED');
    expect((await act(me, action, { ...body, reason: '   ok   ' })).body.error.code).toBe('VALIDATION_FAILED');
  }
  expect(await prisma.studentFreeDays.findUnique({ where: { userId: me.userId } })).toEqual(before);
  expect(await prisma.auditLog.count({ where: { targetId: me.userId, action: { startsWith: 'student_plan.admin_' } } })).toBe(0);
});

it('shows the same state as the student has, whatever happened to their plan', async () => {
  const [exam, org] = [await prisma.product.findFirst({ where: { kind: 'SUBSCRIPTION' } }), await prisma.organization.create({ data: { name: tag, code: tag } })];
  const cases: [string, string, (me: Student) => Promise<unknown>][] = [
    ['free', 'FREE', async () => undefined],
    ['freeended', 'FREE_ENDED', (me) => free(me, -2)],
    ['active', 'ACTIVE', (me) => has(me, 20)],
    ['ending', 'ENDING', (me) => has(me, 5)],
    ['renews', 'ACTIVE', (me) => has(me, 5, { razorpaySubscriptionId: `sub_${me.userId}` })],
    ['grace', 'GRACE', async (me) => { await free(me, -9); await has(me, -1); }],
    ['ended', 'ENDED', async (me) => { await free(me, -9); await has(me, -4); }],
    ['failed', 'PAYMENT_FAILED', async (me) => { await free(me, -9); await has(me, -1, { status: 'PAST_DUE', razorpaySubscriptionId: `sub_${me.userId}` }); }],
    ['refunded', 'FREE_ENDED', async (me) => { await free(me, -2); await has(me, -3, { status: 'CANCELED' }); }],
    ['waiting', 'ACTIVE', async (me) => {
      await has(me, 5);
      const order = await prisma.order.create({ data: { userId: me.userId, productId: exam!.id, amountMinor: 100, status: 'PAID' } });
      await prisma.studentPlanPurchase.create({ data: { orderId: order.id, userId: me.userId, planId: plan.SUBJECT!.id, months: 1, examAccess: 'ONE_EXAM', subject: 'MATHS', queuedAt: new Date(), startsAt: new Date(Date.now() + 5 * DAY), endsAt: new Date(Date.now() + 35 * DAY) } });
    }],
    ['oldpro', 'ACTIVE', async (me) => { await free(me, -2); await prisma.entitlement.create({ data: { userId: me.userId, productId: exam!.id, source: 'PURCHASE', status: 'ACTIVE' } }); }],
  ];
  const STATE: Record<string, string[]> = { FREE: ['FREE'], FREE_ENDED: ['FREE_ENDED'], ACTIVE: ['ACTIVE'], ENDING: ['ACTIVE'], GRACE: ['GRACE'], ENDED: ['ENDED'], PAYMENT_FAILED: ['GRACE', 'ACTIVE'] };
  for (const [name, status, arrange] of cases) {
    const me = await student(name);
    await arrange(me);
    const shown = await row(me);
    expect([name, shown?.status]).toEqual([name, status]);
    const real = await studentPlanAccess(prisma as never, flags, me.userId);
    expect([name, STATE[status]]).toEqual([name, expect.arrayContaining([real!.state])]);
    // An open-ended Pro, and one that carries on, have no useful end to compare.
    if (!['oldpro', 'waiting'].includes(name)) expect([name, shown!.endsAt]).toEqual([name, real!.endsAt]);
  }
  const inInstitute = await student('institute', {}, { orgId: org.id });
  expect(await row(inInstitute)).toBeUndefined();
  await api('get', `admin/plan-students/${inInstitute.userId}`, admin).expect(404);
  expect((await list('&show=ENDING')).rows.map((r) => r.name)).toEqual([`${tag} ending`]);
  expect((await list('&show=AUTOPAY')).rows.map((r) => r.name).sort()).toEqual([`${tag} failed`, `${tag} renews`]);
  expect((await list('&plan=CLASS')).total).toBe(7);
  await api('get', 'admin/plan-students?show=EVERYTHING', admin).expect(422);
});

it('hides most of a mobile number on the page and in the CSV, and keeps formulas from running', async () => {
  const digits = `98${String(Date.now()).slice(-8)}`;
  const me = await student('phone', {}, { phone: `+91${digits}` });
  await prisma.user.update({ where: { id: me.userId }, data: { displayName: `=HYPERLINK("x") ${tag}` } });
  const found: PlanStudentsPage = (await api('get', `admin/plan-students?q=${digits}`, admin).expect(200)).body.data;
  const masked = `+91 98•••••${digits.slice(-3)}`;
  expect(found.rows).toMatchObject([{ userId: me.userId, phone: masked }]);
  const csv = await api('get', `admin/plan-students/export?q=${digits}`, admin).expect(200);
  expect(csv.text).toContain(`"'=HYPERLINK(""x"") ${tag}"`);
  expect(csv.text).toContain(masked);
  for (const text of [csv.text, JSON.stringify(found), JSON.stringify(await detail(me))]) expect(text).not.toContain(digits);
  expect(csv.text.trim().split('\r\n')).toHaveLength(2);
  expect(await prisma.auditLog.count({ where: { action: 'student_plan.list_exported', createdAt: { gt: new Date(Date.now() - 60_000) } } })).toBeGreaterThan(0);
  // "%" is a letter to search for, not "anything".
  expect((await api('get', 'admin/plan-students?q=%25%25%25', admin)).body.data.total).toBe(0);
});

it('counts a student’s tutor questions and cost, never the words', async () => {
  const me = await student('asker');
  for (let i = 0; i < 2; i++) await api('post', 'agent/chat', me.cookie).send({ message: 'My secret question' }).expect(201);
  const [day] = await prisma.tutorUsageDay.findMany({ where: { userId: me.userId } });
  expect(day!.questions).toBe(2);
  expect(day!.costUsd).toBeGreaterThan(0);
  const seen = await detail(me);
  expect(seen.usage).toEqual([{ day: day!.day, questions: 2, costMinor: Math.round(day!.costUsd * 9000) }]);
  expect(seen.student.tutor).toEqual({ questions: 2, costMinor: seen.usage[0]!.costMinor });
  expect(JSON.stringify(seen)).not.toContain('secret question');

  // An alert only when a paid plan costs more than it brings in.
  await prisma.tutorUsageDay.updateMany({ where: { userId: me.userId }, data: { costUsd: 50 } });
  expect((await list('&show=COST_ABOVE')).total).toBe(0);
  await has(me, 20);
  expect((await list('&show=COST_ABOVE')).rows.map((r) => r.userId)).toEqual([me.userId]);
});

it('shows who paid and how, the money for the month, and failed payments', async () => {
  const count = async (): Promise<PlanStudentsOverview> => (await api('get', 'admin/plan-students/overview', admin).expect(200)).body.data;
  const before = await count();
  const me = await student('buyer');
  const { orderId, providerId } = await pay(me, 'CLASS', 1);
  const price = plan.CLASS!.priceMonthlyMinor;
  await webhook('order.paid', { payment: { entity: { id: `pay_${orderId}`, order_id: providerId, method: 'upi' } } });
  expect(await row(me)).toMatchObject({ status: 'ACTIVE', plan: { code: 'CLASS' }, paidBy: { who: 'STUDENT', method: 'upi' }, autopay: false });
  const paid = (await detail(me)).events.find((e) => e.action === 'self_learning.plan_paid');
  expect(paid).toMatchObject({ who: 'STUDENT', facts: { planCode: 'CLASS', months: 1, amountMinor: price, method: 'upi', razorpayPaymentId: `pay_${orderId}` } });

  // Autopay has no order: the webhook is the only record of the money.
  const auto = await student('auto');
  await has(auto, 5, { razorpaySubscriptionId: `sub_${auto.userId}` });
  const subscription = { entity: { id: `sub_${auto.userId}`, current_end: Math.round((Date.now() + 35 * DAY) / 1000) } };
  await webhook('subscription.charged', { subscription, payment: { entity: { id: 'pay_auto', amount: 34900, method: 'upi' } } });
  await webhook('subscription.pending', { subscription });
  await webhook('subscription.halted', { subscription }); // the same failure, told twice
  expect((await logs(auto, 'self_learning.autopay_charged'))[0]!.after).toMatchObject({ amountMinor: 34900, method: 'upi', razorpayPaymentId: 'pay_auto' });
  expect(await logs(auto, 'self_learning.autopay_failed')).toHaveLength(1);
  expect((await row(auto))!.status).toBe('PAYMENT_FAILED');

  const trying = await student('trying');
  const open = (await api('post', 'self-learning/plans/buy', trying.cookie).send({ planId: plan.CLASS!.id, months: 1 }).expect(201)).body.data;
  await webhook('payment.failed', { payment: { entity: { id: 'pay_bad', order_id: open.providerId, method: 'card' } } });
  await webhook('payment.failed', { payment: { entity: { id: 'pay_other', order_id: 'order_unknown' } } });
  expect((await detail(trying)).events.map((e) => [e.action, e.who])).toContainEqual(['self_learning.payment_failed', 'RAZORPAY']);

  const after = await count();
  expect(after.paidThisMonth.netMinor - before.paidThisMonth.netMinor).toBe(price + 34900);
  expect(after.alerts.failedToday - before.alerts.failedToday).toBe(2);
  expect(after.paidActive - before.paidActive).toBe(2);
  expect(after.freeToPaid.paid - before.freeToPaid.paid).toBe(1);
  expect(after.onFreeDays - before.onFreeDays).toBe(1);

  const [{ paymentId, leftMinor }] = (await detail(me)).refundable as [PlanStudentDetail['refundable'][number]];
  expect(leftMinor).toBe(price);
  razorpay.mockClear();
  await act(trying, 'refund', { paymentId, reason: REASON }).expect(404); // someone else's payment
  on.one_student_plan = false; // a refund never waits for the switch
  await act(me, 'refund', { paymentId, reason: REASON }).expect(200);
  on.one_student_plan = true;
  expect(razorpay).not.toHaveBeenCalled(); // the money is sent by hand
  expect((await act(me, 'refund', { paymentId, reason: REASON })).body.error.code).toBe('CONFLICT');
  const refunded = await detail(me);
  expect(refunded.refundable).toEqual([]);
  expect(refunded.events.filter((e) => e.action.includes('refund')).map((e) => [e.action, e.who, e.facts.reason])).toEqual(expect.arrayContaining([['student_plan.admin_refund', 'STAFF', REASON]]));
  expect(refunded.events.map((e) => e.action)).not.toContain('payment.refunded'); // not twice
  expect((await logs(me, 'student_plan.admin_refund'))[0]).toMatchObject({ before: { status: 'PAID' }, after: { amountMinor: price, full: true, reason: REASON } });
  const last = await count();
  expect(last.paidThisMonth.netMinor).toBe(after.paidThisMonth.netMinor - price);
  expect(last.alerts.refundsWaiting).toBe(after.alerts.refundsWaiting + 1);
});

it('adds free days after the ones left, or from today when they are over', async () => {
  const me = await student('more');
  const was = (await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } })).endsAt;
  await act(me, 'free-days', { days: 5, reason: REASON }).expect(200);
  near((await prisma.studentFreeDays.findUniqueOrThrow({ where: { userId: me.userId } })).endsAt, new Date(was.getTime() + 5 * DAY));
  const [log] = await logs(me, 'student_plan.admin_free_days');
  expect(log).toMatchObject({ actorRole: 'SUPER_ADMIN', before: { endsAt: was.toISOString() }, after: { days: 5, reason: REASON } });
  expect(await prisma.notification.count({ where: { userId: me.userId, titleEn: 'You have 5 more free days' } })).toBe(1);

  await free(me, -6);
  expect((await studentPlanAccess(prisma as never, flags, me.userId))!.paused).toBe(true);
  await act(me, 'free-days', { days: 3, reason: REASON }).expect(200);
  expect(await studentPlanAccess(prisma as never, flags, me.userId)).toMatchObject({ state: 'FREE', paused: false });
  near((await row(me))!.endsAt, new Date(Date.now() + 3 * DAY));

  await has(me, 20);
  expect((await act(me, 'free-days', { days: 3, reason: REASON })).body.error.code).toBe('CONFLICT');
  await act(me, 'free-days', { days: 91, reason: REASON }).expect(422);
  on.one_student_plan = false;
  expect((await act(await student('off'), 'free-days', { days: 3, reason: REASON })).body.error.code).toBe('CONFLICT');
});

it('changes the plan and end date, turns autopay off, and moves a plan that is waiting', async () => {
  const me = await student('change');
  await has(me, 10, { razorpaySubscriptionId: `sub_${me.userId}` });
  const change = (body: object) => act(me, 'plan', { reason: REASON, endsOn: istDay(40), ...body });
  for (const bad of [{ planId: plan.FREE!.id }, { planId: plan.FAMILY!.id }, { planId: plan.SUBJECT!.id }, { planId: plan.SUBJECT!.id, examId: 'nope' }, { planId: plan.CLASS!.id, endsOn: istDay(0) }, { planId: plan.CLASS!.id, endsOn: istDay(900) }]) {
    expect([bad, (await change(bad)).body.error?.code]).toEqual([bad, 'CONFLICT']);
  }
  await change({ planId: plan.SUBJECT!.id, subject: 'MATHS' }).expect(200);
  const endsAt = new Date(`${istDay(40)}T23:59:59.999+05:30`);
  const sub = await prisma.studentSubscription.findUniqueOrThrow({ where: { userId: me.userId } });
  expect(sub).toMatchObject({ planId: plan.SUBJECT!.id, subject: 'MATHS', examAccess: 'ONE_EXAM', status: 'ACTIVE', razorpaySubscriptionId: null, currentPeriodEnd: endsAt });
  expect(razorpay.mock.calls.map((c) => c[1])).toEqual([expect.stringContaining(`sub_${me.userId}/cancel`)]);
  expect((await logs(me, 'student_plan.admin_plan_changed'))[0]).toMatchObject({ before: { planCode: 'CLASS', autopay: true }, after: { planCode: 'SUBJECT', subject: 'MATHS', reason: REASON } });
  expect((await change({ planId: plan.SUBJECT!.id, subject: 'MATHS' })).body.error.code).toBe('CONFLICT'); // nothing to change

  await pay(me, 'CLASS', 3); // another plan, so it waits
  await change({ planId: plan.SUBJECT!.id, subject: 'MATHS', endsOn: istDay(15) }).expect(200);
  near((await prisma.studentPlanPurchase.findFirstOrThrow({ where: { userId: me.userId } })).startsAt, new Date(`${istDay(15)}T23:59:59.999+05:30`));

  const fresh = await student('given'); // a plan for someone who never paid
  await act(fresh, 'plan', { planId: plan.CLASS!.id, endsOn: istDay(60), reason: REASON }).expect(200);
  expect(await row(fresh)).toMatchObject({ status: 'ACTIVE', paidBy: null });
});

it('a refund still takes the time back after staff changed the plan', async () => {
  const me = await student('changerefund');
  await free(me, -5);
  await pay(me, 'CLASS', 1);
  await act(me, 'plan', { planId: plan.SUBJECT!.id, subject: 'MATHS', endsOn: istDay(20), reason: REASON }).expect(200);
  const { paymentId } = (await detail(me)).refundable[0]!;
  await act(me, 'refund', { paymentId, reason: REASON }).expect(200);
  expect(await prisma.studentSubscription.findUniqueOrThrow({ where: { userId: me.userId } })).toMatchObject({ status: 'CANCELED' });
  expect((await studentPlanAccess(prisma as never, flags, me.userId))!.paused).toBe(true);
});

it('sends a reminder again, once an hour, and the hourly check does not repeat it', async () => {
  const me = await student('remind');
  await has(me, 2.9);
  expect((await act(me, 'reminder', { reason: REASON }).expect(200)).body.data).toEqual({ inApp: true, email: 'QUEUED' });
  expect(emails.mock.calls.map((c) => c[0].to)).toEqual([me.email]);
  expect((await logs(me, 'student_plan.admin_reminder'))[0]!.after).toMatchObject({ kind: 'PLAN_3', email: 'QUEUED', reason: REASON });
  expect((await act(me, 'reminder', { reason: REASON })).body.error.code).toBe('CONFLICT');
  await reminders.sweep();
  expect(emails.mock.calls.filter((c) => c[0].to === me.email)).toHaveLength(1);

  const early = await student('early'); // 20 free days left: nothing is due yet
  await act(early, 'reminder', { reason: REASON }).expect(200);
  expect(await prisma.studentPlanReminder.count({ where: { userId: early.userId } })).toBe(0); // the real one still goes out
  const renews = await student('goeson');
  await has(renews, 3, { razorpaySubscriptionId: `sub_${renews.userId}` });
  expect((await act(renews, 'reminder', { reason: REASON })).body.error.code).toBe('CONFLICT');
}, 60_000);

it('a parent can say "Not now": the child is told, and the link still works', async () => {
  const child = await student('child', { isMinor: true, dateOfBirth: new Date(Date.now() - 12 * 365 * DAY) });
  await prisma.parentConsent.create({ data: { studentId: child.profileId, parentPhone: '', parentEmail: 'parent@example.com', otpVerifiedAt: new Date(), verifiedBy: 'EMAIL' } });
  await api('post', 'student/parent-payments', child.cookie).send({ planId: plan.CLASS!.id, months: 1 }).expect(201);
  const token = /\/pay#([\w-]+)/.exec(emails.mock.calls.at(-1)![0].html)![1]!;
  const post = (path: string, body = {}) => api('post', `parent-payments/${path}`).send({ token, ...body });
  expect((await post('view')).body.data).toMatchObject({ open: true, canDecline: true });
  await post('decline').expect(200);
  await post('decline').expect(200); // pressed twice
  expect(await prisma.notification.count({ where: { userId: child.userId, titleEn: 'Your parent chose not to pay now' } })).toBe(1);
  expect((await api('get', 'student/parent-payments', child.cookie)).body.data).toEqual([]);
  expect((await detail(child)).events.map((e) => [e.action, e.who])).toEqual(expect.arrayContaining([['parent_payment.declined', 'PARENT'], ['parent_payment.link_sent', 'STUDENT']]));

  const order = (await post('checkout').expect(201)).body.data; // they changed their mind
  await post('confirm', { providerId: order.providerId, razorpayPaymentId: `pp_${tag}`, razorpaySignature: sign(`${order.providerId}|pp_${tag}`) }).expect(200);
  expect(await row(child)).toMatchObject({ status: 'ACTIVE', paidBy: { who: 'PARENT' } });
  await post('decline').expect(404);

  on.one_student_plan = false;
  await api('post', 'parent-payments/decline').send({ token: 'x'.repeat(40) }).expect(404);
});

it('the activity log can be filtered to student plans and to reminders', async () => {
  const me = await student('logged');
  await has(me, 2.9);
  await act(me, 'reminder', { reason: REASON }).expect(200);
  await act(me, 'plan', { planId: plan.CLASS!.id, endsOn: istDay(30), reason: REASON }).expect(200);
  const actions = async (action: string) => {
    const { events } = (await api('get', `admin/audit-events?action=${action}&take=200`, admin).expect(200)).body.data as { events: { action: string }[] };
    return [...new Set(events.map((e) => e.action))];
  };
  const plans = await actions('self_learning.,student_plan.,parent_payment.');
  expect(plans).toEqual(expect.arrayContaining(['student_plan.admin_plan_changed', 'student_plan.admin_reminder', 'parent_payment.declined']));
  expect(plans.every((a) => /^(self_learning|student_plan|parent_payment)\./.test(a))).toBe(true);
  const sent = await actions('student_plan.reminder,student_plan.admin_reminder');
  expect(sent).toContain('student_plan.admin_reminder');
  expect(sent.every((a) => a.includes('reminder'))).toBe(true);
});

it('launch prices apply once, and never over a price someone has edited', async () => {
  const db = app.get(PrismaService);
  const audit = app.get(AuditService);
  const actor = { userId: 'seed-super-admin', roleKeys: ['SUPER_ADMIN' as const] };
  const saved = await prisma.studentSubscriptionPlan.findMany();
  const set = (code: string, data: object) => prisma.studentSubscriptionPlan.update({ where: { code }, data });
  const read = async (code: string) => prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code } });
  // Only this test may see "never launched" on a database that has launched.
  const never = jest.spyOn(db.auditLog, 'count').mockResolvedValueOnce(0 as never);
  try {
    await set('CLASS', { priceMonthlyMinor: 34900, priceAnnualMinor: 279900, trialDays: 7, nameEn: 'Class', nameHi: 'कक्षा' });
    await set('FAMILY', { priceMonthlyMinor: 59900, priceAnnualMinor: 449900 }); // edited by hand
    await applyLaunchPrices(db, audit, actor);
    expect(await read('CLASS')).toMatchObject({ priceMonthlyMinor: 49900, priceAnnualMinor: 399900, trialDays: null, nameEn: 'Class or Exam', nameHi: 'कक्षा या परीक्षा' });
    expect(await read('FAMILY')).toMatchObject({ priceMonthlyMinor: 59900, priceAnnualMinor: 639900 });
    await set('CLASS', { priceMonthlyMinor: 34900 });
    await applyLaunchPrices(db, audit, actor); // the switch goes off and on again
    expect((await read('CLASS')).priceMonthlyMinor).toBe(34900);
  } finally {
    never.mockRestore();
    for (const { id, ...data } of saved) await prisma.studentSubscriptionPlan.update({ where: { id }, data });
  }
});
