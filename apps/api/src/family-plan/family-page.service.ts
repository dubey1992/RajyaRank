import { Injectable, Logger } from '@nestjs/common';
import type { FamilyAction, FamilyApprove, FamilyCodeRequest, FamilyDecline, FamilyNewCode, FamilyOpen, FamilyOpened, FamilyPageView, FamilyRemove, FamilyView, PlanChoice, PlanMonths } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { OtpService } from '../auth/otp.service';
import { familyPlaces, isFamily } from '../billing/family-plan.util';
import { FamilyPlansService, managedBy, running } from '../billing/family-plans.service';
import { hasTimeLeft, readOwnPlan } from '../billing/student-plan.util';
import { randomToken, sha256 } from '../common/crypto.util';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { familyCodeEmail } from '../notifications/email-templates/family';
import { ParentPaymentsService } from '../parent-payments/parent-payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { CONSENT_SELECT, consentState, firstNameOf, isUnder18 } from '../student/parent-consent.util';

const CODE_TTL_SECONDS = 15 * 60;
const SESSION_SECONDS = 30 * 60;
const TRIES = 5;

interface Session { email: string; locale: 'hi' | 'en' }

const FAMILY_INCLUDE = {
  holder: { select: { id: true, orgId: true, deletedAt: true, studentProfile: { select: { isMinor: true } } } },
  invites: { where: { usedAt: null, cancelledAt: null }, orderBy: { createdAt: 'desc' }, take: 1, select: { expiresAt: true } },
  members: {
    orderBy: { joinedAt: 'asc' },
    select: {
      id: true, userId: true, removedAt: true,
      user: { select: { displayName: true, deletedAt: true, studentProfile: { select: { ...CONSENT_SELECT, dateOfBirth: true, parentConsent: { select: { otpVerifiedAt: true, revokedAt: true, parentEmail: true, verifiedBy: true } } } } } },
    },
  },
} as const;

/** "My family" (SS-03), for whoever pays for a Family plan. No account: a code
 *  to the email the plan is run from opens the page for half an hour. */
@Injectable()
export class FamilyPageService {
  private readonly logger = new Logger(FamilyPageService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly otp: OtpService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly families: FamilyPlansService,
    private readonly payments: ParentPaymentsService,
  ) {}

  /** The answer, its limits and its timing are the same whether or not we know
   *  the email, so nobody can find out who has a Family plan. */
  async sendCode({ email, locale }: FamilyCodeRequest, ip?: string): Promise<{ sent: true }> {
    if (!(await this.redis.allow(`family-page:${email}`, TRIES, CODE_TTL_SECONDS))) throw AppError.otpTooManyAttempts();
    const send = async () => {
      if (!(await this.prisma.studentFamily.count({ where: managedBy(email) }))) return;
      await this.otp.request(email, 'EMAIL', 'FAMILY_PLAN', ip, { ttlSeconds: CODE_TTL_SECONDS, locale, build: (code, minutes) => familyCodeEmail(locale, code, minutes) });
    };
    void send().catch((e: Error) => this.logger.error(`Family code not sent: ${e.message}`));
    return { sent: true };
  }

  async open({ email, code, locale }: FamilyOpen): Promise<FamilyOpened> {
    if (!(await this.redis.allow(`family-page-try:${email}`, TRIES, CODE_TTL_SECONDS))) throw AppError.otpTooManyAttempts();
    try {
      await this.otp.verify(email, 'FAMILY_PLAN', code);
    } catch (e) {
      if (e instanceof AppError) throw AppError.otpInvalid(); // an expired code would show the email is known
      throw e;
    }
    const session = randomToken();
    await this.redis.client.set(key(session), JSON.stringify({ email, locale } satisfies Session), 'EX', SESSION_SECONDS);
    const holders = await this.prisma.studentFamily.findMany({ where: managedBy(email), select: { id: true, holderId: true } });
    for (const f of holders) await this.audit.record({ actorUserId: null, action: 'student_plan.family_opened', targetType: 'User', targetId: f.holderId, result: 'SUCCESS', after: { familyId: f.id, byParent: true } });
    return { session, ...(await this.page(email)) };
  }

  async view(session: string): Promise<FamilyPageView> {
    return this.page((await this.who(session)).email);
  }

  async newCode(dto: FamilyAction): Promise<FamilyNewCode> {
    const { locale } = await this.mine(dto);
    return this.families.newCode(dto.familyId, locale);
  }

  async approve(dto: FamilyApprove): Promise<FamilyPageView> {
    const { email, locale } = await this.mine(dto);
    await this.families.approve(dto.familyId, dto.requestId, email, locale);
    return this.page(email);
  }

  async decline({ session, requestId }: FamilyDecline): Promise<FamilyPageView> {
    const { email } = await this.who(session);
    await this.families.decline(requestId, email);
    return this.page(email);
  }

  async remove(dto: FamilyRemove): Promise<FamilyPageView> {
    const { email, locale } = await this.mine(dto);
    await this.families.remove(dto.familyId, dto.memberId, { as: 'PARENT' }, locale);
    return this.page(email);
  }

  /** The same payment page a parent gets by email, opened from here. */
  async renew(dto: FamilyAction): Promise<{ token: string }> {
    const { locale } = await this.mine(dto);
    const family = await this.prisma.studentFamily.findUniqueOrThrow({ where: { id: dto.familyId }, include: { holder: { select: { id: true, orgId: true, studentProfile: { select: { isMinor: true } } } } } });
    const choice = family.holder.studentProfile?.isMinor ? await this.renewal(family.holderId) : null;
    if (!choice) throw AppError.conflict(locale === 'hi' ? 'यह प्लान अभी यहाँ से नहीं बढ़ाया जा सकता।' : 'This plan can’t be renewed here now.');
    return { token: await this.payments.linkForRenewal({ userId: family.holderId, orgId: family.holder.orgId ?? undefined }, choice) };
  }

  // ── Shared ─────────────────────────────────────────────────────────────

  private async who(session: string): Promise<Session> {
    const raw = await this.redis.client.get(key(session));
    if (!raw) throw AppError.otpExpired();
    return JSON.parse(raw) as Session;
  }

  /** This session's email runs that family. */
  private async mine({ session, familyId }: { session: string; familyId: string }): Promise<Session> {
    const who = await this.who(session);
    if (!(await this.prisma.studentFamily.count({ where: { AND: [{ id: familyId }, managedBy(who.email)] } }))) throw AppError.notFound(who.locale === 'hi' ? 'परिवार नहीं मिला।' : 'Family not found.');
    return who;
  }

  /** The same plan again, for the same months, if it can be paid for now. */
  private async renewal(holderId: string): Promise<PlanChoice | null> {
    if (!(await this.features.isOn('one_student_plan')) || !(await this.features.isOn('family_plan'))) return null;
    const sub = await readOwnPlan(this.prisma, holderId);
    if (!sub?.months || !isFamily(sub.plan) || !sub.plan.active || (sub.razorpaySubscriptionId && hasTimeLeft(sub))) return null;
    return { planId: sub.planId, months: sub.months as PlanMonths, ...(sub.examId ? { examId: sub.examId } : {}), ...(sub.subject ? { subject: sub.subject as PlanChoice['subject'] } : {}) };
  }

  private async page(email: string): Promise<FamilyPageView> {
    const [families, requests, fairLimits] = await Promise.all([
      this.prisma.studentFamily.findMany({ where: managedBy(email), orderBy: { createdAt: 'asc' }, include: FAMILY_INCLUDE }),
      this.prisma.studentFamilyRequest.findMany({ where: { parentEmail: email, answeredAt: null, expiresAt: { gt: new Date() }, user: { status: 'ACTIVE', deletedAt: null } }, orderBy: { createdAt: 'asc' }, take: 20, select: { id: true, createdAt: true, user: { select: { displayName: true } } } }),
      this.features.isOn('fair_limits'),
    ]);
    const views: FamilyView[] = [];
    for (const f of families) {
      const standing = await this.families.standing(f.holderId);
      if (!standing.plan) continue; // the first child is on another plan now
      const { plan } = standing;
      const places = familyPlaces(f, plan, f.members);
      const renewal = f.holder.deletedAt || standing.paidAhead ? null : await this.renewal(f.holderId);
      const children: FamilyView['children'] = [];
      for (const m of f.members.filter((x) => !x.removedAt)) {
        const own = m.userId === f.holderId && standing.state !== 'WAITING' ? null : await readOwnPlan(this.prisma, m.userId);
        const profile = m.user.studentProfile;
        const child = profile?.isMinor && (!profile.dateOfBirth || isUnder18(profile.dateOfBirth));
        const consent = profile?.parentConsent;
        children.push({
          memberId: m.id, firstName: m.user.deletedAt ? null : firstNameOf(m.user.displayName), first: m.userId === f.holderId,
          ownPlanUntil: own?.currentPeriodEnd && own.plan.priceMonthlyMinor > 0 && hasTimeLeft(own) ? own.currentPeriodEnd.toISOString() : null,
          needsConsent: Boolean(child) && ['MISSING', 'WITHDRAWN'].includes(consentState(profile)),
          progress: Boolean(child && consent?.parentEmail === email && consent.verifiedBy === 'EMAIL' && consent.otpVerifiedAt && !consent.revokedAt),
        });
      }
      const invite = f.invites[0];
      views.push({
        id: f.id, planNameHi: plan.nameHi, planNameEn: plan.nameEn, state: standing.state, startsAt: standing.startsAt?.toISOString() ?? null, endsAt: standing.endsAt?.toISOString() ?? null,
        autopay: standing.autopay, max: places.max, placesLeft: running(standing) ? places.left : 0, nextPlaceAt: places.nextPlaceAt?.toISOString() ?? null, children,
        codeUntil: invite && invite.expiresAt > new Date() && running(standing) ? invite.expiresAt.toISOString() : null,
        renew: renewal ? (f.holder.studentProfile?.isMinor ? 'LINK' : 'ACCOUNT') : null,
        questionsPerChild: fairLimits ? plan.tutorMessagesPerDay : plan.dailyTutorQuestionCap,
      });
    }
    return { families: views, requests: requests.map((r) => ({ id: r.id, firstName: firstNameOf(r.user.displayName), askedAt: r.createdAt.toISOString() })) };
  }
}

const key = (session: string) => `family:${sha256(session)}`;
