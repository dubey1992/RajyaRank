import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import { CONSENT_LINK_DAYS, sameMailbox, type ParentConsentStatus, type RequestParentConsent } from '@rajyarank/contracts';
import type { ParentConsent } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { OtpService } from '../auth/otp.service';
import { parentAgreedEmail, parentConsentEmail } from '../notifications/email-templates/auth';
import { AppError } from '../common/errors/app-error';
import { randomToken, sha256 } from '../common/crypto.util';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { NotificationService } from '../notifications/notification.service';
import { NotifierService } from '../notifications/notifier.service';
import { lacksParentConsent } from './parent-consent.util';
import { PROGRESS_SELECT, parentSees } from './parent-progress.util';

/** Longer than a login code: the parent may not be next to the child. */
const CONSENT_CODE_TTL_SECONDS = 30 * 60;

/**
 * Parental consent for a student under 18 (India DPDP Act). The parent gets a
 * one-time code by email and the student enters it (SS-01). The phone number is
 * kept but not proven. With `parent_link` on, a parent can also agree on their
 * own phone: see parent-links.service.ts (OL-08). Self-learning and the AI tutor check the result; see
 * docs/parent-consent.md.
 */
@Injectable()
export class ParentConsentService {
  private readonly logger = new Logger(ParentConsentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly notifier: NotifierService,
    private readonly notifications: NotificationService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  async requireProfile(principal: Principal) {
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
      ...((await this.features.isOn('parent_link')) ? await this.sharing(profile.id, consent) : {}),
    };
  }

  /** Who has been asked and hasn't answered, for "Waiting for your parent". */
  private async sharing(studentId: string, consent: ParentConsent | null): Promise<Pick<ParentConsentStatus, 'canShare' | 'confirmed' | 'waiting'>> {
    const confirmed = !!consent?.otpVerifiedAt && !consent.revokedAt && consent.verifiedBy === 'EMAIL';
    if (confirmed) return { canShare: true, confirmed, waiting: null };
    const since = consent?.revokedAt ?? new Date(0);
    const emailed = !consent?.otpVerifiedAt && consent?.parentEmail && consent.otpSentAt && consent.otpSentAt > since;
    const link = await this.prisma.parentConsentLink.findFirst({ where: { studentId, expiresAt: { gt: new Date() }, createdAt: { gt: since } }, select: { id: true } });
    return { canShare: true, confirmed, waiting: emailed ? { sentTo: consent.parentEmail } : link ? { sentTo: null } : null };
  }

  /** The child already knows their own email, so a code there proves nothing. */
  assertNotOwnEmail(own: string | null, parentEmail: string, locale: 'hi' | 'en'): void {
    if (!own || !sameMailbox(own, parentEmail)) return;
    throw AppError.conflict(
      locale === 'hi'
        ? 'यह इसी खाते का ईमेल है। अभिभावक का अलग ईमेल भरें।'
        : 'That is this account’s own email. Enter a different email that belongs to your parent.',
    );
  }

  /** After "#", so the token never reaches a server log or another site. */
  newLink(locale: 'hi' | 'en') {
    const token = randomToken();
    return {
      url: `${this.env.WEB_PUBLIC_URL}/${locale}/parent-consent#${token}`,
      data: { tokenHash: sha256(token), expiresAt: new Date(Date.now() + CONSENT_LINK_DAYS * 86_400_000) },
    };
  }

  async emailCode(email: string, locale: 'hi' | 'en', ip: string | undefined, opts: { url?: string; onPage?: boolean } = {}): Promise<void> {
    await this.otp.request(email, 'EMAIL', 'PARENT_CONSENT', ip, {
      ttlSeconds: CONSENT_CODE_TTL_SECONDS,
      locale,
      build: (code, minutes) => parentConsentEmail(locale, code, minutes, opts),
    });
  }

  async request(principal: Principal, dto: RequestParentConsent, ip?: string): Promise<void> {
    const profile = await this.requireProfile(principal);
    if (!profile.isMinor) throw AppError.conflict('Parental consent is only needed for a minor account.');
    const locale = profile.user.locale === 'hi' ? 'hi' : 'en';
    this.assertNotOwnEmail(profile.user.email, dto.parentEmail, locale);
    // Lets the parent agree on their own phone, even after the code runs out.
    const link = (await this.features.isOn('parent_link')) ? this.newLink(locale) : null;

    // First, so a refused request (too many tries) leaves earlier consent alone.
    await this.emailCode(dto.parentEmail, locale, ip, { url: link?.url });
    if (link) await this.prisma.parentConsentLink.create({ data: { ...link.data, studentId: profile.id, shared: false, parentEmail: dto.parentEmail } });

    const contact = { parentPhone: dto.parentPhone ?? null, parentName: dto.parentName ?? null, parentEmail: dto.parentEmail, otpSentAt: new Date() };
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

    const updated = await this.confirmEmail(profile.id, consent.parentEmail, code, { by: principal.userId });
    return { required: true, parentPhone: updated.parentPhone, parentEmail: updated.parentEmail, verified: true, verifiedAt: updated.otpVerifiedAt!.toISOString() };
  }

  /** The one place a parent's code becomes consent, typed by the child or, with
   *  a link, by the parent. */
  async confirmEmail(studentId: string, parentEmail: string, code: string, { by, link = false }: { by: string | null; link?: boolean }): Promise<ParentConsent> {
    await this.otp.verify(parentEmail, 'PARENT_CONSENT', code);
    const agreed = { parentEmail, otpVerifiedAt: new Date(), verifiedBy: 'EMAIL', revokedAt: null };
    const saved = await this.prisma.parentConsent.upsert({ where: { studentId }, create: { studentId, ...agreed }, update: agreed });
    // The proof that consent was given. Contact details stay out of the log.
    await this.audit.record({ actorUserId: by, action: 'parent_consent.verified', targetType: 'ParentConsent', targetId: saved.id, result: 'SUCCESS', after: { verifiedBy: 'EMAIL', ...(link ? { link } : {}) } });
    if (await this.features.isOn('parent_link')) {
      // Consent is saved, so a message that fails mustn't say otherwise.
      await this.tellBoth(studentId, parentEmail, link).catch((e: Error) => this.logger.error(`Consent messages not sent: ${e.message}`));
    }
    return saved;
  }

  private async tellBoth(studentId: string, parentEmail: string, link: boolean): Promise<void> {
    const profile = await this.prisma.studentProfile.findUniqueOrThrow({ where: { id: studentId }, select: { ...PROGRESS_SELECT, userId: true, user: { select: { locale: true } } } });
    const locale = profile.user.locale === 'hi' ? 'hi' : 'en';
    if (link) {
      await this.notifications.emit({
        userId: profile.userId, category: 'COURSE_ACCESS',
        titleHi: 'आपके अभिभावक ने सहमति दे दी', titleEn: 'Your parent said yes',
        bodyHi: 'अब आप RajyaRank AI ट्यूटर से सवाल पूछ सकते हैं।', bodyEn: 'You can now ask RajyaRank AI Tutor questions.',
      });
    }
    const { subject, html } = parentAgreedEmail(locale, `${this.env.WEB_PUBLIC_URL}/${locale}/parent-progress`, parentSees(profile) === 'CHATS');
    await this.notifier.sendEmail({ to: parentEmail, subject, html, locale });
  }
}
