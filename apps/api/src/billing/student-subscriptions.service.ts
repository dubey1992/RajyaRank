import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { SubscribeStudentPlan, ConfirmStudentPlanPayment } from '@rajyarank/contracts';
import type { StudentSubscription, StudentSubscriptionPlan } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RazorpayService } from '../payments/razorpay.service';
import { AppError } from '../common/errors/app-error';

// AT-03 — flat daily tutor-question cap for any live exam Plus or Pro buyer,
// regardless of a self-learning plan's own cap (the higher of the two wins).
const PLUS_PRO_DAILY_TUTOR_CAP = 50;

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
  ) {}

  listPlans() {
    return this.prisma.studentSubscriptionPlan.findMany({ where: { active: true }, orderBy: { sequence: 'asc' } });
  }

  async getMySubscription(actor: Principal) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId }, include: { plan: true } });
    if (!sub) return null;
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
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId }, include: { plan: true } });
    if (!sub) return undefined;
    const usable = sub.status === 'ACTIVE' || sub.status === 'TRIALING';
    const notExpired = !sub.currentPeriodEnd || sub.currentPeriodEnd > new Date();
    if (!usable || !notExpired) return undefined;
    return sub.plan.dailyTutorQuestionCap;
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

  /** Student self-serve subscribe/renew. FREE needs no Razorpay object at
   *  all — it's a real row (so getActiveDailyTutorCap has something to read)
   *  but settles immediately with no checkout step, same shape as
   *  BillingService.provisionSubscription's settledImmediately branch.
   *  Every paid plan creates a real Razorpay Subscription and returns a
   *  checkoutUrl the frontend sends the student to — the row stays TRIALING
   *  (no cap raised yet) until the subscription.charged webhook or the
   *  synchronous confirm below activates it. The Class plan's trialDays
   *  delays that first real charge via Razorpay's own start_at, but the
   *  student still authorizes the mandate now. */
  async subscribe(actor: Principal, dto: SubscribeStudentPlan) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const plan = await this.prisma.studentSubscriptionPlan.findUnique({ where: { id: dto.planId } });
    if (!plan || !plan.active) throw AppError.notFound('Plan not found or inactive.');

    const existing = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId } });
    if (existing && (existing.status === 'ACTIVE' || existing.status === 'TRIALING') && existing.planId === plan.id) {
      throw AppError.conflict('You are already on this plan.');
    }

    if (plan.priceMonthlyMinor === 0) {
      const data = { planId: plan.id, billingCycle: 'MONTHLY' as const, status: 'ACTIVE' as const, razorpaySubscriptionId: null, currentPeriodStart: new Date(), currentPeriodEnd: null, trialEndsAt: null };
      const sub = existing
        ? await this.prisma.studentSubscription.update({ where: { userId: actor.userId }, data })
        : await this.prisma.studentSubscription.create({ data: { userId: actor.userId, ...data } });
      await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_subscribed', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS', after: { planCode: plan.code } });
      return { subscriptionId: null, checkoutUrl: null, razorpayKeyId: null };
    }

    const amountMinor = dto.billingCycle === 'MONTHLY' ? plan.priceMonthlyMinor : (plan.priceAnnualMinor ?? plan.priceMonthlyMinor * 12);
    const razorpayPlanId = await this.razorpay.createSubscriptionPlan({ nameEn: `${plan.nameEn} (${dto.billingCycle})`, amountMinor, cycle: dto.billingCycle });
    const created = await this.razorpay.createSubscription(razorpayPlanId, dto.billingCycle === 'MONTHLY' ? 12 : 5, plan.trialDays ?? undefined);

    const now = new Date();
    const trialEndsAt = plan.trialDays ? new Date(now.getTime() + plan.trialDays * 86400 * 1000) : null;
    const data = { planId: plan.id, billingCycle: dto.billingCycle, status: 'TRIALING' as const, razorpaySubscriptionId: created.id, currentPeriodStart: null, currentPeriodEnd: null, trialEndsAt };
    const sub = existing
      ? await this.prisma.studentSubscription.update({ where: { userId: actor.userId }, data })
      : await this.prisma.studentSubscription.create({ data: { userId: actor.userId, ...data } });

    await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_subscribed', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS', after: { planCode: plan.code, billingCycle: dto.billingCycle } });

    const user = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { razorpayCustomerId: true } });
    return {
      subscriptionId: created.id,
      checkoutUrl: created.shortUrl,
      razorpayKeyId: this.razorpay.configured ? this.razorpay.keyId : null,
      razorpayCustomerId: user?.razorpayCustomerId ?? null,
    };
  }

  /** Synchronous counterpart to handleSubscriptionEvent's subscription.charged
   *  branch, same reason as BillingService.confirmSelfServePayment — the
   *  student sees their raised cap immediately instead of waiting on a
   *  webhook (which still arrives and safely no-ops via the same payment-id
   *  idempotency guard). */
  async confirmPayment(actor: Principal, dto: ConfirmStudentPlanPayment) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId } });
    if (!sub || sub.razorpaySubscriptionId !== dto.subscriptionId) throw AppError.notFound('Subscription not found.');
    if (sub.status === 'ACTIVE') return { status: 'ACTIVE', alreadyProcessed: true };

    const ok = this.razorpay.verifySubscriptionPaymentSignature(dto.subscriptionId, dto.razorpayPaymentId, dto.razorpaySignature);
    if (!ok) {
      await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_payment_verify', targetType: 'StudentSubscription', targetId: sub.id, result: 'FAILED', reasonCode: 'PAYMENT_SIGNATURE_INVALID' });
      throw AppError.paymentSignatureInvalid();
    }
    await this.activateCharged(sub);
    return { status: 'ACTIVE' };
  }

  async cancelSubscription(actor: Principal) {
    if (actor.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const sub = await this.prisma.studentSubscription.findUnique({ where: { userId: actor.userId } });
    if (!sub) throw AppError.notFound('You have no subscription to cancel.');
    if (sub.status === 'CANCELED') throw AppError.conflict('This subscription is already canceled.');
    if (sub.razorpaySubscriptionId) {
      try {
        await this.razorpay.cancelSubscription(sub.razorpaySubscriptionId);
      } catch (e) {
        this.logger.warn(`Razorpay cancel failed for student ${actor.userId}, subscription ${sub.razorpaySubscriptionId} — canceling locally anyway: ${(e as Error).message}`);
      }
    }
    const updated = await this.prisma.studentSubscription.update({ where: { userId: actor.userId }, data: { status: 'CANCELED' } });
    await this.audit.record({ actorUserId: actor.userId, action: 'self_learning.plan_cancelled', targetType: 'StudentSubscription', targetId: sub.id, result: 'SUCCESS' });
    return updated;
  }

  /** Called from the shared Razorpay webhook handler for subscription.*
   *  events — mirrors BillingService.handleSubscriptionEvent exactly,
   *  including why it's safe to call unconditionally alongside that other
   *  handler: this no-ops the instant razorpaySubscriptionId isn't one of
   *  ours, and Razorpay subscription ids are globally unique so the two
   *  handlers never collide. */
  async handleSubscriptionEvent(eventType: string, payload: { subscription?: { entity?: { id?: string } }; payment?: { entity?: { id?: string } } }) {
    const razorpaySubscriptionId = payload.subscription?.entity?.id;
    if (!razorpaySubscriptionId) return;
    const sub = await this.prisma.studentSubscription.findUnique({ where: { razorpaySubscriptionId } });
    if (!sub) return;

    if (eventType === 'subscription.charged') {
      await this.activateCharged(sub);
    } else if (eventType === 'subscription.cancelled') {
      await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: { status: 'CANCELED' } });
    } else if (eventType === 'subscription.pending' || eventType === 'subscription.halted') {
      if (sub.status !== 'PAST_DUE') await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: { status: 'PAST_DUE' } });
    }
  }

  private async activateCharged(sub: StudentSubscription) {
    const plan = await this.prisma.studentSubscriptionPlan.findUnique({ where: { id: sub.planId } });
    if (!plan) return;
    const now = new Date();
    const periodAlreadyCurrent = sub.status === 'ACTIVE' && !!sub.currentPeriodEnd && sub.currentPeriodEnd > now;
    if (periodAlreadyCurrent) return; // already activated by the other trigger (webhook vs. sync confirm)

    const periodEnd = new Date(sub.currentPeriodEnd ?? now);
    if (sub.billingCycle === 'MONTHLY') periodEnd.setMonth(periodEnd.getMonth() + 1);
    else periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    await this.prisma.studentSubscription.update({ where: { id: sub.id }, data: { status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: periodEnd } });
  }
}
