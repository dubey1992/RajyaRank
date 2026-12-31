import type { BillingCycle, Prisma, PrismaClient, StudentPlanPurchase, StudentSubscriptionPlan } from '@prisma/client';
import { PLAN_SUBJECTS, planSubjectName, type PlanSubject } from '@rajyarank/contracts';

/** After a plan bought for 1, 3 or 12 months ends, it stays open this long. */
export const PLAN_GRACE_MS = 3 * 86_400_000;

const WITH_PLAN = { plan: true, exam: { select: { nameHi: true, nameEn: true } } } satisfies Prisma.StudentSubscriptionInclude;
export type PlanRow = Prisma.StudentSubscriptionGetPayload<{ include: typeof WITH_PLAN }>;
type Db = Pick<PrismaClient, 'studentSubscription' | 'studentPlanPurchase' | 'studentFamilyMember' | 'studyPlan' | '$transaction'>;

/** Adds calendar months. 31 January plus one month is the last day of
 *  February, never a day in March. */
export function addMonths(from: Date, months: number): Date {
  const end = new Date(from);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  end.setUTCDate(Math.min(day, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()));
  return end;
}

export const cycleOf = (months: number): BillingCycle => (months === 12 ? 'ANNUAL' : 'MONTHLY');

type Ends = { months: number | null; status: string; currentPeriodEnd: Date | null };

/** Paid time is left. A plan bought for a set time keeps it even when a later
 *  autopay charge failed. */
export function hasTimeLeft(sub: Ends, now = new Date()): boolean {
  // Saved before paid plans needed Razorpay's confirmation: never paid.
  if (sub.status === 'TRIALING' && !sub.currentPeriodEnd) return false;
  const usable = sub.status === 'ACTIVE' || sub.status === 'TRIALING' || (sub.months !== null && sub.status === 'PAST_DUE');
  return usable && (!sub.currentPeriodEnd || sub.currentPeriodEnd > now);
}

/** Paid time is left, or it is one of the 3 extra days after it. */
export function isOpen(sub: Ends, now = new Date()): boolean {
  return hasTimeLeft(sub, sub.months ? new Date(now.getTime() - PLAN_GRACE_MS) : now);
}

/** Same rule as isOpen, for the plans that open exam courses. */
export function openExamPlans(now = new Date()): Prisma.StudentSubscriptionWhereInput {
  return { months: { not: null }, examAccess: { not: 'NONE' }, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] }, currentPeriodEnd: { gt: new Date(now.getTime() - PLAN_GRACE_MS) } };
}

/** The plan a student is using. The one place that decides it: everything that
 *  asks what a student may use comes here. It is their own plan or, when that
 *  has no time left, the Family plan they are on (SS-03). A Family plan's row
 *  is its holder's, so `userId` on it can be another student's. */
export async function readPlan(prisma: Db, userId: string): Promise<PlanRow | null> {
  const own = await readOwnPlan(prisma, userId);
  if (own && own.plan.priceMonthlyMinor > 0 && hasTimeLeft(own)) return own;
  const family = await familyPlan(prisma, userId);
  if (!family || hasTimeLeft(family)) return family ?? own;
  // Both have ended: the one that lasted longer says where they stand.
  const end = (p: PlanRow | null) => p?.currentPeriodEnd?.getTime() ?? 0;
  return end(own) >= end(family) ? own : family;
}

/** The plan of the family this student joined. Null for the student it was
 *  bought for, whose own plan it is, and once the holder is on another plan. */
export async function familyPlan(prisma: Db, userId: string): Promise<PlanRow | null> {
  const place = await prisma.studentFamilyMember.findFirst({ where: { userId, removedAt: null, family: { holderId: { not: userId } } }, select: { family: { select: { holderId: true } } } });
  const sub = place && (await readOwnPlan(prisma, place.family.holderId));
  return sub?.plan.maxChildren ? sub : null;
}

/** Paid for and not started: the student's own or, on a Family plan, the next
 *  Family plan of its holder. */
export const nextPlanOf = (userId: string, sub: Pick<PlanRow, 'userId'>): Prisma.StudentPlanPurchaseWhereInput => ({
  queuedAt: { not: null }, appliedAt: null, refundedAt: null,
  OR: [{ userId }, ...(sub.userId === userId ? [] : [{ userId: sub.userId, plan: { maxChildren: { not: null } } }])],
});

/** The student's own plan row, never a family's: for paying, renewing and
 *  changing. A plan they paid for that was waiting for this one to end starts
 *  here, the first time anyone looks. */
export async function readOwnPlan(prisma: Db, userId: string): Promise<PlanRow | null> {
  const read = () => prisma.studentSubscription.findUnique({ where: { userId }, include: WITH_PLAN });
  const sub = await read();
  if (!sub || hasTimeLeft(sub)) return sub;
  return (await startWaitingPlan(prisma, userId)) ? read() : sub;
}

export async function startWaitingPlan(prisma: Db, userId: string): Promise<boolean> {
  const waiting = { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null };
  if (!(await prisma.studentPlanPurchase.findFirst({ where: waiting, select: { id: true } }))) return false;
  const started = await prisma.$transaction(async (tx) => {
    await lockStudent(tx, userId);
    const sub = await tx.studentSubscription.findUnique({ where: { userId } });
    const next = await tx.studentPlanPurchase.findFirst({ where: waiting, orderBy: { queuedAt: 'asc' } });
    const now = new Date();
    if (!next || (sub && hasTimeLeft(sub, now))) return null;
    // It starts the moment the last one ended, not when we noticed.
    const ended = sub?.status !== 'CANCELED' && sub?.currentPeriodEnd && sub.currentPeriodEnd < now ? sub.currentPeriodEnd : now;
    await startPurchase(tx, next, ended);
    return next;
  });
  if (started) await refreshStudyPlan(prisma, started);
  return Boolean(started);
}

/** Everything that changes a student's plan takes this lock first, so two
 *  payments arriving together are counted one after the other. */
export async function lockStudent(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
}

/** Makes a paid purchase the student's plan from `from`. Free days still left
 *  aren't lost: the plan opens now and the paid time is counted after them. */
export async function startPurchase(tx: Prisma.TransactionClient, p: StudentPlanPurchase, from: Date) {
  const free = await tx.studentFreeDays.findUnique({ where: { userId: p.userId } });
  const startsAt = free && !free.heldAt && free.endsAt > from ? free.endsAt : from;
  const endsAt = addMonths(startsAt, p.months);
  const data = {
    planId: p.planId, months: p.months, billingCycle: cycleOf(p.months), examAccess: p.examAccess, examId: p.examId, subject: p.subject,
    status: 'ACTIVE' as const, razorpaySubscriptionId: null, trialEndsAt: null, currentPeriodStart: from, currentPeriodEnd: endsAt,
  };
  await tx.studentSubscription.upsert({ where: { userId: p.userId }, update: data, create: { userId: p.userId, ...data } });
  return tx.studentPlanPurchase.update({ where: { id: p.id }, data: { appliedAt: new Date(), startsAt, endsAt } });
}

/** A new plan can open more lessons, so the study plan is made again the next
 *  time the student looks at it. Same as after buying a course. */
export async function refreshStudyPlan(prisma: Pick<Db, 'studyPlan'>, p: { userId: string; examAccess: string }): Promise<void> {
  if (p.examAccess !== 'NONE') await prisma.studyPlan.updateMany({ where: { studentId: p.userId, status: 'ACTIVE' }, data: { status: 'ABANDONED' } });
}

/** The RajyaRank exams a student's plan opens. Courses sold by institutes are
 *  never part of it. */
export interface PlanExams { all: boolean; examIds: string[] }

export async function planExams(prisma: Db, userId: string): Promise<PlanExams> {
  const sub = await readPlan(prisma, userId);
  if (!sub?.months || !isOpen(sub)) return { all: false, examIds: [] };
  // An exam that was removed leaves examId empty. That must not mean "all".
  return { all: sub.examAccess === 'ALL_EXAMS', examIds: sub.examAccess === 'ONE_EXAM' && sub.examId ? [sub.examId] : [] };
}

/** Other names a school course may give the subjects a plan is sold for. */
const ALSO_CALLED: Partial<Record<PlanSubject, string[]>> = {
  MATHS: ['Mathematics', 'Math'],
  SCIENCE: ['General Science'],
  SOCIAL_SCIENCE: ['Social Studies', 'Social Sciences', 'SST'],
  EVS: ['Environmental Studies'],
  POLITICAL_SCIENCE: ['Civics'],
  COMPUTER: ['Computer Science', 'Computers'],
};

/** The subject of RajyaRank's own school courses that a one-subject plan opens,
 *  in every class, or null when the plan isn't for a school subject (OL-07). */
export async function planSubject(prisma: Db, userId: string): Promise<Prisma.SubjectWhereInput | null> {
  const sub = await readPlan(prisma, userId);
  if (!sub?.months || !isOpen(sub) || sub.examAccess !== 'ONE_EXAM' || sub.examId || !sub.subject || !(sub.subject in PLAN_SUBJECTS)) return null;
  const key = sub.subject as PlanSubject;
  const names = [PLAN_SUBJECTS[key].en, ...(ALSO_CALLED[key] ?? [])];
  return {
    deletedAt: null,
    course: { orgId: null, classLevel: { not: null } },
    OR: [...names.map((n) => ({ nameEn: { equals: n, mode: 'insensitive' as const } })), { nameHi: PLAN_SUBJECTS[key].hi }],
  };
}

export const opensExam = (p: PlanExams, examId: string) => p.all || p.examIds.includes(examId);

/** "Class" alone tells a parent nothing. */
export const planTitle = (plan: Pick<StudentSubscriptionPlan, 'nameHi' | 'nameEn'>) => ({ titleHi: `${plan.nameHi} प्लान`, titleEn: `${plan.nameEn} plan` });

/** The exam or subject that was picked, by name. */
export function choiceName(p: { subject: string | null; exam?: { nameHi: string; nameEn: string } | null }): { hi: string | null; en: string | null } {
  return { hi: p.exam?.nameHi ?? planSubjectName(p.subject, true), en: p.exam?.nameEn ?? planSubjectName(p.subject, false) };
}
