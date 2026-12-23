import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { ParentConsentStatus, RequestParentConsent } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { OtpService } from '../auth/otp.service';
import { AppError } from '../common/errors/app-error';

/**
 * Verifiable parental consent for a minor's own account (Phase 9, India
 * DPDP Act) — reuses the exact OTP mechanism every other phone verification
 * in this app already uses (OtpService), just with the destination being
 * the parent's number and purpose PARENT_CONSENT, not the student's own
 * STUDENT_LOGIN. Nothing here changes what a student can do while
 * unverified — gating actual feature access on this is Phase 10's job, once
 * there's a minor-facing feature to gate (self-learning onboarding). This
 * only makes consent collectible and checkable.
 */
@Injectable()
export class ParentConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
  ) {}

  private async requireProfile(principal: Principal) {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId: principal.userId } });
    if (!profile) throw AppError.notFound('Complete onboarding first.');
    return profile;
  }

  async status(principal: Principal): Promise<ParentConsentStatus> {
    const profile = await this.requireProfile(principal);
    if (!profile.isMinor) return { required: false, parentPhone: null, parentEmail: null, verified: false, verifiedAt: null };
    const consent = await this.prisma.parentConsent.findUnique({ where: { studentId: profile.id } });
    return {
      required: true,
      parentPhone: consent?.parentPhone ?? null,
      parentEmail: consent?.parentEmail ?? null,
      verified: !!consent?.otpVerifiedAt && !consent.revokedAt,
      verifiedAt: consent?.otpVerifiedAt?.toISOString() ?? null,
    };
  }

  async request(principal: Principal, dto: RequestParentConsent, ip?: string): Promise<void> {
    const profile = await this.requireProfile(principal);
    if (!profile.isMinor) throw AppError.conflict('Parental consent is only needed for a minor account.');

    await this.prisma.parentConsent.upsert({
      where: { studentId: profile.id },
      create: { studentId: profile.id, parentPhone: dto.parentPhone, parentName: dto.parentName ?? null, parentEmail: dto.parentEmail ?? null, otpSentAt: new Date() },
      update: { parentPhone: dto.parentPhone, parentName: dto.parentName ?? null, parentEmail: dto.parentEmail ?? null, otpSentAt: new Date(), otpVerifiedAt: null, revokedAt: null },
    });
    await this.otp.request(dto.parentPhone, 'SMS', 'PARENT_CONSENT', ip);
  }

  async verify(principal: Principal, code: string): Promise<ParentConsentStatus> {
    const profile = await this.requireProfile(principal);
    const consent = await this.prisma.parentConsent.findUnique({ where: { studentId: profile.id } });
    if (!consent) throw AppError.conflict('Request a code first.');

    await this.otp.verify(consent.parentPhone, 'PARENT_CONSENT', code);
    const updated = await this.prisma.parentConsent.update({ where: { studentId: profile.id }, data: { otpVerifiedAt: new Date() } });
    return { required: true, parentPhone: updated.parentPhone, parentEmail: updated.parentEmail, verified: true, verifiedAt: updated.otpVerifiedAt!.toISOString() };
  }
}
