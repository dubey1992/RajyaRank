import type { Prisma } from '@prisma/client';
import type { ConsentState } from '@rajyarank/contracts';
import type { PrismaService } from '../prisma/prisma.service';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AppError } from '../common/errors/app-error';

export function isUnder18(dateOfBirth: Date): boolean {
  return (Date.now() - dateOfBirth.getTime()) / (365.25 * 24 * 60 * 60 * 1000) < 18;
}

/** With the switch on, a student under 18 can't pay: a parent does (SS-02).
 *  Gives the error to throw, or null when this student may pay. The date is
 *  checked too, because isMinor stays set after an 18th birthday. */
export async function parentMustPay(prisma: PrismaService, features: FeatureFlagsService, userId: string): Promise<AppError | null> {
  if (!(await features.isOn('parent_pays'))) return null;
  const profile = await prisma.studentProfile.findUnique({ where: { userId }, select: { isMinor: true, dateOfBirth: true, user: { select: { locale: true } } } });
  const child = profile?.isMinor && (!profile.dateOfBirth || isUnder18(profile.dateOfBirth));
  return child ? AppError.parentPaymentRequired(profile.user.locale === 'hi') : null;
}

/** Everything consentState needs. */
export const CONSENT_SELECT = {
  isMinor: true,
  parentConsent: { select: { otpVerifiedAt: true, revokedAt: true } },
  instituteConsents: { select: { orgId: true, revokedAt: true } },
  user: { select: { orgId: true } },
} satisfies Prisma.StudentProfileSelect;

type ConsentProfile = Prisma.StudentProfileGetPayload<{ select: typeof CONSENT_SELECT }>;

export function hasWithdrawnConsent(p: Pick<ConsentProfile, 'parentConsent' | 'instituteConsents'>): boolean {
  return !!p.parentConsent?.revokedAt || p.instituteConsents.some((c) => c.revokedAt);
}

/** An institute's word counts only for a student who is still with it. */
export function consentState(p: ConsentProfile | null): ConsentState {
  if (!p?.isMinor) return 'NOT_NEEDED';
  if (p.parentConsent?.otpVerifiedAt && !p.parentConsent.revokedAt) return 'PARENT';
  if (p.user.orgId && p.instituteConsents.some((c) => c.orgId === p.user.orgId && !c.revokedAt)) return 'INSTITUTE';
  return hasWithdrawnConsent(p) ? 'WITHDRAWN' : 'MISSING';
}

/** True for a student under 18 with no parent consent on record. */
export async function lacksParentConsent(prisma: PrismaService, userId: string): Promise<boolean> {
  const state = consentState(await prisma.studentProfile.findUnique({ where: { userId }, select: CONSENT_SELECT }));
  return state === 'MISSING' || state === 'WITHDRAWN';
}
