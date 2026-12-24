import type { Prisma } from '@prisma/client';
import type { ConsentState } from '@rajyarank/contracts';
import type { PrismaService } from '../prisma/prisma.service';

export function isUnder18(dateOfBirth: Date): boolean {
  return (Date.now() - dateOfBirth.getTime()) / (365.25 * 24 * 60 * 60 * 1000) < 18;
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
