import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { planPriceMinor, type AutopayCheckout, type ConfirmStudentPlanPayment, type MyStudentSubscriptionView, type PlanLimits, type SubscribeStudentPlan } from '@rajyarank/contracts';
import type { BillingCycle, StudentPlanCheckout, StudentSubscription, StudentSubscriptionPlan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RazorpayService } from '../payments/razorpay.service';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { parentMustPay } from '../student/parent-consent.util';
import { FamilyMailService } from './family-mail.service';
import { ensureFamily, familyPlaces, isFamily } from './family-plan.util';
import type { PlanQuote } from './student-plan-purchases.service';
import { PLAN_GRACE_MS, cycleOf, familyPlan, hasTimeLeft, isOpen, lockStudent, nextPlanOf, readOwnPlan, readPlan, refreshStudyPlan, type PlanRow } from './student-plan.util';

// AT-03 — flat daily tutor-question cap for any live exam Plus or Pro buyer,
// regardless of a self-learning plan's own cap (the higher of the two wins).
const PLUS_PRO_DAILY_TUTOR_CAP = 50;

/** What a student may use, null being no limit. A month for syllabuses, a day
 *  for the rest. */
export interface TutorLimits { messages: number | null; photos: number | null; lookups: number | null; syllabuses: number | null }
const limitsOf = (p: StudentSubscriptionPlan): TutorLimits => ({ messages: p.tutorMessagesPerDay, photos: p.photosPerDay, lookups: p.lookupsPerDay, syllabuses: p.syllabusesPerMonth });
const higher = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.max(a, b));
const best = (a: TutorLimits, b: TutorLimits): TutorLimits => ({ messages: higher(a.messages, b.messages), photos: higher(a.photos, b.photos), lookups: higher(a.lookups, b.lookups), syllabuses: higher(a.syllabuses, b.syllabuses) });

const CHECKOUT_REUSE_MS = 60 * 60 * 1000;
/** Razorpay needs the first charge to be in the future when it is approved. */
const AUTOPAY_NOTICE_MS = 60 * 60 * 1000;

/**
 * Direct-to-consumer self-learning subscriptions (Phase 11) — mirrors
 * BillingService's institution-subscription pattern (provisionSubscription/
 * handleSubscriptionEvent/activateChargedSubscription), deliberately as a
 * parallel, simpler set of tables rather than forcing these through
 * Product/Order/Entitlement — see the Phase 11 plan's own note on why.
 * Kept deliberately lean against that same plan's scope: no per-period
 * invoice records (nothing here needs one yet), no admin-grant path (every
 * subscribe here is the student's own self-serve action).
 */
@Injectable()
export class StudentSubscriptionsService {
  private readonly logger = new Logger('StudentSubscriptions');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly razorpay: RazorpayService,
    private readonly features: FeatureFlagsService,
    private readonly familyMail: FamilyMailService,
  ) {}

  /** Family is in the new plan list only while it is sold (SS-03). */
  async listPlans() {
    const oneList = await this.features.isOn('one_student_plan');
    const noFamily = oneList && !(await this.features.isOn('family_plan'));
    const plans = await this.prisma.studentSubscriptionPlan.findMany({ where: { active: true, ...(noFamily ? { maxChildren: null } : {}) }, orderBy: { sequence: 'asc' } });
    const schoolLessons = await this.hasSchoolLessons();
    const hidden = { tutorMessagesPerDay: undefined, photosPerDay: undefined, lookupsPerDay: undefined, syllabusesPerMonth: undefined };
    return Promise.all(plans.map(async (plan) => ({ ...plan, ...hidden, ...(await this.shownLimits(plan, schoolLessons)) })));
  }

  /** What a plan card says about limits. With `fair_limits` off, only the old
   *  question limit. A limit on something nobody can use yet isn't shown. */
  async shownLimits(plan: StudentSubscriptionPlan, schoolLessons?: boolean): Promise<PlanLimits & { dailyTutorQuestionCap: number | null }> {
    if (!(await this.features.isOn('fair_limits'))) return { dailyTutorQuestionCap: plan.dailyTutorQuestionCap };
    const [photos, lookups, syllabuses] = await Promise.all((['tutor_photos', 'official_lookups', 'tutor_syllabus'] as const).map((k) => this.features.isOn(k)));
    return {
      dailyTutorQuestionCap: plan.tutorMessagesPerDay,
      ...(photos ? { photosPerDay: plan.photosPerDay } : {}),
      ...(lookups ? { lookupsPerDay: plan.lookupsPerDay } : {}),
      ...(syllabuses ? { syllabusesPerMonth: plan.syllabusesPerMonth } : {}),
      ...(plan.examAccess === 'NONE' ? {} : { schoolLessons: schoolLessons ?? (await this.hasSchoolLessons()) }),
    };
  }

  private async hasSchoolLessons(): Promise<boolean> {
    if (!(await this.features.isOn('fair_limits'))) return false;
    const course = { orgId: null, classLevel: { not: null }, deletedAt: null, status: 'ACTIVE' as const };
    return (await this.prisma.lesson.count({ where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' }, topic: { deletedAt: null, chapter: { deletedAt: null, subject: { deletedAt: null, course } } } }, take: 1 })) > 0;
  }

  async getMySubscription(actor: Principal): Promise<MyStudentSubscriptionView | null> {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const sub = await readPlan(this.prisma, actor.userId);
    if (!sub || !hasStarted(sub)) return null;
    const mine = sub.userId === actor.userId;
    const next = sub.currentPeriodEnd
      ? await this.prisma.studentPlanPurchase.findFirst({ where: nextPlanOf(actor.userId, sub), orderBy: { queuedAt: 'asc' }, include: { plan: true } })
      : null;
    const inGrace = !hasTimeLeft(sub) && isOpen(sub);
    return {
      planId: sub.planId,
      planCode: sub.plan.code,
      planNameHi: sub.plan.nameHi,
      planNameEn: sub.plan.nameEn,
      billingCycle: sub.billingCycle,
      // Nothing marks the row when a bought plan runs out.
      status: sub.months && !isOpen(sub) && sub.status !== 'CANCELED' ? 'EXPIRED' : sub.status,
      currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
      trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
      dailyTutorQuestionCap: (await this.features.isOn('fair_limits')) ? sub.plan.tutorMessagesPerDay : sub.plan.dailyTutorQuestionCap,
      months: sub.months,
      autopay: Boolean(sub.razorpaySubscriptionId) && sub.status !== 'CANCELED',
      family: await this.familyOf(actor.userId, sub),
      examAccess: sub.examAccess,
      examNameHi: sub.exam?.nameHi ?? null,
      examNameEn: sub.exam?.nameEn ?? null,
      subject: sub.subject,
      graceEndsAt: inGrace ? new Date(sub.currentPeriodEnd!.getTime() + PLAN_GRACE_MS).toISOString() : null,
      autopayOffer: next || !mine ? null : await this.autopayOffer(sub),
      next: next ? { planNameHi: next.plan.nameHi, planNameEn: next.plan.nameEn, months: next.months, startsAt: sub.currentPeriodEnd!.toISOString() } : null,
    };
  }

  private async familyOf(userId: string, sub: PlanRow): Promise<MyStudentSubscriptionView['family']> {
    const place = await this.prisma.studentFamilyMember.findFirst({ where: { userId, removedAt: null }, select: { family: { include: { members: { select: { removedAt: true } } } } } });
    if (!place) return null;
    const { family } = place;
    const holder = family.holderId === userId;
    const plan = isFamily(sub.plan) ? sub : holder ? null : await familyPlan(this.prisma, userId);
    if (!plan || (plan !== sub && !hasTimeLeft(plan))) return null;
    return { holder, children: family.members.filter((m) => !m.removedAt).length, max: familyPlaces(family, plan.plan, family.members).max, afterOwn: plan !== sub, endsAt: plan.currentPeriodEnd?.toISOString() ?? null };
  }

  /** AT-03 — flat daily cap a live exam Plus (exam-scoped) or Pro (all-exam)
   *  entitlement grants, regardless of which exam it's scoped to (the tutor
   *  cap itself isn't exam-scoped). Same "live" definition as
   *  EntitlementService.hasAnyActiveSubscription, duplicated as a direct
   *  query here rather than injecting EntitlementService: PaymentsService
   *  already depends on this service (billing/student-subscriptions), so the
   *  reverse import would make PaymentsModule and BillingModule circular. */
  private async hasActivePlusOrPro(userId: string): Promise<boolean> {
    const now = new Date();
    const entitlement = await this.prisma.entitlement.findFirst({
      where: { userId, status: 'ACTIVE', OR: [{ endsAt: null }, { endsAt: { gt: now } }], product: { kind: 'SUBSCRIPTION' } },
      select: { id: true },
    });
    return Boolean(entitlement);
  }

  /** The self-learning plan's own cap alone — undefined (no row, or an
   *  inactive/expired one) means "no plan", kept distinct from `null`, the
   *  plan's own "unlimited" value (dailyTutorQuestionCap's doc comment). An
   *  active trial counts as usable (the student is already using the plan
   *  during the Class plan's 7-day trial, same as TRIALING counts as "not
   *  yet real" for institutions but the cap here isn't gating money, just a
   *  quota, so there's no reason to withhold it during a trial). */
  private async selfLearningPlanCap(userId: string): Promise<number | null | undefined> {
    return (await this.usableSelfLearningPlan(userId))?.dailyTutorQuestionCap;
  }

  /** Whether a paid plan (or its trial) covers the tutor. The Free
   *  self-learning plan has a cap of its own but costs nothing (OL-06). */
  async hasPaidTutorPlan(userId: string): Promise<boolean> {
    const plan = await this.usableSelfLearningPlan(userId);
    return (plan?.priceMonthlyMinor ?? 0) > 0 || this.hasActivePlusOrPro(userId);
  }

  private async usableSelfLearningPlan(userId: string) {
    const sub = await readPlan(this.prisma, userId);
    return sub && isOpen(sub) ? sub.plan : undefined;
  }

  /** The caller's own currently-usable daily tutor cap for AgentQuotaService's
   *  call site in AgentService.chat — the higher of the self-learning plan's
   *  own cap and the flat Plus/Pro cap (AT-03), so a Plus/Pro buyer who also
   *  holds a lower-cap self-learning plan still gets the better of the two,
   *  not whichever happened to be checked first. `undefined` means NEITHER
   *  source is active, so the call site should fall back to the Free-tier
   *  default; `null` (from either source) is "unlimited" and always wins
   *  outright over any finite number. */
  async getActiveDailyTutorCap(userId: string): Promise<number | null | undefined> {
    const planCap = await this.selfLearningPlanCap(userId);
    if (planCap === null) return null;
    const hasPlusOrPro = await this.hasActivePlusOrPro(userId);
    if (!hasPlusOrPro) return planCap;
    return planCap === undefined ? PLUS_PRO_DAILY_TUTOR_CAP : Math.max(planCap, PLUS_PRO_DAILY_TUTOR_CAP);
  }

  /** What this student's own plan allows, or null while `fair_limits` is off.
   *  Without a plan it is the Free plan's. Exam Pro counts as the Class plan and
   *  Plus as the Subject plan, and neither gets fewer questions than before. */
  async getTutorLimits(userId: string): Promise<TutorLimits | null> {
    if (!(await this.features.isOn('fair_limits'))) return null;
    const now = new Date();
    const [own, exams] = await Promise.all([
      this.usableSelfLearningPlan(userId),
      this.prisma.entitlement.findMany({ where: { userId, status: 'ACTIVE', OR: [{ endsAt: null }, { endsAt: { gt: now } }], product: { kind: 'SUBSCRIPTION' } }, select: { product: { select: { examId: true } } } }),
    ]);
    const like = exams.length ? (exams.some((e) => e.product.examId === null) ? 'CLASS' : 'SUBJECT') : null;
    const rows = await this.prisma.studentSubscriptionPlan.findMany({ where: { code: { in: ['FREE', ...(like ? [like] : [])] } } });
    const planned = (code: string) => rows.filter((r) => r.code === code).map(limitsOf);
    const all = [
      ...(own ? [limitsOf(own)] : []),
      ...(like ? [...planned(like), { messages: PLUS_PRO_DAILY_TUTOR_CAP, photos: 0, lookups: 0, syllabuses: 0 }] : []),
    ];
    // A paid plan stands on its own, even where Free allows more.
    return (all.length ? all : planned('FREE')).reduce(best, { messages: 0, photos: 0, lookups: 0, syllabuses: 0 });
  }

  /** Whether a plan with more questions is on sale. */
  async hasBiggerPlan(messages: number | null): Promise<boolean> {
    if (messages === null) return false;
    return (await this.prisma.studentSubscriptionPlan.count({ where: { active: true, maxChildren: null, OR: [{ tutorMessagesPerDay: null }, { tutorMessagesPerDay: { gt: messages } }] } })) > 0;
  }

  /** Student self-serve subscribe. FREE starts at once. A paid plan only opens
   *  a checkout: the student keeps the plan they have until Razorpay confirms
   *  the payment (or, for a plan with a trial, the approved auto-pay). */
  async subscribe(actor: Principal, dto: SubscribeStudentPlan) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const { plan, existing } = await this.checkPlan(actor.userId, dto.planId);
    if (plan.priceMonthlyMinor > 0) await this.assertOldWayOpen(actor.userId);

    if (plan.priceMonthlyMinor === 0) {
      const data = { planId: plan.id, billingCycle: 'MONTHLY' as const, status: 'ACTIVE' as const, razorpaySubscriptionId: null, currentPeriodStart: new Date(), currentPeriodEnd: null, trialEndsAt: null };
      const sub = await this.prisma.studentSubscription.upsert({ where: { userId: actor.userId }, update: data, create: { userId: actor.userId, ...data } });
      await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_subscribed', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS', after: { planCode: plan.code } });
      await this.stopCharging(actor.userId, existing);
      return { subscriptionId: null, checkoutUrl: null, razorpayKeyId: null };
    }

    const refusal = await parentMustPay(this.prisma, this.features, actor.userId);
    if (refusal) throw refusal;
    this.assertPaymentsWork();

    const checkout = (await this.openCheckout(actor.userId, dto, null)) ?? (await this.createCheckout(actor.userId, plan, dto, null));
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { razorpayCustomerId: true } });
    return {
      subscriptionId: checkout.razorpaySubscriptionId,
      checkoutUrl: checkout.checkoutUrl,
      razorpayKeyId: this.razorpay.keyId,
      razorpayCustomerId: user?.razorpayCustomerId ?? null,
    };
  }

  /** With "one student plan" on, plans are bought once for a set time. A page
   *  opened before the switch would still offer the old autopay. */
  async assertOldWayOpen(userId: string) {
    if (!(await this.features.isOn('one_student_plan'))) return;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true } });
    throw AppError.conflict(user?.locale === 'hi' ? 'प्लान बदल गए हैं। पेज को फिर से लोड करें।' : 'The plans have changed. Reload the page.');
  }

  /** Autopay for a plan the student chose to renew by itself. The checks and
   *  the price are the ones for paying once (StudentPlanPurchasesService). */
  async openAutopay(userId: string, quote: PlanQuote) {
    const { plan, months, amountMinor, exam, subject } = quote;
    const choice = { months, examAccess: plan.examAccess, examId: exam?.id ?? null, subject };
    const open = await this.prisma.studentPlanCheckout.findFirst({
      where: { userId, planId: plan.id, ...choice, parentLinkId: null, startedAt: null, createdAt: { gt: new Date(Date.now() - CHECKOUT_REUSE_MS) } },
      orderBy: { createdAt: 'desc' },
    });
    if (open) return open;
    const billingCycle = cycleOf(months);
    const razorpayPlanId = await this.razorpay.createSubscriptionPlan({ nameEn: `${plan.nameEn} (${billingCycle})`, amountMinor, cycle: billingCycle });
    const created = await this.razorpay.createSubscription(razorpayPlanId, billingCycle === 'MONTHLY' ? 12 : 5);
    const checkout = await this.prisma.studentPlanCheckout.create({ data: { userId, planId: plan.id, billingCycle, ...choice, razorpaySubscriptionId: created.id, checkoutUrl: created.shortUrl } });
    await this.audit.record({ actorUserId: userId, action: 'self_learning.plan_checkout_opened', targetType: 'StudentPlanCheckout', targetId: checkout.id, result: 'SUCCESS', after: { planCode: plan.code, months, autopay: true } });
    return checkout;
  }

  /** Autopay for a plan already paid for: today's price, first taken when the
   *  paid time ends. A 3-month plan carries on month by month. Null when it
   *  can't be turned on now. */
  private async autopayOffer(sub: PlanRow): Promise<{ amountMinor: number; months: 1 | 12; firstChargeAt: string } | null> {
    if (!sub.months || sub.razorpaySubscriptionId || !hasTimeLeft(sub) || !sub.currentPeriodEnd) return null;
    if (sub.currentPeriodEnd.getTime() < Date.now() + AUTOPAY_NOTICE_MS) return null;
    if (!this.razorpay.configured || !sub.plan.active || !(await this.features.isOn('one_student_plan'))) return null;
    if (isFamily(sub.plan) && !(await this.features.isOn('family_plan'))) return null;
    const months = sub.months === 12 ? 12 : 1;
    const amountMinor = planPriceMinor(sub.plan, months);
    if (!amountMinor || (await parentMustPay(this.prisma, this.features, sub.userId))) return null;
    return { amountMinor, months, firstChargeAt: sub.currentPeriodEnd.toISOString() };
  }

  /** Opens Razorpay's approval window. Nothing changes until it is approved. */
  async turnAutopayOn(actor: Principal): Promise<AutopayCheckout> {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const { userId } = actor;
    const refusal = await parentMustPay(this.prisma, this.features, userId);
    if (refusal) throw refusal;
    const sub = await readOwnPlan(this.prisma, userId);
    const waiting = await this.prisma.studentPlanPurchase.count({ where: { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null } });
    const offer = sub && !waiting ? await this.autopayOffer(sub) : null;
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true, razorpayCustomerId: true } });
    if (!sub || !offer) throw AppError.conflict(user?.locale === 'hi' ? 'इस प्लान पर अभी ऑटोपे चालू नहीं हो सकता। पेज को फिर से लोड करें।' : 'Autopay can’t be turned on for this plan right now. Reload the page.');

    const firstChargeAt = sub.currentPeriodEnd!;
    const choice = { userId, planId: sub.planId, billingCycle: cycleOf(offer.months), firstChargeAt, parentLinkId: null, startedAt: null };
    let checkout = await this.prisma.studentPlanCheckout.findFirst({ where: { ...choice, createdAt: { gt: new Date(Date.now() - CHECKOUT_REUSE_MS) } }, orderBy: { createdAt: 'desc' } });
    if (!checkout) {
      const razorpayPlanId = await this.razorpay.createSubscriptionPlan({ nameEn: `${sub.plan.nameEn} (${choice.billingCycle})`, amountMinor: offer.amountMinor, cycle: choice.billingCycle });
      const created = await this.razorpay.createSubscription(razorpayPlanId, offer.months === 1 ? 12 : 5, firstChargeAt);
      checkout = await this.prisma.studentPlanCheckout.create({
        data: { ...choice, months: offer.months, examAccess: sub.examAccess, examId: sub.examId, subject: sub.subject, razorpaySubscriptionId: created.id, checkoutUrl: created.shortUrl },
      });
    }
    return { providerId: checkout.razorpaySubscriptionId, razorpayKeyId: this.razorpay.keyId, razorpayCustomerId: user?.razorpayCustomerId ?? null, amountMinor: offer.amountMinor, firstChargeAt: offer.firstChargeAt };
  }

  /** Joins an approved autopay to the plan it was opened for. If the plan has
   *  changed since, it is cancelled instead, before it can charge. */
  private async attachAutopay(checkout: StudentPlanCheckout): Promise<boolean> {
    const { userId, razorpaySubscriptionId } = checkout;
    const attached = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, userId);
      const claimed = await tx.studentPlanCheckout.updateMany({ where: { id: checkout.id, startedAt: null }, data: { startedAt: new Date() } });
      const sub = await tx.studentSubscription.findUnique({ where: { userId } });
      if (!claimed.count) return sub?.razorpaySubscriptionId === razorpaySubscriptionId ? 'before' : null;
      const waiting = await tx.studentPlanPurchase.count({ where: { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null } });
      const same = sub?.months && !sub.razorpaySubscriptionId && !waiting && sub.status !== 'CANCELED' && sub.planId === checkout.planId && sub.currentPeriodEnd?.getTime() === checkout.firstChargeAt!.getTime();
      if (!same) return 'no';
      await tx.studentSubscription.update({ where: { userId }, data: { razorpaySubscriptionId, billingCycle: checkout.billingCycle } });
      return 'now';
    });
    if (attached === 'no') await this.cancelAtRazorpay(userId, razorpaySubscriptionId);
    if (attached === 'now') await this.audit.record({ actorUserId: userId, action: 'self_learning.autopay_on', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { billingCycle: checkout.billingCycle, firstChargeAt: checkout.firstChargeAt } });
    return attached === 'now' || attached === 'before';
  }

  /** What a plan would cost a student, or why they can't have it. */
  async quote(userId: string, dto: SubscribeStudentPlan) {
    const { plan } = await this.checkPlan(userId, dto.planId);
    this.assertPaymentsWork();
    return { plan, amountMinor: planPrice(plan, dto.billingCycle) };
  }

  /** The checkout for a parent's payment link (SS-02). It is the child's plan,
   *  but only the parent's page ever gets this checkout. */
  async openForParentLink(userId: string, linkId: string, dto: SubscribeStudentPlan) {
    const { plan } = await this.quote(userId, dto);
    const checkout = (await this.openCheckout(userId, dto, linkId)) ?? (await this.createCheckout(userId, plan, dto, linkId));
    return { subscriptionId: checkout.razorpaySubscriptionId, razorpayKeyId: this.razorpay.keyId };
  }

  private async checkPlan(userId: string, planId: string) {
    const plan = await this.prisma.studentSubscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan || !plan.active) throw AppError.notFound('Plan not found or inactive.');

    const existing = await this.prisma.studentSubscription.findUnique({ where: { userId } });
    if (existing && hasStarted(existing) && (existing.status === 'ACTIVE' || existing.status === 'TRIALING') && existing.planId === plan.id) {
      throw AppError.conflict('You are already on this plan.');
    }
    // Changing here would throw away months that are already paid for.
    if (existing?.months && hasTimeLeft(existing)) throw AppError.conflict('You have a paid plan. You can change it when it ends.');
    return { plan, existing };
  }

  /** Without keys nobody can pay, so there is nothing to start. */
  assertPaymentsWork() {
    if (!this.razorpay.configured) throw AppError.conflict('Payments are not set up here, so this plan can’t be bought.');
  }

  /** Closing the payment window and trying again reuses the same Razorpay
   *  subscription, so a student can't end up paying for two. */
  private openCheckout(userId: string, dto: SubscribeStudentPlan, parentLinkId: string | null) {
    return this.prisma.studentPlanCheckout.findFirst({
      where: { userId, planId: dto.planId, billingCycle: dto.billingCycle, months: null, parentLinkId, startedAt: null, createdAt: { gt: new Date(Date.now() - CHECKOUT_REUSE_MS) } },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async createCheckout(userId: string, plan: StudentSubscriptionPlan, dto: SubscribeStudentPlan, parentLinkId: string | null) {
    const amountMinor = planPrice(plan, dto.billingCycle);
    const razorpayPlanId = await this.razorpay.createSubscriptionPlan({ nameEn: `${plan.nameEn} (${dto.billingCycle})`, amountMinor, cycle: dto.billingCycle });
    const created = await this.razorpay.createSubscription(razorpayPlanId, dto.billingCycle === 'MONTHLY' ? 12 : 5, plan.trialDays ?? undefined);
    const checkout = await this.prisma.studentPlanCheckout.create({
      data: {
        userId,
        planId: plan.id,
        billingCycle: dto.billingCycle,
        razorpaySubscriptionId: created.id,
        checkoutUrl: created.shortUrl,
        parentLinkId,
        trialEndsAt: plan.trialDays ? new Date(Date.now() + plan.trialDays * 86_400_000) : null,
      },
    });
    await this.audit.record({ actorUserId: userId, action: 'self_learning.plan_checkout_opened', targetType: 'StudentPlanCheckout', targetId: checkout.id, result: 'SUCCESS', after: { planCode: plan.code, billingCycle: dto.billingCycle } });
    return checkout;
  }

  /** The browser's confirmation, so the student sees the plan at once instead
   *  of waiting for the webhook. Whichever comes second changes nothing. */
  async confirmPayment(actor: Pick<Principal, 'kind' | 'userId'>, dto: ConfirmStudentPlanPayment) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const checkout = await this.prisma.studentPlanCheckout.findUnique({ where: { razorpaySubscriptionId: dto.subscriptionId } });
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId } });
    // A checkout opened before student_plan_checkouts existed is on the plan row.
    const older = !checkout && sub?.razorpaySubscriptionId === dto.subscriptionId ? sub : null;
    if (checkout ? checkout.userId !== actor.userId : !older) throw AppError.notFound('Subscription not found.');

    const ok = this.razorpay.verifySubscriptionPaymentSignature(dto.subscriptionId, dto.razorpayPaymentId, dto.razorpaySignature);
    if (!ok) {
      await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_payment_verify', targetType: 'StudentSubscription', targetId: (checkout ?? older)!.id, result: 'FAILED', reasonCode: 'PAYMENT_SIGNATURE_INVALID' });
      throw AppError.paymentSignatureInvalid();
    }
    if (!checkout) {
      if (older!.status === 'ACTIVE') return { status: 'ACTIVE', alreadyProcessed: true };
      await this.recordCharge(older!, null);
      return { status: 'ACTIVE' };
    }
    if (checkout.firstChargeAt) {
      if (!(await this.attachAutopay(checkout))) throw AppError.conflict('Your plan has changed since, so autopay was not turned on. Nothing will be charged. Reload the page.');
      return { status: 'ACTIVE' };
    }
    const started = await this.start(checkout, { charged: !checkout.trialEndsAt, periodEnd: null });
    return { status: checkout.trialEndsAt ? 'TRIALING' : 'ACTIVE', ...(started ? {} : { alreadyProcessed: true }) };
  }

  async cancelSubscription(actor: Principal) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId } });
    if (!sub) throw AppError.notFound('You have no subscription to cancel.');
    if (sub.status === 'CANCELED') throw AppError.conflict('This subscription is already canceled.');
    if (sub.months || (await this.features.isOn('one_student_plan'))) return this.turnAutopayOff(sub);
    await this.stopCharging(actor.userId, sub);
    const updated = await this.prisma.studentSubscription.update({ where: { userId: actor.userId }, data: { status: 'CANCELED' } });
    await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_cancelled', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS' });
    return updated;
  }

  /** The plan stays until the date already paid for. The id is cleared first:
   *  Razorpay's "cancelled" message must not find the plan and end it. */
  async turnAutopayOff(sub: StudentSubscription) {
    if (!sub.razorpaySubscriptionId) {
      const user = await this.prisma.user.findUnique({ where: { id: sub.userId }, select: { locale: true } });
      throw AppError.conflict(user?.locale === 'hi' ? 'ऑटोपे पहले से बंद है। आपसे अपने आप कोई पैसा नहीं कटेगा।' : 'Autopay is already off. Nothing will be charged by itself.');
    }
    const updated = await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: { razorpaySubscriptionId: null } });
    await this.cancelAtRazorpay(sub.userId, sub.razorpaySubscriptionId);
    await this.audit.record({ actorUserId: sub.userId, action: 'self_learning.autopay_off', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS', after: { endsAt: sub.currentPeriodEnd } });
    return updated;
  }

  /** Called from the shared Razorpay webhook for subscription.* events. Does
   *  nothing for a subscription that isn't a student's; institutes' own are
   *  handled by BillingService.handleSubscriptionEvent. */
  async handleSubscriptionEvent(eventType: string, payload: { subscription?: { entity?: { id?: string; current_end?: number | null } }; payment?: { entity?: { id?: string; amount?: number; method?: string } } }) {
    const entity = payload.subscription?.entity;
    if (!entity?.id) return;
    const periodEnd = entity.current_end ? new Date(entity.current_end * 1000) : null;
    const checkout = await this.prisma.studentPlanCheckout.findUnique({ where: { razorpaySubscriptionId: entity.id } });
    const taken = eventType === 'subscription.charged' ? payload.payment?.entity : undefined;
    if (taken?.id && taken.amount) {
      // An autopay charge has no order, so this row is our only record of it.
      const owner = checkout ?? (await this.prisma.studentSubscription.findUnique({ where: { razorpaySubscriptionId: entity.id }, select: { userId: true } }));
      if (owner) await this.audit.record({ actorUserId: null, action: 'self_learning.autopay_charged', targetType: 'User', targetId: owner.userId, result: 'SUCCESS', after: { amountMinor: taken.amount, method: taken.method, razorpayPaymentId: taken.id, razorpaySubscriptionId: entity.id } });
    }

    if (checkout && !checkout.startedAt) {
      // "authenticated" means auto-pay is approved. That starts a trial, but a
      // plan without one waits for the money.
      const charged = eventType === 'subscription.charged';
      if (checkout.firstChargeAt) {
        if (!charged && eventType !== 'subscription.authenticated') return;
        // A first charge is counted below, like any later one.
        if (!(await this.attachAutopay(checkout)) && !charged) return;
      } else if (charged || (eventType === 'subscription.authenticated' && checkout.trialEndsAt)) {
        if (await this.start(checkout, { charged, periodEnd })) return;
      } else return;
    }

    const sub = await this.prisma.studentSubscription.findUnique({ where: { razorpaySubscriptionId: entity.id } });
    if (!sub || sub.status === 'CANCELED') {
      // We replaced or cancelled this one, yet Razorpay took money for it.
      if (eventType === 'subscription.charged' && (sub || checkout)) {
        const userId = (sub ?? checkout)!.userId;
        this.logger.error(`Student plan ${entity.id} was charged after it was replaced or cancelled (user ${userId}). Check in Razorpay whether to refund it.`);
        await this.audit.record({ actorUserId: null, action: 'self_learning.charged_after_end', targetType: 'User', targetId: userId, result: 'FAILED', after: { razorpaySubscriptionId: entity.id } });
        await this.cancelAtRazorpay(userId, entity.id);
      }
      return;
    }

    if (eventType === 'subscription.charged') {
      await this.recordCharge(sub, periodEnd);
    } else if (eventType === 'subscription.cancelled') {
      // Stopped at the bank or in Razorpay. Time already paid for stays.
      await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: sub.months ? { razorpaySubscriptionId: null } : { status: 'CANCELED' } });
      if (sub.months) await this.audit.record({ actorUserId: null, action: 'self_learning.autopay_off', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS', after: { endsAt: sub.currentPeriodEnd } });
    } else if (eventType === 'subscription.pending' || eventType === 'subscription.halted') {
      if (sub.status !== 'PAST_DUE') {
        await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: { status: 'PAST_DUE' } });
        await this.audit.record({ actorUserId: null, action: 'self_learning.autopay_failed', targetType: 'User', targetId: sub.userId, result: 'FAILED', after: { endsAt: sub.currentPeriodEnd } });
      }
    }
  }

  /** Makes a confirmed checkout the student's plan, once, then stops the plan
   *  it replaces. False when it had already started. */
  private async start(checkout: StudentPlanCheckout, paid: { charged: boolean; periodEnd: Date | null }): Promise<boolean> {
    const now = new Date();
    const data = {
      planId: checkout.planId,
      billingCycle: checkout.billingCycle,
      status: paid.charged ? ('ACTIVE' as const) : ('TRIALING' as const),
      razorpaySubscriptionId: checkout.razorpaySubscriptionId,
      currentPeriodStart: now,
      currentPeriodEnd: paid.charged ? (paid.periodEnd ?? addCycle(now, checkout.billingCycle)) : checkout.trialEndsAt,
      trialEndsAt: checkout.trialEndsAt,
      months: checkout.months,
      examAccess: checkout.examAccess,
      examId: checkout.examId,
      subject: checkout.subject,
    };
    const result = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, checkout.userId);
      const claimed = await tx.studentPlanCheckout.updateMany({ where: { id: checkout.id, startedAt: null }, data: { startedAt: now } });
      if (!claimed.count) return null;
      const previous = await tx.studentSubscription.findUnique({ where: { userId: checkout.userId } });
      const sub = await tx.studentSubscription.upsert({ where: { userId: checkout.userId }, update: data, create: { userId: checkout.userId, ...data }, include: { plan: true } });
      const family = Boolean(checkout.months) && isFamily(sub.plan);
      if (family) await ensureFamily(tx, checkout.userId, sub.plan.maxChildren!);
      return { previous, sub, family };
    });
    if (!result) return false;
    await this.audit.record({ actorUserId: checkout.userId, action: 'self_learning.plan_subscribed', targetType: 'StudentSubscription', targetId: result.sub.id, result: 'SUCCESS', after: { planId: checkout.planId, billingCycle: checkout.billingCycle, status: data.status } });
    await this.stopCharging(checkout.userId, result.previous);
    if (checkout.months) await refreshStudyPlan(this.prisma, checkout);
    if (result.family) await this.familyMail.paid(checkout.userId);
    return true;
  }

  /** A first or repeat charge on the student's current plan. Razorpay's own
   *  period end is used, so a renewal that arrives early still counts and the
   *  same event twice changes nothing. */
  private async recordCharge(sub: StudentSubscription, periodEnd: Date | null) {
    const now = new Date();
    const current = sub.status === 'ACTIVE' && sub.currentPeriodEnd && sub.currentPeriodEnd > now ? sub.currentPeriodEnd : null;
    if (current && (!periodEnd || periodEnd <= current)) return;
    await this.prisma.studentSubscription.update({
      where: { id: sub.id },
      data: { status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: periodEnd ?? addCycle(now, sub.billingCycle), ...(sub.months ? { months: sub.billingCycle === 'ANNUAL' ? 12 : 1 } : {}) },
    });
    if (sub.currentPeriodEnd) await this.audit.record({ actorUserId: null, action: 'self_learning.plan_renewed', targetType: 'User', targetId: sub.userId, result: 'SUCCESS', after: { was: sub.currentPeriodEnd, endsAt: periodEnd ?? addCycle(now, sub.billingCycle) } });
  }

  private async stopCharging(userId: string, previous: StudentSubscription | null) {
    if (previous?.razorpaySubscriptionId && previous.status !== 'CANCELED') await this.cancelAtRazorpay(userId, previous.razorpaySubscriptionId);
  }

  /** The student has already moved on, so a failure can't be shown to them. It
   *  is logged as an error and audited, for a person to cancel by hand. */
  async cancelAtRazorpay(userId: string, razorpaySubscriptionId: string) {
    let reason = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this.razorpay.cancelSubscription(razorpaySubscriptionId);
        return;
      } catch (e) {
        reason = (e as Error).message;
      }
    }
    this.logger.error(`Could not cancel Razorpay subscription ${razorpaySubscriptionId} (user ${userId}). Cancel it in Razorpay or it will keep charging: ${reason}`);
    await this.audit.record({ actorUserId: null, action: 'self_learning.razorpay_cancel_failed', targetType: 'User', targetId: userId, result: 'FAILED', after: { razorpaySubscriptionId } });
  }
}

/** A paid plan has an end date only once Razorpay has confirmed it. Rows saved
 *  before that rule can be TRIALING with none: those were never paid. */
function hasStarted(sub: { status: string; currentPeriodEnd: Date | null }): boolean {
  return sub.status !== 'TRIALING' || sub.currentPeriodEnd !== null;
}

function planPrice(plan: StudentSubscriptionPlan, cycle: BillingCycle): number {
  return cycle === 'MONTHLY' ? plan.priceMonthlyMinor : (plan.priceAnnualMinor ?? plan.priceMonthlyMinor * 12);
}

function addCycle(from: Date, cycle: BillingCycle): Date {
  const end = new Date(from);
  if (cycle === 'MONTHLY') end.setMonth(end.getMonth() + 1);
  else end.setFullYear(end.getFullYear() + 1);
  return end;
}
