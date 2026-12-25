import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { SubscribeStudentPlan, ConfirmStudentPlanPayment } from '@rajyarank/contracts';
import type { BillingCycle, StudentPlanCheckout, StudentSubscription, StudentSubscriptionPlan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RazorpayService } from '../payments/razorpay.service';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { parentMustPay } from '../student/parent-consent.util';

// AT-03 — flat daily tutor-question cap for any live exam Plus or Pro buyer,
// regardless of a self-learning plan's own cap (the higher of the two wins).
const PLUS_PRO_DAILY_TUTOR_CAP = 50;

const CHECKOUT_REUSE_MS = 60 * 60 * 1000;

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
  ) {}

  listPlans() {
    return this.prisma.studentSubscriptionPlan.findMany({ where: { active: true }, orderBy: { sequence: 'asc' } });
  }

  async getMySubscription(actor: Principal) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId }, include: { plan: true } });
    if (!sub || !hasStarted(sub)) return null;
    return {
      planId: sub.planId,
      planCode: sub.plan.code,
      planNameHi: sub.plan.nameHi,
      planNameEn: sub.plan.nameEn,
      billingCycle: sub.billingCycle,
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd?.toISOString() ?? null,
      trialEndsAt: sub.trialEndsAt?.toISOString() ?? null,
      dailyTutorQuestionCap: sub.plan.dailyTutorQuestionCap,
    };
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
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId }, include: { plan: true } });
    if (!sub || !hasStarted(sub)) return undefined;
    const usable = sub.status === 'ACTIVE' || sub.status === 'TRIALING';
    const notExpired = !sub.currentPeriodEnd || sub.currentPeriodEnd > new Date();
    if (!usable || !notExpired) return undefined;
    return sub.plan;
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

  /** Student self-serve subscribe. FREE starts at once. A paid plan only opens
   *  a checkout: the student keeps the plan they have until Razorpay confirms
   *  the payment (or, for a plan with a trial, the approved auto-pay). */
  async subscribe(actor: Principal, dto: SubscribeStudentPlan) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const { plan, existing } = await this.checkPlan(actor.userId, dto.planId);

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
    return { plan, existing };
  }

  /** Without keys nobody can pay, so there is nothing to start. */
  private assertPaymentsWork() {
    if (!this.razorpay.configured) throw AppError.conflict('Payments are not set up here, so this plan can’t be bought.');
  }

  /** Closing the payment window and trying again reuses the same Razorpay
   *  subscription, so a student can't end up paying for two. */
  private openCheckout(userId: string, dto: SubscribeStudentPlan, parentLinkId: string | null) {
    return this.prisma.studentPlanCheckout.findFirst({
      where: { userId, planId: dto.planId, billingCycle: dto.billingCycle, parentLinkId, startedAt: null, createdAt: { gt: new Date(Date.now() - CHECKOUT_REUSE_MS) } },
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
    const started = await this.start(checkout, { charged: !checkout.trialEndsAt, periodEnd: null });
    return { status: checkout.trialEndsAt ? 'TRIALING' : 'ACTIVE', ...(started ? {} : { alreadyProcessed: true }) };
  }

  async cancelSubscription(actor: Principal) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId } });
    if (!sub) throw AppError.notFound('You have no subscription to cancel.');
    if (sub.status === 'CANCELED') throw AppError.conflict('This subscription is already canceled.');
    await this.stopCharging(actor.userId, sub);
    const updated = await this.prisma.studentSubscription.update({ where: { userId: actor.userId }, data: { status: 'CANCELED' } });
    await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_cancelled', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS' });
    return updated;
  }

  /** Called from the shared Razorpay webhook for subscription.* events. Does
   *  nothing for a subscription that isn't a student's; institutes' own are
   *  handled by BillingService.handleSubscriptionEvent. */
  async handleSubscriptionEvent(eventType: string, payload: { subscription?: { entity?: { id?: string; current_end?: number | null } } }) {
    const entity = payload.subscription?.entity;
    if (!entity?.id) return;
    const periodEnd = entity.current_end ? new Date(entity.current_end * 1000) : null;
    const checkout = await this.prisma.studentPlanCheckout.findUnique({ where: { razorpaySubscriptionId: entity.id } });

    if (checkout && !checkout.startedAt) {
      // "authenticated" means auto-pay is approved. That starts a trial, but a
      // plan without one waits for the money.
      const charged = eventType === 'subscription.charged';
      if (charged || (eventType === 'subscription.authenticated' && checkout.trialEndsAt)) {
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
      await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: { status: 'CANCELED' } });
    } else if (eventType === 'subscription.pending' || eventType === 'subscription.halted') {
      if (sub.status !== 'PAST_DUE') await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: { status: 'PAST_DUE' } });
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
    };
    const result = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.studentPlanCheckout.updateMany({ where: { id: checkout.id, startedAt: null }, data: { startedAt: now } });
      if (!claimed.count) return null;
      const previous = await tx.studentSubscription.findUnique({ where: { userId: checkout.userId } });
      const sub = await tx.studentSubscription.upsert({ where: { userId: checkout.userId }, update: data, create: { userId: checkout.userId, ...data } });
      return { previous, sub };
    });
    if (!result) return false;
    await this.audit.record({ actorUserId: checkout.userId, action: 'self_learning.plan_subscribed', targetType: 'StudentSubscription', targetId: result.sub.id, result: 'SUCCESS', after: { planId: checkout.planId, billingCycle: checkout.billingCycle, status: data.status } });
    await this.stopCharging(checkout.userId, result.previous);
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
      data: { status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: periodEnd ?? addCycle(now, sub.billingCycle) },
    });
  }

  private async stopCharging(userId: string, previous: StudentSubscription | null) {
    if (previous?.razorpaySubscriptionId && previous.status !== 'CANCELED') await this.cancelAtRazorpay(userId, previous.razorpaySubscriptionId);
  }

  /** The student has already moved on, so a failure can't be shown to them. It
   *  is logged as an error and audited, for a person to cancel by hand. */
  private async cancelAtRazorpay(userId: string, razorpaySubscriptionId: string) {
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
