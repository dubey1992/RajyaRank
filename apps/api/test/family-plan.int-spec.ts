/**
 * The Family plan (SS-03) — one payment, several children: buying, joining,
 * removing, the 30 days, one end date for all, and what a parent, a child and
 * a Super Admin see. The real API and database run; only Razorpay is faked.
 *
 * Leaves its own accounts behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
process.env.AUTH_DEV_SKIP_RATE_LIMIT = 'true';
process.env.RAZORPAY_KEY_ID = 'rzp_test_x';
process.env.RAZORPAY_KEY_SECRET = 'secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'hook';
import { createHmac, randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { type BuyStudentPlanResult, type MyStudentSubscriptionView, type FamilyOpened, type FamilyPageView, type FamilyView, type PlanStudentsPage, type StudentSubscriptionPlanView, type TutorStatusView } from '@rajyarank/contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AgentQuotaService } from '../src/agent/agent-quota.service';
import { AppModule } from '../src/app.module';
import { addMonths } from '../src/billing/student-plan.util';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { PlanRemindersService } from '../src/billing/plan-reminders.service';
import { studentPlanAccess } from '../src/billing/student-plan-access';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { EntitlementService } from '../src/payments/entitlement.service';
import { PaymentsService } from '../src/payments/payments.service';
import { RazorpayService } from '../src/payments/razorpay.service';
import { PlanStudentActionsService } from '../src/student-plans/plan-student-actions.service';
import { PlanStudentsService } from '../src/student-plans/plan-students.service';
import { StudentPlansService } from '../src/student-plans/student-plans.service';

const prisma = new PrismaClient();
const tag = `family-${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;
const on: Record<string, boolean> = {};
const razorpay = jest.fn();
const emails = jest.fn();
let app: INestApplication;
let access: EntitlementService;
let payments: PaymentsService;
let flags: FeatureFlagsService;
let plan: Record<string, StudentSubscriptionPlanView>;
/** RajyaRank's own courses for two exams, and an institute's for the first. */
let world: { examA: string; examB: string; ownA: string; ownB: string; institute: string };

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post' | 'patch', path: string, cookie = '') =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
async function student(name: string, profile: object = {}) {
  const email = `${tag}-${name}@example.com`.toLowerCase();
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { id, userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  // Free days are tested in student-plan-reminders. Here they are over.
  const over = { startsAt: new Date(Date.now() - 40 * DAY), endsAt: new Date(Date.now() - 10 * DAY) };
  await prisma.studentFreeDays.upsert({ where: { userId }, update: over, create: { userId, ...over } });
  return { userId, cookie, profileId: id, email };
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

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  flags = moduleRef.get(FeatureFlagsService);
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
  Object.assign(on, { one_student_plan: true, family_plan: true, fair_limits: true, student_tutor: true, self_learning: true, parent_pays: true, sign_in_options: true });
});
afterAll(async () => {
  await app?.close();
  await prisma.$disconnect();
});

const admin = { userId: 'seed-super-admin', kind: 'STAFF', roleKeys: ['SUPER_ADMIN'] } as never;
const get = <T>(what: abstract new (...a: never[]) => T): T => app.get(what as never, { strict: false });
const minor = { isMinor: true, dateOfBirth: new Date(Date.now() - 12 * 365 * DAY) };
const consent = (s: Student, parentEmail: string) => prisma.parentConsent.create({ data: { studentId: s.profileId, parentPhone: '', parentEmail, otpVerifiedAt: new Date(), verifiedBy: 'EMAIL' } });
const until = async (ok: () => boolean | Promise<boolean>) => { for (let i = 0; i < 50 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 50)); };
const mailTo = (to: string) => emails.mock.calls.map(([m]) => m as { to: string; subject: string; html: string }).filter((m) => m.to === to);

/** The parent's page, opened with the code from their email. */
async function parent(email: string) {
  await api('post', 'my-family/code').send({ email, locale: 'en' }).expect(200);
  await until(async () => (await prisma.otpChallenge.count({ where: { destination: email, purpose: 'FAMILY_PLAN', consumedAt: null } })) > 0);
  const opened = (await api('post', 'my-family/open').send({ email, code: '555555', locale: 'en' }).expect(200)).body.data as FamilyOpened;
  const call = (path: string, more: object = {}) => api('post', `my-family/${path}`).send({ session: opened.session, familyId: opened.families[0]?.id, ...more });
  return {
    opened, call,
    page: async (): Promise<FamilyPageView> => (await call('view').expect(200)).body.data,
    family: async (): Promise<FamilyView> => (await call('view').expect(200)).body.data.families[0],
    code: async (): Promise<string> => (await call('new-code').expect(200)).body.data.code,
  };
}
const join = (s: Student, code: string) => api('post', 'student/family/join', s.cookie).send({ code });
/** A holder with a Family plan, and their page. */
async function family(name: string, months = 1) {
  const holder = await student(name);
  const paid = await pay(holder, 'FAMILY', months);
  return { holder, paid, ...(await parent(holder.email)) };
}

it('switch off: Family is not shown or sold, and a child on no family sees nothing new', async () => {
  on.family_plan = false;
  const me = await student('off');
  const listed = async () => (await api('get', 'self-learning/plans').expect(200)).body.data.some((p: { code: string }) => p.code === 'FAMILY');
  expect(await listed()).toBe(false);
  await buy(me, 'FAMILY', 1).expect(404);
  await pay(me, 'CLASS', 1);
  expect(await mine(me)).toMatchObject({ planCode: 'CLASS', family: null });
  on.family_plan = true;
  expect(await listed()).toBe(true);
});

it('one payment covers two children, and refuses a third', async () => {
  const f = await family('buy');
  expect(await mine(f.holder)).toMatchObject({ planCode: 'FAMILY', family: { holder: true, children: 1, max: 2, afterOwn: false } });
  expect(mailTo(f.holder.email).some((m) => /\/en\/my-family/.test(m.html))).toBe(true);
  expect(await f.family()).toMatchObject({ state: 'ACTIVE', max: 2, placesLeft: 1, renew: 'ACCOUNT', questionsPerChild: plan.FAMILY!.tutorMessagesPerDay, children: [{ first: true }] });

  const [second, third] = [await student('buy2'), await student('buy3')];
  const code = await f.code();
  expect((await api('post', 'student/family/preview', second.cookie).send({ code }).expect(200)).body.data).toEqual({ startsAt: null, endsAt: (await row(f.holder)).currentPeriodEnd!.toISOString(), ownPlanUntil: null, stopsAutopay: false });
  await join(second, `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`).expect(200);
  expect(await mine(second)).toMatchObject({ planCode: 'FAMILY', currentPeriodEnd: (await row(f.holder)).currentPeriodEnd!.toISOString(), autopayOffer: null, family: { holder: false, children: 2, max: 2 } });
  expect(await opens(second)).toEqual({ ownA: true, ownB: true, institute: false });
  expect(await access.entitledUserIdsForCourse(world.ownA, world.examA)).toEqual(expect.arrayContaining([f.holder.userId, second.userId]));
  // The same code, and any new one, are refused now.
  await join(third, code).expect(404);
  await f.call('new-code').expect(409);
  expect((await api('post', 'self-learning/plans/buy', second.cookie).send({ planId: plan.CLASS!.id, months: 1 })).status).toBe(409);
  expect(await prisma.studentSubscription.count({ where: { userId: second.userId } })).toBe(0);
  expect(await opens(third)).toMatchObject({ ownA: false });
});

it('refuses used, expired, replaced and made-up codes with one answer', async () => {
  const f = await family('codes');
  const [a, b] = [await student('codesA'), await student('codesB')];
  const old = await f.code();
  const code = await f.code();
  const said = new Set<string>();
  const refused = async (s: Student, c: string) => said.add((await join(s, c).expect(404)).body.error.message);
  await refused(a, old);
  await refused(a, 'ZZZZ9999');
  await prisma.studentFamilyInvite.updateMany({ where: { usedAt: null, cancelledAt: null, family: { holderId: f.holder.userId } }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await refused(a, code);
  const good = await f.code();
  await join(a, good).expect(200);
  await refused(b, good);
  expect(said.size).toBe(1);
  await join(b, 'short').expect(422);
  // Guessing is stopped.
  const guesser = await student('guess');
  for (let i = 0; i < 10; i++) await join(guesser, 'ZZZZ9999').expect(404);
  await join(guesser, 'ZZZZ9999').expect(429);
});

it('two children joining at the same moment don’t pass the limit', async () => {
  for (let i = 0; i < 4; i++) {
    const f = await family(`race${i}`);
    const [a, b] = [await student(`race${i}a`), await student(`race${i}b`)];
    await api('post', 'student/family/ask', b.cookie).send({ parentEmail: f.holder.email }).expect(200);
    const requestId = (await f.page()).requests[0]!.id;
    const code = await f.code();
    const both = await Promise.all([join(a, code), f.call('approve', { requestId })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.studentFamilyMember.count({ where: { removedAt: null, family: { holderId: f.holder.userId } } })).toBe(2);
  }
});

it('one child can’t be on two families, even when both let them in together', async () => {
  const [f, g] = [await family('two1'), await family('two2')];
  const child = await student('twochild');
  const codes = [await f.code(), await g.code()];
  const both = await Promise.all(codes.map((c) => join(child, c)));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await prisma.studentFamilyMember.count({ where: { userId: child.userId, removedAt: null } })).toBe(1);
  await join(g.holder, await f.call('new-code').then((r) => r.body.data?.code ?? codes[0]!)).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
});

it('a child asks, only the parent can say yes, and nobody learns who has a plan', async () => {
  const f = await family('ask');
  const [child, stranger] = [await student('askchild'), await student('askno')];
  emails.mockClear();
  const known = await api('post', 'student/family/ask', child.cookie).send({ parentEmail: f.holder.email }).expect(200);
  const unknown = await api('post', 'student/family/ask', stranger.cookie).send({ parentEmail: `${tag}-nobody@example.com` }).expect(200);
  expect(Object.keys(known.body.data)).toEqual(Object.keys(unknown.body.data));
  expect(known.body.data).toMatchObject({ inFamily: false, request: { sentTo: f.holder.email } });
  await until(() => mailTo(f.holder.email).length > 0);
  expect(mailTo(f.holder.email)).toHaveLength(1);
  expect(mailTo(`${tag}-nobody@example.com`)).toHaveLength(0);
  expect(await opens(child)).toMatchObject({ ownA: false });
  const { requests } = await f.page();
  expect(requests).toHaveLength(1);
  // Another family's parent can't answer it.
  const other = await family('askother');
  await other.call('approve', { requestId: requests[0]!.id }).expect(404);
  await other.call('decline', { requestId: requests[0]!.id }).expect(200);
  await other.call('approve', { requestId: requests[0]!.id, familyId: f.opened.families[0]!.id }).expect(404);
  await f.call('approve', { requestId: requests[0]!.id }).expect(200);
  expect((await api('get', 'student/family', child.cookie).expect(200)).body.data).toEqual({ inFamily: true, request: null });
  expect(await opens(child)).toMatchObject({ ownA: true });
});

it('the page opens only with the emailed code, and shows no more than it should', async () => {
  const parentEmail = `${tag}-mum@example.com`;
  const holder = await student('page', { ...minor });
  await prisma.user.update({ where: { id: holder.userId }, data: { displayName: 'Asha Verma' } });
  // Without a confirmed parent email there would be nobody to run it.
  expect((await api('post', 'student/parent-payments', holder.cookie).send({ planId: plan.FAMILY!.id, months: 1 })).body.error.code).toBe('PARENT_CONSENT_REQUIRED');
  await consent(holder, parentEmail);
  await api('post', 'student/parent-payments', holder.cookie).send({ planId: plan.FAMILY!.id, months: 1 }).expect(201);
  const token = /\/pay#([\w-]+)/.exec(emails.mock.calls.at(-1)![0].html)![1]!;
  expect((await api('post', 'parent-payments/view').send({ token }).expect(200)).body.data.plan).toMatchObject({ code: 'FAMILY', maxChildren: 2, startsAt: null });
  const order = (await api('post', 'parent-payments/checkout').send({ token }).expect(201)).body.data;
  await api('post', 'parent-payments/confirm').send({ token, providerId: order.providerId, razorpayPaymentId: `payf_${tag}`, razorpaySignature: sign(`${order.providerId}|payf_${tag}`) }).expect(200);
  expect(mailTo(parentEmail).some((m) => /my-family/.test(m.html))).toBe(true);
  expect(mailTo(holder.email).some((m) => /my-family/.test(m.html))).toBe(false);

  const unknown = `${tag}-none@example.com`;
  expect((await api('post', 'my-family/code').send({ email: unknown, locale: 'hi' }).expect(200)).body.data).toEqual({ sent: true });
  expect(await prisma.otpChallenge.count({ where: { destination: unknown } })).toBe(0);
  await api('post', 'my-family/open').send({ email: unknown, code: '555555', locale: 'en' }).expect(400);
  await api('post', 'my-family/view').send({ session: 'x'.repeat(43) }).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));

  const p = await parent(parentEmail);
  const second = await student('page2', { ...minor });
  await prisma.user.update({ where: { id: second.userId }, data: { displayName: 'Rohan Verma' } });
  await join(second, await p.code()).expect(200);
  const page = await p.page();
  expect(page.families[0]!.children).toEqual([
    expect.objectContaining({ firstName: 'Asha', first: true, progress: true, needsConsent: false }),
    expect.objectContaining({ firstName: 'Rohan', first: false, progress: false, needsConsent: true }), // a separate step, as before
  ]);
  expect(JSON.stringify(page)).not.toMatch(/Verma|@example\.com|score/);
  // The other child sees numbers, never names.
  expect(JSON.stringify(await mine(second))).not.toMatch(/Asha/);
  // Renewing opens the usual payment page.
  expect(page.families[0]!.renew).toBe('LINK');
  const again = (await p.call('renew').expect(200)).body.data.token;
  expect((await api('post', 'parent-payments/view').send({ token: again }).expect(200)).body.data).toMatchObject({ open: true, plan: { code: 'FAMILY', addsTime: true } });
});

it('after a child is removed, the place can be filled again only after 30 days', async () => {
  const f = await family('remove');
  const [a, b] = [await student('removeA'), await student('removeB')];
  await join(a, await f.code()).expect(200);
  const [first, second] = (await f.family()).children;
  await f.call('remove', { memberId: first!.memberId }).expect(409); // the plan is on their account
  await f.call('remove', { memberId: second!.memberId }).expect(200);
  expect(await opens(a)).toMatchObject({ ownA: false });
  expect(await mine(a)).toBeNull();
  const after = await f.family();
  expect(after).toMatchObject({ placesLeft: 0, children: [{ first: true }] });
  near(after.nextPlaceAt, new Date(Date.now() + 30 * DAY));
  await f.call('new-code').expect(409);
  const gone = { family: { holderId: f.holder.userId }, userId: a.userId };
  await prisma.studentFamilyMember.updateMany({ where: gone, data: { removedAt: new Date(Date.now() - 29.9 * DAY) } });
  await f.call('new-code').expect(409);
  await prisma.studentFamilyMember.updateMany({ where: gone, data: { removedAt: new Date(Date.now() - 30.1 * DAY) } });
  await join(b, await f.code()).expect(200);
  expect(await opens(b)).toMatchObject({ ownA: true });
});

it('a higher setting adds a place at once; a lower one takes nobody off', async () => {
  const plans = get(StudentPlansService);
  const FAMILY = plan.FAMILY!;
  await expect(plans.updateSettings(admin, plan.CLASS!.id, { maxChildren: 2 })).rejects.toMatchObject({ code: 'CONFLICT' });
  const f = await family('setting');
  const kids = [await student('setA'), await student('setB'), await student('setC')];
  await join(kids[0]!, await f.code()).expect(200);
  try {
    await plans.updateSettings(admin, FAMILY.id, { maxChildren: 3 });
    await join(kids[1]!, await f.code()).expect(200);
    await plans.updateSettings(admin, FAMILY.id, { maxChildren: 1 });
    for (const k of kids.slice(0, 2)) expect(await opens(k)).toMatchObject({ ownA: true });
    await f.call('new-code').expect(409);
    // Paying again keeps them too, but opens no new place.
    await pay(f.holder, 'FAMILY', 1);
    for (const k of kids.slice(0, 2)) expect(await opens(k)).toMatchObject({ ownA: true });
    await f.call('new-code').expect(409);
  } finally {
    await plans.updateSettings(admin, FAMILY.id, { maxChildren: FAMILY.maxChildren! });
  }
});

it('the end date, renewal, the 3 extra days and a refund are the same for every child', async () => {
  const f = await family('ends');
  const child = await student('endschild');
  await join(child, await f.code()).expect(200);
  const same = async () => { const [a, b] = [await mine(f.holder), await mine(child)]; expect(b).toMatchObject({ status: a!.status, currentPeriodEnd: a!.currentPeriodEnd, graceEndsAt: a!.graceEndsAt }); return b!; };
  const renewed = await pay(f.holder, 'FAMILY', 3);
  near((await same()).currentPeriodEnd, addMonths(addMonths(new Date(), 1), 3));
  await payments.refund(admin, { paymentId: (await prisma.payment.findFirstOrThrow({ where: { orderId: renewed.orderId } })).id });
  near((await same()).currentPeriodEnd, addMonths(new Date(), 1));
  await endsInDays(f.holder, -2);
  expect(await same()).toMatchObject({ graceEndsAt: expect.any(String) });
  expect(await opens(child)).toMatchObject({ ownA: true });
  expect(await studentPlanAccess(prisma, flags, child.userId)).toMatchObject({ state: 'GRACE' });
  await f.call('new-code').expect(409);
  await endsInDays(f.holder, -4);
  expect(await opens(child)).toMatchObject({ ownA: false });
  expect(await studentPlanAccess(prisma, flags, child.userId)).toMatchObject({ state: 'ENDED' });
  // Paying again brings back both, and the child may instead buy their own.
  await pay(f.holder, 'FAMILY', 1);
  expect(await opens(child)).toMatchObject({ ownA: true });
  await payments.refund(admin, { paymentId: (await prisma.payment.findFirstOrThrow({ where: { orderId: f.paid.orderId } })).id });
  for (const p of await prisma.payment.findMany({ where: { order: { userId: f.holder.userId }, status: 'PAID' } })) await payments.refund(admin, { paymentId: p.id });
  for (const s of [f.holder, child]) expect(await opens(s)).toMatchObject({ ownA: false });
});

it('a child’s own plan runs first, its autopay stops, and Family follows', async () => {
  const f = await family('own', 3);
  const child = await student('ownchild');
  const made = (await buy(child, 'CLASS', 1, { autopay: true }).expect(201)).body.data as BuyStudentPlanResult;
  await api('post', 'self-learning/plans/subscribe/verify', child.cookie).send({ subscriptionId: made.providerId, razorpayPaymentId: 'pay_own', razorpaySignature: sign(`pay_own|${made.providerId}`) }).expect(201);
  const end = (await row(child)).currentPeriodEnd!;
  const code = await f.code();
  expect((await api('post', 'student/family/preview', child.cookie).send({ code }).expect(200)).body.data).toMatchObject({ ownPlanUntil: end.toISOString(), stopsAutopay: true });
  await join(child, code).expect(200);
  expect(razorpay).toHaveBeenCalledWith('POST', `/subscriptions/${made.providerId}/cancel`, {});
  expect(await mine(child)).toMatchObject({ planCode: 'CLASS', autopay: false, currentPeriodEnd: end.toISOString(), family: { holder: false, afterOwn: true } });
  expect(await studentPlanAccess(prisma, flags, child.userId)).toMatchObject({ state: 'ACTIVE', renews: true });
  await endsInDays(child, -1);
  expect(await mine(child)).toMatchObject({ planCode: 'FAMILY', family: { afterOwn: false } });
  expect(await opens(child)).toMatchObject({ ownB: true });
});

it('bought for a child who has a plan: Family waits for its end and nothing is lost', async () => {
  const holder = await student('wait');
  await pay(holder, 'SUBJECT', 1, { subject: 'MATHS' });
  const end = (await row(holder)).currentPeriodEnd!;
  await pay(holder, 'FAMILY', 1);
  expect(await mine(holder)).toMatchObject({ planCode: 'SUBJECT', next: { startsAt: end.toISOString() } });
  const p = await parent(holder.email);
  expect(await p.family()).toMatchObject({ state: 'WAITING', startsAt: end.toISOString(), placesLeft: 1, renew: null });
  const child = await student('waitchild');
  await join(child, await p.code()).expect(200);
  expect(await opens(child)).toMatchObject({ ownA: false });
  await endsInDays(holder, -1);
  expect(await opens(child)).toMatchObject({ ownA: true });
});

it('each child has their own questions, and an institute’s student can join', async () => {
  const f = await family('limits');
  const org = await prisma.organization.create({ data: { name: `${tag}-inst`, code: `${tag}-inst` } });
  const child = await student('limitschild');
  await prisma.user.update({ where: { id: child.userId }, data: { orgId: org.id } });
  const before = await access.hasCourseAccess(child.userId, world.institute);
  await join(child, await f.code()).expect(200);
  expect(await access.hasCourseAccess(child.userId, world.institute)).toBe(before);
  const g = await family('limits2');
  const kid = await student('limitskid');
  await join(kid, await g.code()).expect(200);
  const cap = plan.FAMILY!.tutorMessagesPerDay!;
  const left = async (s: Student) => ((await api('get', 'agent/tutor-status', s.cookie).expect(200)).body.data as TutorStatusView).remainingToday;
  expect([await left(g.holder), await left(kid)]).toEqual([cap, cap]);
  for (let i = 0; i < 7; i++) await get(AgentQuotaService).takeMessage(g.holder.userId, null);
  expect([await left(g.holder), await left(kid)]).toEqual([cap - 7, cap]);
});

it('reminds every child and the parent once, and stays quiet while the plan goes on', async () => {
  const parentEmail = `${tag}-remindmum@example.com`;
  const holder = await student('remind', { ...minor });
  await consent(holder, parentEmail);
  await get(PlanStudentActionsService).changePlan(admin, holder.userId, { planId: plan.FAMILY!.id, endsOn: new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10), reason: 'Given for a test' } as never);
  const p = await parent(parentEmail);
  const child = await student('remindchild');
  await join(child, await p.code()).expect(200);
  emails.mockClear();
  const sweep = () => get(PlanRemindersService).sweep();
  await sweep();
  await sweep();
  const about = (to: string) => mailTo(to).filter((m) => /ends/.test(m.subject));
  for (const to of [holder.email, child.email, parentEmail]) expect(about(to)).toHaveLength(1);
  expect(about(child.email)[0]!.html).toContain('The person who pays for it can renew it');
  expect(about(parentEmail)[0]!.html).toContain('/my-family');
  await endsInDays(holder, -1);
  emails.mockClear();
  await sweep();
  for (const to of [holder.email, child.email, parentEmail]) expect(mailTo(to).filter((m) => /has ended/.test(m.subject))).toHaveLength(1);
}, 60_000);

it('a Super Admin sees one row for the family, and can remove a child with a reason', async () => {
  const f = await family('admin');
  const child = await student('adminchild');
  await prisma.user.update({ where: { id: child.userId }, data: { displayName: `Kid ${tag}` } });
  await prisma.user.update({ where: { id: f.holder.userId }, data: { displayName: `Holder ${tag}` } });
  const students = get(PlanStudentsService);
  const paidBefore = (await students.overview()).paidActive;
  await join(child, await f.code()).expect(200);
  const { spendDay } = await import('../src/agent/tutor-ops.service');
  for (const [s, questions] of [[f.holder, 3], [child, 4]] as const) await prisma.tutorUsageDay.upsert({ where: { userId_day: { userId: s.userId, day: spendDay() } }, update: { questions, costUsd: 0.1 }, create: { userId: s.userId, day: spendDay(), questions, costUsd: 0.1 } });
  expect((await students.overview()).paidActive).toBe(paidBefore);
  for (const q of [`Kid ${tag}`, `Holder ${tag}`]) {
    const found = (await students.list({ q, skip: 0 } as never)) as PlanStudentsPage;
    expect(found.rows).toHaveLength(1);
    expect(found.rows[0]).toMatchObject({ userId: f.holder.userId, status: 'ACTIVE', plan: { code: 'FAMILY' }, tutor: { questions: 7 }, family: { children: 2, names: [`Kid ${tag}`] } });
  }
  const cap = plan.FAMILY!.tutorMessagesPerDay!;
  const seen = await students.detail(child.userId);
  expect(seen).toMatchObject({ student: { plan: { code: 'FAMILY' }, family: null }, family: { holderId: f.holder.userId, max: 2, questionsADay: cap * 2, children: [{ holder: true, tutor: { questions: 3 } }, { holder: false, tutor: { questions: 4 } }] } });
  const kid = seen.family!.children[1]!;
  await api('post', `admin/plan-students/${f.holder.userId}/family/remove`, f.holder.cookie).send({ memberId: kid.memberId, reason: 'Wrong child' }).expect(403);
  const actions = get(PlanStudentActionsService);
  await actions.removeFamilyChild(admin, f.holder.userId, { memberId: kid.memberId, reason: 'Wrong child' });
  expect(await prisma.auditLog.findFirstOrThrow({ where: { action: 'student_plan.family_removed', targetId: child.userId } })).toMatchObject({ actorUserId: 'seed-super-admin', after: { reason: 'Wrong child' } });
  expect(await opens(child)).toMatchObject({ ownA: false });
  // Nobody is left to take the plan.
  await expect(actions.removeFamilyChild(admin, f.holder.userId, { memberId: seen.family!.children[0]!.memberId, reason: 'Wrong child' })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(await opens(f.holder)).toMatchObject({ ownA: true });
});

const removeFirst = async (f: { holder: Student }) => {
  const { id } = await prisma.studentFamilyMember.findFirstOrThrow({ where: { userId: f.holder.userId, removedAt: null } });
  return get(PlanStudentActionsService).removeFamilyChild(admin, f.holder.userId, { memberId: id, reason: 'Parents separated' });
};
it('removing the first child moves the plan, its dates, what is paid ahead and its refunds', async () => {
  const f = await family('first');
  const child = await student('firstchild');
  const code = await f.code();
  await join(child, code).expect(200);
  const renewed = await pay(f.holder, 'FAMILY', 3);
  await prisma.studentSubscription.update({ where: { userId: f.holder.userId }, data: { razorpaySubscriptionId: `sub_first_${tag}` } });
  // An old plan whose autopay was never turned off at Razorpay.
  await prisma.studentSubscription.create({ data: { userId: child.userId, planId: plan.CLASS!.id, billingCycle: 'MONTHLY', status: 'PAST_DUE', currentPeriodEnd: new Date(Date.now() - 20 * DAY), razorpaySubscriptionId: `sub_stale_${tag}` } });
  const { currentPeriodEnd: end } = await row(f.holder);
  await removeFirst(f);

  for (const id of ['first', 'stale']) expect(razorpay).toHaveBeenCalledWith('POST', `/subscriptions/sub_${id}_${tag}/cancel`, {});
  expect(await opens(f.holder)).toMatchObject({ ownA: false });
  expect(await opens(child)).toMatchObject({ ownA: true });
  expect(await mine(child)).toMatchObject({ planCode: 'FAMILY', currentPeriodEnd: end!.toISOString(), autopay: false, family: { holder: true, children: 1 } });
  const students = get(PlanStudentsService);
  expect(await students.row(child.userId)).toMatchObject({ status: 'ACTIVE', plan: { code: 'FAMILY' } });
  expect(await students.row(f.holder.userId)).toMatchObject({ status: 'ENDED' });
  // The removed adult no longer runs the family, and the new one does.
  const p = await parent(child.email);
  expect(await p.family()).toMatchObject({ placesLeft: 0, children: [{ first: true }] });
  await f.call('view').expect((r) => expect(r.body.data?.families ?? []).toEqual([]));
  for (const [action, targetId] of [['student_plan.family_removed', f.holder.userId], ['student_plan.family_moved', child.userId]] as const) expect(await prisma.auditLog.findFirstOrThrow({ where: { action, targetId } })).toMatchObject({ actorUserId: 'seed-super-admin', after: { reason: 'Parents separated' } });

  await payments.refund(admin, { paymentId: (await prisma.payment.findFirstOrThrow({ where: { orderId: renewed.orderId } })).id });
  near((await row(child)).currentPeriodEnd, addMonths(new Date(), 1));
  // Both can pay again, each for their own.
  await pay(f.holder, 'CLASS', 1);
  await pay(child, 'FAMILY', 1);
  expect([(await mine(f.holder))!.planCode, (await mine(child))!.planCode]).toEqual(['CLASS', 'FAMILY']);
}, 30_000);

it('a Family plan that is still waiting moves too, and keeps the first child’s own plan', async () => {
  const holder = await student('firstwait');
  await pay(holder, 'CLASS', 1);
  await pay(holder, 'FAMILY', 1);
  const child = await student('firstwaitchild');
  await join(child, await (await parent(holder.email)).code()).expect(200);
  await removeFirst({ holder });
  expect(await mine(holder)).toMatchObject({ planCode: 'CLASS', next: null });
  expect(await mine(child)).toMatchObject({ planCode: 'FAMILY', family: { holder: true } });
});

it('the plan skips a child with a plan of their own, and stays with the parent who runs it', async () => {
  const parentEmail = `${tag}-firstmum@example.com`;
  const holder = await student('firstminor', { ...minor });
  await consent(holder, parentEmail);
  await get(PlanStudentActionsService).changePlan(admin, holder.userId, { planId: plan.FAMILY!.id, endsOn: new Date(Date.now() + 20 * DAY).toISOString().slice(0, 10), reason: 'Given for a test' } as never);
  await prisma.studentFamily.update({ where: { holderId: holder.userId }, data: { maxChildren: 3 } });
  const [busy, free] = [await student('firstbusy'), await student('firstfree', { ...minor })];
  await pay(busy, 'CLASS', 1);
  const p = await parent(parentEmail);
  await join(busy, await p.code()).expect(200);
  await expect(removeFirst({ holder })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(await mine(holder)).toMatchObject({ planCode: 'FAMILY' });
  await join(free, await p.code()).expect(200);

  const both = await Promise.allSettled([removeFirst({ holder }), removeFirst({ holder })]); // pressed twice
  expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(await prisma.studentFamily.findFirstOrThrow({ where: { managerEmail: parentEmail } })).toMatchObject({ holderId: free.userId });
  expect(await mine(busy)).toMatchObject({ planCode: 'CLASS', family: { holder: false, afterOwn: true } });
  expect((await p.family()).children).toHaveLength(2);
  // The parent still can't do this themselves.
  const first = (await p.family()).children.find((c) => c.first)!;
  await p.call('remove', { memberId: first.memberId }).expect(409);
});

it('an adult’s plan isn’t moved to a child nobody could run it for', async () => {
  const f = await family('firstnoemail');
  const child = await student('firstnoemailchild', { ...minor });
  await join(child, await f.code()).expect(200);
  await expect(removeFirst(f)).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(await opens(f.holder)).toMatchObject({ ownA: true });
  expect(await opens(child)).toMatchObject({ ownA: true });
});

it('the admin list agrees with the app for children on a family', async () => {
  const f = await family('agree', 3);
  const [joined, owner] = [await student('agreeA'), await student('agreeB')];
  const students = get(PlanStudentsService);
  await join(joined, await f.code()).expect(200);
  await prisma.studentFamilyMember.deleteMany({ where: { userId: owner.userId } });
  const agrees = async (s: Student, status: string) => {
    const own = await studentPlanAccess(prisma, flags, s.userId);
    const seen = await students.row(s.userId);
    expect(seen).toMatchObject({ status });
    expect(own!.state).toBe(status === 'ENDING' ? 'ACTIVE' : status);
    expect(seen!.endsAt && Math.round(Date.parse(seen!.endsAt) / 1000)).toBe(Math.round(Date.parse(own!.endsAt!) / 1000));
  };
  await agrees(joined, 'ACTIVE');
  // Their own plan ends soon, but the family's carries on.
  await prisma.studentSubscription.create({ data: { userId: joined.userId, planId: plan.CLASS!.id, billingCycle: 'MONTHLY', months: 1, examAccess: 'ALL_EXAMS', status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 3 * DAY) } });
  await agrees(joined, 'ACTIVE');
  expect((await students.row(joined.userId))!.plan!.code).toBe('CLASS');
  await prisma.studentSubscription.delete({ where: { userId: joined.userId } });
  await endsInDays(f.holder, 5);
  await agrees(joined, 'ENDING');
  await endsInDays(f.holder, -1);
  await agrees(joined, 'GRACE');
  await endsInDays(f.holder, -5);
  expect(await students.row(joined.userId)).toMatchObject({ status: 'ENDED' });
});

it('switching it off keeps a family that has paid, without selling it more', async () => {
  const f = await family('keep');
  const child = await student('keepchild');
  on.family_plan = false;
  await join(child, await f.code()).expect(200);
  for (const s of [f.holder, child]) expect(await opens(s)).toMatchObject({ ownA: true });
  expect(await f.family()).toMatchObject({ renew: null, state: 'ACTIVE' });
  await buy(f.holder, 'FAMILY', 1).expect(404);
  expect(await mine(f.holder)).toMatchObject({ planCode: 'FAMILY', autopayOffer: null });
});
