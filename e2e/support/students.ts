import path from 'node:path';
import { request, type APIRequestContext, type BrowserContext } from '@playwright/test';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const DAY = 86_400_000;

export type SeededStudent = {
  id: string;
  email: string;
  ctx: APIRequestContext;
  cookies: Parameters<BrowserContext['addCookies']>[0];
};

/** Signs a brand-new student in the real way — an email code, 555555, which
 *  the API accepts only on a local build — then edits their profile directly
 *  with Prisma, same as every other e2e spec's own `student()` helper. */
async function signUp(tag: string, locale: 'hi' | 'en', profile: object = {}): Promise<SeededStudent> {
  const email = `t02-${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  const res = await ctx.post(`${API}/api/v1/auth/student/email-code/verify`, { data: { email, code: '555555', locale } });
  if (!res.ok()) throw new Error(`signUp(${tag}): ${await res.text()}`);
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), ...profile } });
  return { id: id as string, email, ctx, cookies: (await ctx.storageState()).cookies as SeededStudent['cookies'] };
}

/** (a) An exam aspirant, no institute, still inside their 30 free days. */
export async function examAspirantOnFreeDays(locale: 'hi' | 'en' = 'en'): Promise<SeededStudent> {
  const student = await signUp('free-days', locale, { classLevel: null });
  const dates = { startsAt: new Date(Date.now() - 20 * DAY), endsAt: new Date(Date.now() + 10 * DAY) };
  await prisma.studentFreeDays.upsert({ where: { userId: student.id }, update: dates, create: { userId: student.id, ...dates } });
  return student;
}

/** (b) A school student on a paid Class-or-Exam plan a parent paid for — a
 *  ParentPaymentLink the parent followed through to an applied purchase,
 *  behind an active StudentSubscription on the CLASS plan. */
export async function schoolStudentOnParentPaidPlan(locale: 'hi' | 'en' = 'en'): Promise<SeededStudent> {
  const student = await signUp('parent-paid', locale, { classLevel: '8' });
  const plan = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'CLASS' } });
  const now = new Date();
  const periodEnd = new Date(Date.now() + 30 * DAY);
  await prisma.studentSubscription.upsert({
    where: { userId: student.id },
    update: {},
    create: {
      userId: student.id, planId: plan.id, billingCycle: 'MONTHLY', status: 'ACTIVE',
      currentPeriodStart: now, currentPeriodEnd: periodEnd, months: 1, examAccess: plan.examAccess,
    },
  });
  const link = await prisma.parentPaymentLink.create({
    data: {
      tokenHash: `t02-${student.id}`, userId: student.id, planId: plan.id, billingCycle: 'MONTHLY', months: 1,
      amountMinor: plan.priceMonthlyMinor, expiresAt: new Date(Date.now() + DAY),
    },
  });
  // Order.productId is required even for a plan purchase (plans aren't sold
  // through Product/Order themselves — see the schema comment above
  // StudentSubscriptionPlan) — any existing Product id satisfies the column.
  const product = await prisma.product.findFirst({ select: { id: true } });
  const order = product
    ? await prisma.order.create({ data: { userId: student.id, productId: product.id, status: 'PAID', amountMinor: plan.priceMonthlyMinor, currency: 'INR' } }).catch(() => null)
    : null;
  if (order) {
    await prisma.studentPlanPurchase.create({
      data: {
        orderId: order.id, userId: student.id, planId: plan.id, months: 1, examAccess: plan.examAccess,
        parentLinkId: link.id, appliedAt: now, startsAt: now, endsAt: periodEnd,
      },
    });
  }
  return student;
}

/** (c) A student who belongs to an institute (the first ACTIVE organization
 *  in seed data — same lookup bulk-mock-test.spec.ts / student-menu.spec.ts
 *  already rely on). */
export async function instituteStudent(locale: 'hi' | 'en' = 'en'): Promise<SeededStudent> {
  const org = await prisma.organization.findFirstOrThrow({ where: { status: 'ACTIVE' }, select: { id: true } });
  const student = await signUp('institute', locale, { classLevel: '10' });
  await prisma.user.update({ where: { id: student.id }, data: { orgId: org.id } });
  return student;
}

/** (d) A minor (under 18) who has NOT yet given or received parent consent —
 *  no ParentConsent row at all, same as a brand-new child signup. */
export async function minorWithoutParentConsent(locale: 'hi' | 'en' = 'en'): Promise<SeededStudent> {
  return signUp('minor', locale, { isMinor: true, classLevel: '6', dateOfBirth: new Date(Date.now() - 12 * 365.25 * DAY) });
}

export async function disposeSeededStudents(...students: (SeededStudent | undefined)[]): Promise<void> {
  for (const s of students) await s?.ctx.dispose();
}
