import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { ConsentLink, ConsentLinkView } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { sha256 } from '../common/crypto.util';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { ParentConsentService } from './parent-consent.service';
import { CONSENT_SELECT, consentState, firstNameOf } from './parent-consent.util';
import { PROGRESS_SELECT, parentSees } from './parent-progress.util';

const DAY_SECONDS = 86_400;
const LINKS_PER_DAY = 10;
const CODES_PER_LINK = 10;

const LINK_INCLUDE = {
  student: { select: { ...CONSENT_SELECT, ...PROGRESS_SELECT, id: true, userId: true, parentConsent: { select: { otpVerifiedAt: true, revokedAt: true, verifiedBy: true } }, user: { select: { orgId: true, displayName: true, locale: true, email: true, status: true, deletedAt: true } } } },
} as const;

/** The link a child sends to a parent, who agrees from their own phone (OL-08).
 *  The parent has no account: the token opens the page, and only a code sent to
 *  an email they type can agree. */
@Injectable()
export class ParentLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly features: FeatureFlagsService,
    private readonly consent: ParentConsentService,
  ) {}

  async share(principal: Principal): Promise<ConsentLink> {
    const profile = await this.consent.requireProfile(principal);
    await this.features.assertOn('parent_link', principal);
    if (!profile.isMinor) throw AppError.conflict('Parental consent is only needed for a minor account.');
    if (!(await this.redis.allow(`consent-links:${profile.id}`, LINKS_PER_DAY, DAY_SECONDS))) {
      throw AppError.conflict(profile.user.locale === 'hi' ? 'आज के लिए इतने ही लिंक बन सकते हैं। पहले वाला लिंक भेजें, या कल फिर कोशिश करें।' : 'You’ve made the most links allowed in a day. Send an earlier one, or try again tomorrow.');
    }
    const link = this.consent.newLink(profile.user.locale === 'hi' ? 'hi' : 'en');
    await this.prisma.parentConsentLink.create({ data: { ...link.data, studentId: profile.id, shared: true } });
    return { url: link.url, expiresAt: link.data.expiresAt.toISOString() };
  }

  async view(token: string): Promise<ConsentLinkView> {
    const { state, link } = await this.find(token);
    if (state !== 'OPEN') return { state };
    return {
      state,
      childFirstName: link.shared ? firstNameOf(link.student.user.displayName) : null,
      email: link.parentEmail,
      seesChats: parentSees(link.student) === 'CHATS',
    };
  }

  async sendCode(token: string, email: string, ip?: string): Promise<{ sent: true }> {
    const link = await this.open(token);
    const { user, id } = link.student;
    const locale = user.locale === 'hi' ? 'hi' : 'en';
    this.consent.assertNotOwnEmail(user.email, email, locale);
    // Someone with the link could otherwise email codes to many strangers.
    if (!(await this.redis.allow(`consent-link-codes:${id}`, CODES_PER_LINK, DAY_SECONDS))) throw AppError.otpTooManyAttempts();
    await this.consent.emailCode(email, locale, ip, { onPage: true });
    await this.prisma.parentConsentLink.update({ where: { id: link.id }, data: { parentEmail: email } });
    return { sent: true };
  }

  async confirm(token: string, code: string): Promise<{ confirmed: true }> {
    const link = await this.open(token);
    if (!link.parentEmail) throw AppError.conflict('Request a code first.');
    await this.consent.confirmEmail(link.student.id, link.parentEmail, code, { by: null, link: true });
    return { confirmed: true };
  }

  private async open(token: string) {
    const found = await this.find(token);
    if (found.state !== 'OPEN') throw AppError.notFound('This link has expired.');
    return found.link;
  }

  private async find(token: string) {
    const link = await this.prisma.parentConsentLink.findUnique({ where: { tokenHash: sha256(token) }, include: LINK_INCLUDE });
    if (!link || !(await this.features.isOn('parent_link'))) return { state: 'CLOSED' as const };
    const { student } = link;
    const { user, parentConsent } = student;
    if (!student.isMinor || user.status !== 'ACTIVE' || user.deletedAt) return { state: 'CLOSED' as const };
    // Only a parent's own emailed code closes the question. An institute's
    // record or an older SMS one still leaves a parent email to confirm.
    if (consentState(student) === 'PARENT' && parentConsent?.verifiedBy === 'EMAIL') return { state: 'CONFIRMED' as const };
    const withdrawn = [parentConsent, ...student.instituteConsents].some((c) => c?.revokedAt && c.revokedAt > link.createdAt);
    if (withdrawn || link.expiresAt <= new Date()) return { state: 'CLOSED' as const };
    return { state: 'OPEN' as const, link };
  }
}
