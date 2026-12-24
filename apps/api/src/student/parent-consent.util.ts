import type { PrismaService } from '../prisma/prisma.service';

/** True for a student under 18 with no parent consent on record. */
export async function lacksParentConsent(prisma: PrismaService, userId: string): Promise<boolean> {
  const profile = await prisma.studentProfile.findUnique({
    where: { userId },
    select: { isMinor: true, parentConsent: { select: { otpVerifiedAt: true, revokedAt: true } } },
  });
  if (!profile?.isMinor) return false;
  return !profile.parentConsent?.otpVerifiedAt || !!profile.parentConsent.revokedAt;
}
