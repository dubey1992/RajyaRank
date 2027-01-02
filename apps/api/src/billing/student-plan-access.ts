import { Prisma, type PrismaClient } from '@prisma/client';
import type { PlanAccessView } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PLAN_GRACE_MS, familyPlan, hasTimeLeft, nextPlanOf, readPlan } from './student-plan.util';

export const DAY_MS = 86_400_000;
type Db = Pick<PrismaClient, 'user' | 'entitlement' | 'auditLog' | 'studentFreeDays' | 'studentSubscriptionPlan' | 'studentSubscription' | 'studentPlanPurchase' | 'studentFamilyMember' | 'studyPlan' | '$transaction'>;

/** Gives students their free days, starting now, unless they already have
 *  them. Later changes to the setting reach only students who start after. */
export async function startFreeDays(prisma: Pick<Db, 'studentFreeDays' | 'studentSubscriptionPlan' | 'auditLog'>, userIds: string[]) {
  const free = await prisma.studentSubscriptionPlan.findUnique({ where: { code: 'FREE' }, select: { freeDays: true } });
  if (!free?.freeDays || !userIds.length) return []; // no limit set
  const startsAt = new Date();
  const endsAt = new Date(startsAt.getTime() + free.freeDays * DAY_MS);
  const started = await prisma.studentFreeDays.createManyAndReturn({ data: userIds.map((userId) => ({ userId, startsAt, endsAt })), skipDuplicates: true });
  if (started.length) {
    await prisma.auditLog.createMany({
      data: started.map((f) => ({ action: 'student_plan.free_days_started', targetType: 'User', targetId: f.userId, result: 'SUCCESS' as const, after: { days: free.freeDays, endsAt: endsAt.toISOString() } })),
    });
  }
  return started;
}

/** The switch went off or on. Free days stop counting while it is off, so
 *  nobody comes back to find them used up. */
export async function holdFreeDays(prisma: Pick<PrismaClient, 'studentFreeDays' | '$executeRaw'>, on: boolean): Promise<void> {
  if (on) await prisma.$executeRaw(Prisma.sql`UPDATE student_free_days SET ends_at = ends_at + ((NOW() AT TIME ZONE 'UTC') - held_at), held_at = NULL WHERE held_at IS NOT NULL`);
  else await prisma.studentFreeDays.updateMany({ where: { heldAt: null, endsAt: { gt: new Date() } }, data: { heldAt: new Date() } });
}

/** What the student can use now. Null while the switch is off, for staff and
 *  for students with an institute, who are never paused. Also null for a new
 *  student who isn't approved: their free days start with the approval. */
export async function studentPlanAccess(prisma: Db, features: Pick<FeatureFlagsService, 'isOn'>, userId: string): Promise<PlanAccessView | null> {
  if (!(await features.isOn('one_student_plan'))) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { kind: true, orgId: true, studentFreeDays: true, signUpApproval: { select: { status: true } } } });
  if (user?.kind !== 'STUDENT' || user.orgId || (user.signUpApproval && user.signUpApproval.status !== 'APPROVED')) return null;

  const sub = await readPlan(prisma, userId);
  const free = user.studentFreeDays ?? (await startFreeDays(prisma, [userId]))[0] ?? (await prisma.studentFreeDays.findUnique({ where: { userId } }));
  const now = new Date();
  const freeUntil = free && free.endsAt > now ? free.endsAt.toISOString() : null;
  const view = (state: PlanAccessView['state'], endsAt: Date | null, renews = false): PlanAccessView => ({ state, paused: state === 'FREE_ENDED' || state === 'ENDED', endsAt: endsAt?.toISOString() ?? null, renews, freeUntil });

  const paid = sub && sub.plan.priceMonthlyMinor > 0 && sub.currentPeriodEnd ? { ...sub, end: sub.currentPeriodEnd } : null;
  if (paid && hasTimeLeft(paid, now)) {
    const next = await prisma.studentPlanPurchase.count({ where: nextPlanOf(userId, paid) });
    let goesOn = Boolean(paid.razorpaySubscriptionId) || next > 0;
    if (!goesOn && paid.userId === userId) {
      // Their family's plan takes over when their own one ends.
      const family = await familyPlan(prisma, userId);
      goesOn = Boolean(family?.currentPeriodEnd && hasTimeLeft(family, now) && family.currentPeriodEnd > paid.end);
    }
    return view('ACTIVE', paid.end, goesOn);
  }
  // Pro and Plus were bought before there was one plan list.
  if (await prisma.entitlement.count({ where: { userId, status: 'ACTIVE', product: { kind: 'SUBSCRIPTION' }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } })) return view('ACTIVE', null);
  // No row means the setting has no limit.
  if (!free || freeUntil) return view('FREE', free?.endsAt ?? null);
  // An older autopay plan gets the 3 days too: its next charge can be late.
  const graceEnd = paid ? new Date(paid.end.getTime() + PLAN_GRACE_MS) : null;
  if (paid && paid.status !== 'CANCELED' && graceEnd! > now) return view('GRACE', graceEnd);
  return paid && paid.end > free.endsAt && paid.end <= now ? view('ENDED', paid.end) : view('FREE_ENDED', free.endsAt);
}

/** True when lessons, tests and the tutor wait for a plan. */
export async function planEnded(prisma: Db, features: Pick<FeatureFlagsService, 'isOn'>, userId: string): Promise<boolean> {
  return (await studentPlanAccess(prisma, features, userId))?.paused ?? false;
}

/** Throws PLAN_ENDED. Only for starting something: a test or a check already
 *  begun can always be finished. */
export async function assertPlanOpen(prisma: Db, features: Pick<FeatureFlagsService, 'isOn'>, userId: string, hi?: boolean): Promise<void> {
  const access = await studentPlanAccess(prisma, features, userId);
  if (!access?.paused) return;
  const useHindi = hi ?? (await prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }))?.locale === 'hi';
  throw AppError.planEnded(access.state === 'ENDED', useHindi);
}
