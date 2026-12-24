import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { sameMailbox, type ParentConsentStatus, type RequestParentConsent } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OtpService } from '../auth/otp.service';
import { parentConsentEmail } from '../notifications/email-templates/auth';
import { AppError } from '../common/errors/app-error';
import { lacksParentConsent } from './parent-consent.util';

/** Longer than a login code: the parent may not be next to the child. */
const CONSENT_CODE_TTL_SECONDS = 30 * 60;

/**
 * Parental consent for a student under 18 (India DPDP Act). The parent gets a
 * one-time code by email and the student enters it (SS-01). The phone number is
 * kept but not proven. Self-learning and the AI tutor check the result; see
 * docs/parent-consent.md.
 */
@Injectable()
export class ParentConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly audit: AuditService,
  ) {}

  private async requireProfile(principal: Principal) {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId: principal.userId },
      include: { user: { select: { email: true, locale: true } } },
    });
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
      // Also true when the student's institute has recorded consent.
      verified: !(await lacksParentConsent(this.prisma, principal.userId)),
      verifiedAt: consent?.otpVerifiedAt?.toISOString() ?? null,
    };
  }

  async request(principal: Principal, dto: RequestParentConsent, ip?: string): Promise<void> {
    const profile = await this.requireProfile(principal);
    if (!profile.isMinor) throw AppError.conflict('Parental consent is only needed for a minor account.');
    const locale = profile.user.locale === 'hi' ? 'hi' : 'en';
    if (profile.user.email && sameMailbox(profile.user.email, dto.parentEmail)) {
      throw AppError.conflict(
        locale === 'hi'
          ? 'यह इसी खाते का ईमेल है। अभिभावक का अलग ईमेल भरें।'
          : 'That is this account’s own email. Enter a different email that belongs to your parent.',
      );
    }

    // First, so a refused request (too many tries) leaves earlier consent alone.
    await this.otp.request(dto.parentEmail, 'EMAIL', 'PARENT_CONSENT', ip, {
      ttlSeconds: CONSENT_CODE_TTL_SECONDS,
      locale,
      build: (code, minutes) => parentConsentEmail(locale, code, minutes),
    });

    const contact = { parentPhone: dto.parentPhone, parentName: dto.parentName ?? null, parentEmail: dto.parentEmail, otpSentAt: new Date() };
    await this.prisma.parentConsent.upsert({
      where: { studentId: profile.id },
      create: { studentId: profile.id, ...contact },
      // revokedAt stays until the parent confirms again, so asking for a code
      // doesn't hide that consent was withdrawn.
      update: { ...contact, otpVerifiedAt: null, verifiedBy: null },
    });
  }

  async verify(principal: Principal, code: string): Promise<ParentConsentStatus> {
    const profile = await this.requireProfile(principal);
    const consent = await this.prisma.parentConsent.findUnique({ where: { studentId: profile.id } });
    // A code sent before consent was withdrawn no longer counts.
    const stale = !!consent?.revokedAt && !!consent.otpSentAt && consent.otpSentAt < consent.revokedAt;
    if (!consent?.parentEmail || stale) throw AppError.conflict('Request a code first.');

    await this.otp.verify(consent.parentEmail, 'PARENT_CONSENT', code);
    const updated = await this.prisma.parentConsent.update({ where: { studentId: profile.id }, data: { otpVerifiedAt: new Date(), verifiedBy: 'EMAIL', revokedAt: null } });
    // The proof that consent was given. Contact details stay out of the log.
    await this.audit.record({ actorUserId: principal.userId, action: 'parent_consent.verified', targetType: 'ParentConsent', targetId: consent.id, result: 'SUCCESS', after: { verifiedBy: 'EMAIL' } });
    return { required: true, parentPhone: updated.parentPhone, parentEmail: updated.parentEmail, verified: true, verifiedAt: updated.otpVerifiedAt!.toISOString() };
  }
}
