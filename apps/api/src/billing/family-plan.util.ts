import type { Prisma, StudentSubscriptionPlan } from '@prisma/client';
import { FAMILY_PLACE_DAYS } from '@rajyarank/contracts';
import { hasTimeLeft, isOpen } from './student-plan.util';

const DAY_MS = 86_400_000;
export const isFamily = (plan: { maxChildren: number | null }) => plan.maxChildren !== null;

/** The address a parent proved is theirs. Nothing is sent to any other. */
export function provenEmail(consent: { parentEmail: string | null; verifiedBy: string | null; otpVerifiedAt: Date | null; revokedAt: Date | null } | null | undefined): string | null {
  return consent?.verifiedBy === 'EMAIL' && consent.otpVerifiedAt && !consent.revokedAt ? consent.parentEmail : null;
}

/** Who runs a family bought for this student: the parent who gave consent, or
 *  an adult student with a confirmed email. */
export async function managerEmailOf(db: Pick<Prisma.TransactionClient, 'user'>, holderId: string): Promise<string | null> {
  const user = await db.user.findUnique({
    where: { id: holderId },
    select: { email: true, emailVerified: true, studentProfile: { select: { isMinor: true, parentConsent: { select: { parentEmail: true, verifiedBy: true, otpVerifiedAt: true, revokedAt: true } } } } },
  });
  const email = user?.studentProfile?.isMinor ? provenEmail(user.studentProfile.parentConsent) : user?.emailVerified ? user.email : null;
  return email?.trim().toLowerCase() ?? null;
}

/** A Family plan was paid for: the student it was bought for gets the first
 *  place. Paying again keeps the children already on it. The caller holds the
 *  lock on this student. */
export async function ensureFamily(tx: Prisma.TransactionClient, holderId: string, maxChildren: number): Promise<string> {
  const managerEmail = await managerEmailOf(tx, holderId);
  const { id } = await tx.studentFamily.upsert({
    where: { holderId },
    create: { holderId, maxChildren, managerEmail },
    update: { maxChildren, ...(managerEmail ? { managerEmail } : {}) },
  });
  const place = await tx.studentFamilyMember.findFirst({ where: { userId: holderId, removedAt: null } });
  if (place?.familyId === id) return id;
  if (place) await tx.studentFamilyMember.update({ where: { id: place.id }, data: { removedAt: new Date(), removedBy: 'MOVED' } });
  await tx.studentFamilyMember.create({ data: { familyId: id, userId: holderId } });
  return id;
}

/** Places on a family's plan. A raised setting counts for everyone at once; a
 *  lowered one only from the next payment, and takes no child off. */
export function familyPlaces(family: { maxChildren: number }, plan: { maxChildren: number | null }, members: { removedAt: Date | null }[], now = new Date()): { max: number; left: number; nextPlaceAt: Date | null } {
  const max = Math.max(family.maxChildren, plan.maxChildren ?? 0);
  const held = members.flatMap((m) => (m.removedAt ? [m.removedAt.getTime() + FAMILY_PLACE_DAYS * DAY_MS] : [])).filter((until) => until > now.getTime()).sort((a, b) => a - b);
  const active = members.filter((m) => !m.removedAt).length;
  const over = active + held.length - max; // how many must open before one is free
  const opens = over >= 0 ? held[over] : undefined;
  return { max, left: Math.max(0, -over), nextPlaceAt: opens ? new Date(opens) : null };
}

export interface FamilyStanding {
  /** WAITING: paid for, and starts when the holder's own plan ends. */
  state: 'WAITING' | 'ACTIVE' | 'GRACE' | 'ENDED';
  plan: StudentSubscriptionPlan | null;
  startsAt: Date | null;
  endsAt: Date | null;
  autopay: boolean;
  examAccess: string;
  /** Another Family period is already paid for. */
  paidAhead: boolean;
}

/** Where a family's plan stands, from its holder's plan. */
export async function familyStanding(db: Pick<Prisma.TransactionClient, 'studentSubscription' | 'studentPlanPurchase'>, holderId: string, now = new Date()): Promise<FamilyStanding> {
  const [sub, next] = await Promise.all([
    db.studentSubscription.findUnique({ where: { userId: holderId }, include: { plan: true } }),
    db.studentPlanPurchase.findFirst({ where: { userId: holderId, queuedAt: { not: null }, appliedAt: null, refundedAt: null, plan: { maxChildren: { not: null } } }, orderBy: { queuedAt: 'asc' }, include: { plan: true } }),
  ]);
  const paidAhead = Boolean(next);
  if (sub?.months && isFamily(sub.plan)) {
    const standing = { plan: sub.plan, startsAt: null, endsAt: sub.currentPeriodEnd, autopay: Boolean(sub.razorpaySubscriptionId) && sub.status !== 'CANCELED', examAccess: sub.examAccess, paidAhead };
    if (hasTimeLeft(sub, now)) return { state: 'ACTIVE', ...standing };
    if (!next) return { state: isOpen(sub, now) ? 'GRACE' : 'ENDED', ...standing };
  }
  if (next) return { state: 'WAITING', plan: next.plan, startsAt: next.startsAt, endsAt: next.endsAt, autopay: false, examAccess: next.examAccess, paidAhead };
  return { state: 'ENDED', plan: null, startsAt: null, endsAt: null, autopay: false, examAccess: 'NONE', paidAhead };
}
