import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Principal } from '@rajyarank/auth';
import type { UpsertSubscriptionPlan, SubscribeOrganization, ConfirmSelfServePayment } from '@rajyarank/contracts';
import type { OrganizationSubscription, SubscriptionPlan } from '@prisma/client';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../authz/authorization.service';
import { RazorpayService } from '../payments/razorpay.service';
import { NotifierService } from '../notifications/notifier.service';
import { institutionInvoiceEmail } from '../notifications/email-templates/payments';
import { subscriptionActivatedEmail, subscriptionExpiredEmail } from '../notifications/email-templates/subscriptions';
import { renderInstitutionInvoicePdf } from '../common/pdf/pdf.util';
import { isSubscriptionUsable } from '../common/subscription-status.util';
import { AppError } from '../common/errors/app-error';

function generateInvoiceNumber(date = new Date()): string {
  const ymd = date.toISOString().slice(2, 10).replace(/-/g, '');
  const suffix = randomBytes(2).toString('hex').toUpperCase();
  return `INV-RR-${ymd}-${suffix}`;
}

/** Institution → platform recurring billing (Super Admin sells institutions a
 *  licence). Distinct from student → institute course commerce (payments/). */
@Injectable()
export class BillingService {
  private readonly logger = new Logger('Billing');

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authz: AuthorizationService,
    private readonly razorpay: RazorpayService,
    private readonly notifier: NotifierService,
  ) {}

  /** Best-effort — a notification failure must never block the billing
   *  operation it's attached to. */
  private async notifySubscriptionOutcome(orgId: string, outcome: 'ACTIVATED' | 'EXPIRED', plan: SubscriptionPlan) {
    try {
      const org = await this.prisma.organization.findUnique({ where: { id: orgId }, include: { head: true } });
      if (!org?.head?.email) return;
      const locale = org.head.locale === 'hi' ? 'hi' : 'en';
      const billingUrl = `${this.env.ADMIN_PUBLIC_URL}/admin/billing`;
      const { subject, html } =
        outcome === 'ACTIVATED'
          ? subscriptionActivatedEmail(locale, org.name, plan.nameHi, plan.nameEn, billingUrl)
          : subscriptionExpiredEmail(locale, org.name, plan.nameHi, plan.nameEn, billingUrl);
      await this.notifier.sendEmail({ to: org.head.email, subject, html, locale });
    } catch (e) {
      this.logger.warn(`Subscription ${outcome} notification failed for org ${orgId}: ${(e as Error).message}`);
    }
  }

  // ── Plan catalog ──
  listPlans() {
    return this.prisma.subscriptionPlan.findMany({ orderBy: { sequence: 'asc' } });
  }

  /** Head-facing catalog — active plans only, no draft/retired codes shown. */
  listActivePlans() {
    return this.prisma.subscriptionPlan.findMany({ where: { active: true }, orderBy: { sequence: 'asc' } });
  }

  async createPlan(actor: Principal, dto: UpsertSubscriptionPlan) {
    const existing = await this.prisma.subscriptionPlan.findUnique({ where: { code: dto.code } });
    if (existing) throw AppError.conflict('A plan with this code already exists.');
    const plan = await this.prisma.subscriptionPlan.create({ data: dto });
    await this.audit.record({ actorUserId: actor.userId, action: 'billing.plan_created', targetType: 'SubscriptionPlan', targetId: plan.id, result: 'SUCCESS', after: dto });
    return plan;
  }

  async updatePlan(actor: Principal, id: string, dto: Partial<UpsertSubscriptionPlan>) {
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id } });
    if (!plan) throw AppError.notFound('Plan not found.');
    if (dto.active === false) {
      const inUse = await this.prisma.organizationSubscription.count({
        where: { planId: id, status: { in: ['ACTIVE', 'TRIALING', 'PAST_DUE'] } },
      });
      if (inUse > 0) {
        throw AppError.conflict(
          `This plan is currently in use by ${inUse} institution${inUse === 1 ? '' : 's'} and cannot be deactivated. Cancel or migrate those subscriptions first.`,
        );
      }
    }
    const updated = await this.prisma.subscriptionPlan.update({ where: { id }, data: dto });
    await this.audit.record({ actorUserId: actor.userId, action: 'billing.plan_updated', targetType: 'SubscriptionPlan', targetId: id, result: 'SUCCESS', after: dto });
    return updated;
  }

  // ── Institution subscriptions ──
  async listSubscriptions() {
    const rows = await this.prisma.organizationSubscription.findMany({
      where: { organization: { isDemo: false } },
      include: { organization: { select: { name: true } }, plan: { select: { nameHi: true, nameEn: true, maxStaffSeats: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((s) => ({
      id: s.id,
      orgId: s.orgId,
      orgName: s.organization.name,
      planId: s.planId,
      planNameHi: s.plan.nameHi,
      planNameEn: s.plan.nameEn,
      planMaxStaffSeats: s.plan.maxStaffSeats,
      billingCycle: s.billingCycle,
      status: s.status,
      razorpaySubscriptionId: s.razorpaySubscriptionId,
      currentPeriodStart: s.currentPeriodStart?.toISOString() ?? null,
      currentPeriodEnd: s.currentPeriodEnd?.toISOString() ?? null,
      trialStaffSeatOverride: s.trialStaffSeatOverride,
      overrideReason: s.overrideReason,
    }));
  }

  /** Shared by the Super-Admin grant path and the Academic-Head self-serve
   *  path — the local record that drives fee resolution for that org's
   *  student sales. Also handles renewal: a CANCELED/PAST_DUE existing row
   *  is replaced in place rather than blocked (Razorpay has no "resume a
   *  cancelled subscription" API, so renewal always means creating a fresh
   *  Subscription object).
   *
   *  `settledImmediately` distinguishes two real situations: a Super Admin
   *  manually granting access is an administrative confirmation — the org
   *  goes ACTIVE and PAID immediately, no real charge is expected, so no
   *  Razorpay Subscription object is created either (nothing downstream
   *  would ever use it — no webhook fires for a subscription no one is ever
   *  sent to authorize, it would just be permanent clutter in Razorpay's
   *  dashboard). A self-serve purchase DOES create a real Razorpay
   *  Subscription — the customer must actually complete Razorpay's own
   *  hosted checkout (`shortUrl`, returned to the caller so the frontend can
   *  send them there) before anything is real. So a self-serve subscription
   *  starts TRIALING — which the subscription-active gate (policy.engine.ts)
   *  treats the same as inactive, correctly withholding access — with no
   *  period dates and no invoice yet, since neither is real until a charge
   *  actually happens. Only the `subscription.charged` webhook
   *  (handleSubscriptionEvent below) flips it to ACTIVE, sets the real
   *  period dates, and creates the first invoice — mirroring what a first
   *  charge on any real subscription is. */
  private async provisionSubscription(
    actor: Principal,
    orgId: string,
    dto: SubscribeOrganization,
    opts: { settledImmediately: boolean },
  ): Promise<{ subscription: { id: string; razorpaySubscriptionId: string | null }; checkoutUrl: string | null }> {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw AppError.notFound('Institution not found.');
    if (!org.headUserId) throw AppError.conflict('This institution has no accepted Academic Head yet — it cannot be subscribed to a plan until the invited head accepts.');
    const plan = await this.prisma.subscriptionPlan.findUnique({ where: { id: dto.planId } });
    if (!plan || !plan.active) throw AppError.notFound('Plan not found or inactive.');

    const existing = await this.prisma.organizationSubscription.findUnique({ where: { orgId } });
    // TRIALING also blocks a second attempt — it means a Razorpay checkout is
    // already awaiting completion; starting a second one would orphan the
    // first rather than let the Head resume it.
    if (existing && (existing.status === 'ACTIVE' || existing.status === 'TRIALING')) {
      throw AppError.conflict(
        existing.status === 'ACTIVE'
          ? 'This institution already has an active subscription. Cancel it first to change plans.'
          : 'A subscription for this institution is already awaiting payment. Complete or cancel that one first.',
      );
    }

    const amountMinor = dto.billingCycle === 'MONTHLY' ? plan.priceMonthlyMinor : plan.priceAnnualMinor;
    let razorpaySubscriptionId: string | null = null;
    let shortUrl: string | null = null;
    if (!opts.settledImmediately) {
      const razorpayPlanId = await this.razorpay.createSubscriptionPlan({ nameEn: `${plan.nameEn} (${dto.billingCycle})`, amountMinor, cycle: dto.billingCycle });
      // 12 monthly charges or 5 annual renewals before requiring re-authorisation — a Razorpay Subscriptions requirement, not a business limit.
      const created = await this.razorpay.createSubscription(razorpayPlanId, dto.billingCycle === 'MONTHLY' ? 12 : 5);
      razorpaySubscriptionId = created.id;
      shortUrl = created.shortUrl;
    }

    const now = new Date();

    let subscriptionData: {
      planId: string;
      billingCycle: SubscribeOrganization['billingCycle'];
      status: 'ACTIVE' | 'TRIALING';
      razorpaySubscriptionId: string | null;
      currentPeriodStart: Date | null;
      currentPeriodEnd: Date | null;
    };
    if (opts.settledImmediately) {
      const periodEnd = new Date(now);
      if (dto.billingCycle === 'MONTHLY') periodEnd.setMonth(periodEnd.getMonth() + 1);
      else periodEnd.setFullYear(periodEnd.getFullYear() + 1);
      subscriptionData = { planId: dto.planId, billingCycle: dto.billingCycle, status: 'ACTIVE', razorpaySubscriptionId: null, currentPeriodStart: now, currentPeriodEnd: periodEnd };
    } else {
      subscriptionData = { planId: dto.planId, billingCycle: dto.billingCycle, status: 'TRIALING', razorpaySubscriptionId, currentPeriodStart: null, currentPeriodEnd: null };
    }

    const subscription = existing
      ? await this.prisma.organizationSubscription.update({ where: { orgId }, data: subscriptionData })
      : await this.prisma.organizationSubscription.create({ data: { orgId, ...subscriptionData } });

    if (opts.settledImmediately) {
      await this.prisma.institutionInvoice.create({
        data: {
          invoiceNumber: generateInvoiceNumber(now),
          subscriptionId: subscription.id,
          periodLabel: dto.billingCycle === 'MONTHLY' ? now.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : 'Annual',
          basePlanMinor: amountMinor,
          totalMinor: amountMinor,
          status: 'PAID',
          // This invoice is recorded PAID at creation (see the doc comment on
          // subscribeOrganization below) — "due" here can't mean "pay by",
          // since payment already happened. It's the plan's validity end /
          // next-renewal date instead — subscription.currentPeriodEnd is the
          // periodEnd just computed above, now persisted on the row.
          dueAt: subscription.currentPeriodEnd ?? now,
          paidAt: now,
        },
      });
    }
    // Self-serve: no invoice yet — nothing has actually been charged. The
    // first invoice is created by handleSubscriptionEvent on subscription.charged.

    await this.audit.record({
      actorUserId: actor.userId,
      action: existing ? 'billing.org_renewed' : 'billing.org_subscribed',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      after: { planId: dto.planId, billingCycle: dto.billingCycle, settledImmediately: opts.settledImmediately },
    });
    return { subscription, checkoutUrl: opts.settledImmediately ? null : shortUrl };
  }

  /** Super Admin grants/renews an institution's licence directly — this is an
   *  administrative confirmation, not a live customer charge, so the invoice
   *  is recorded PAID immediately (see provisionSubscription's doc comment). */
  async subscribeOrganization(actor: Principal, orgId: string, dto: SubscribeOrganization) {
    const { subscription } = await this.provisionSubscription(actor, orgId, dto, { settledImmediately: true });
    return subscription;
  }

  /** Super Admin cancels an institution's subscription — the previously
   *  missing counterpart to "Cancel it first to change plans" in the conflict
   *  messages above; there was no way to actually do that. Covers both a
   *  genuinely ACTIVE subscription and one still TRIALING (an abandoned or
   *  test self-serve checkout that never completed), since both need a way
   *  back to a clean state a Head can re-subscribe from. Razorpay-side
   *  cancellation is best-effort — a dev-fallback sub_dev_* id or a Razorpay
   *  outage must not block clearing the local record, matching the
   *  resilience pattern already used for Route linked-account creation. */
  /** Grants a demo institution a permanent, always-ACTIVE subscription on the
   *  top active plan — no Razorpay checkout, no invoice, nothing that ever
   *  expires. Called when an org is marked demo (see
   *  OrganizationsService.setDemo) so a sales demo is never interrupted by a
   *  "choose a plan" or "renew" prompt. Deliberately reuses the exact
   *  OrganizationSubscription row and status every real paying org has —
   *  every place that asks "is this org's subscription active" (the
   *  policy engine's STAFF gate, getMeOrRedirect's subscriptionRequired
   *  redirect) already treats a far-future ACTIVE row as active, so nothing
   *  else needs to special-case isDemo. A no-op if the org already has an
   *  active-or-trialing subscription (don't clobber a real one by mistake). */
  async grantLifetimeDemoSubscription(orgId: string): Promise<void> {
    // `sequence` is a display/creation-order field, not a tier ranking — a
    // low-seat promotional plan created later (e.g. a ₹10 "Welcome" plan)
    // can easily have a HIGHER sequence than Pro, so ordering by it picked
    // the wrong plan entirely (maxStaffSeats: 1, immediately blocking the
    // demo from adding staff). priceMonthlyMinor actually tracks capacity
    // in this plan catalog (Starter < Growth < Pro, and any promotional
    // plan prices well below all three), so order by that instead.
    const topPlan = await this.prisma.subscriptionPlan.findFirst({ where: { active: true }, orderBy: { priceMonthlyMinor: 'desc' } });
    if (!topPlan) return; // no plans configured yet — nothing to grant

    const existing = await this.prisma.organizationSubscription.findUnique({ where: { orgId } });
    // Skip only if it's both usable (see isSubscriptionUsable's note on
    // TRIALING vs TRIAL below) AND already on the intended top plan —
    // otherwise (re)grant. This makes the method self-correcting: re-running
    // it (e.g. after fixing which plan counts as "top") upgrades an org
    // that's already demo instead of leaving it stuck on a wrong-but-still-
    // "usable" plan forever. TRIALING (a self-serve checkout started but
    // never completed, no access granted at all) is NOT the same as TRIAL
    // (a real, working free-access period) and must NOT be treated as
    // "already fine, leave it alone" — a demo org stuck in TRIALING
    // otherwise keeps zero working access even after being marked demo.
    if (existing && existing.planId === topPlan.id && isSubscriptionUsable(existing.status, existing.currentPeriodEnd)) return;

    const now = new Date();
    const farFuture = new Date(now.getFullYear() + 100, now.getMonth(), now.getDate());
    const data = {
      planId: topPlan.id,
      billingCycle: 'ANNUAL' as const,
      status: 'ACTIVE' as const,
      razorpaySubscriptionId: null,
      currentPeriodStart: now,
      currentPeriodEnd: farFuture,
    };
    if (existing) await this.prisma.organizationSubscription.update({ where: { orgId }, data });
    else await this.prisma.organizationSubscription.create({ data: { orgId, ...data } });

    // Without this, the Head (and any staff) of this org stays stuck behind
    // the "subscription isn't active" gate for up to 300s — the cached
    // Principal's orgSubscriptionActive flag doesn't otherwise refresh until
    // its Redis TTL expires. Identical fix to activateChargedSubscription's
    // real-payment path above — missed it here the first time.
    await this.authz.invalidateOrg(orgId);
  }

  async cancelSubscription(actor: Principal, orgId: string) {
    const subscription = await this.prisma.organizationSubscription.findUnique({ where: { orgId } });
    if (!subscription) throw AppError.notFound('This institution has no subscription to cancel.');
    if (subscription.status === 'CANCELED') throw AppError.conflict('This subscription is already canceled.');

    if (subscription.razorpaySubscriptionId) {
      try {
        await this.razorpay.cancelSubscription(subscription.razorpaySubscriptionId);
      } catch (e) {
        this.logger.warn(`Razorpay cancel failed for org ${orgId}, subscription ${subscription.razorpaySubscriptionId} — canceling locally anyway: ${(e as Error).message}`);
      }
    }

    const updated = await this.prisma.organizationSubscription.update({ where: { orgId }, data: { status: 'CANCELED' } });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'billing.org_subscription_cancelled',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      before: { status: subscription.status },
      after: { status: 'CANCELED' },
    });
    return updated;
  }

  /** Super Admin manually sets an institution's free trial end date from the
   *  Institutions screen — an absolute date, not a "+N days" delta (the
   *  earlier delta design silently compounded on whatever end-date already
   *  existed and was easy to misread as not having taken effect at all, since
   *  the UI's day-count input had no memory of what was last submitted).
   *  Works on a currently-TRIAL subscription (moves currentPeriodEnd) and
   *  also on an already-EXPIRED one (reopens it as TRIAL) — a Head who
   *  churned out mid-conversation with sales shouldn't need a brand-new
   *  invite cycle just to get more time. */
  async setTrialEnd(actor: Principal, orgId: string, newEndDate: Date) {
    const subscription = await this.prisma.organizationSubscription.findUnique({ where: { orgId } });
    if (!subscription) throw AppError.notFound('This institution has no subscription — its Head must accept their invite first.');
    if (subscription.status !== 'TRIAL' && subscription.status !== 'EXPIRED') {
      throw AppError.conflict(`This institution's subscription is ${subscription.status}, not a trial — nothing to set.`);
    }
    const now = new Date();
    if (newEndDate <= now) {
      throw AppError.conflict('The new trial end date must be in the future — use "End trial" instead to end it immediately.');
    }
    const updated = await this.prisma.organizationSubscription.update({
      where: { orgId },
      data: { status: 'TRIAL', currentPeriodStart: subscription.currentPeriodStart ?? now, currentPeriodEnd: newEndDate },
    });
    await this.authz.invalidateOrg(orgId);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'billing.trial_end_set',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      before: { status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null },
      after: { status: 'TRIAL', currentPeriodEnd: newEndDate.toISOString() },
    });
    return updated;
  }

  /** Super Admin manually ends an institution's trial early — e.g. it's
   *  clearly being abused, or the Head is ready to buy today and doesn't need
   *  the remaining runway. Blocks institution-staff actions on their next
   *  request the same way natural trial expiry does. */
  async endTrialNow(actor: Principal, orgId: string) {
    const subscription = await this.prisma.organizationSubscription.findUnique({ where: { orgId } });
    if (!subscription) throw AppError.notFound('This institution has no subscription to end.');
    if (subscription.status !== 'TRIAL') throw AppError.conflict(`This institution's subscription is ${subscription.status}, not an active trial.`);
    const updated = await this.prisma.organizationSubscription.update({ where: { orgId }, data: { status: 'EXPIRED' } });
    await this.authz.invalidateOrg(orgId);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'billing.trial_ended_early',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      before: { status: 'TRIAL' },
      after: { status: 'EXPIRED' },
    });
    return updated;
  }

  /** Super Admin raises a trial institution's staff seat cap above its
   *  plan's default — e.g. a promising lead needs to onboard a bigger team
   *  before they've converted to paid. Only takes effect while the
   *  subscription is still TRIAL: InvitationsService.create only ever
   *  consults trialStaffSeatOverride when status === 'TRIAL', so the
   *  override needs no separate expiry job — it stops mattering the moment
   *  the trial converts or lapses. */
  async setTrialStaffSeatOverride(actor: Principal, orgId: string, seatCount: number, reason: string) {
    const subscription = await this.prisma.organizationSubscription.findUnique({ where: { orgId } });
    if (!subscription) throw AppError.notFound('This institution has no subscription.');
    if (subscription.status !== 'TRIAL') {
      throw AppError.conflict(`This institution's subscription is ${subscription.status}, not an active trial — nothing to override.`);
    }
    const updated = await this.prisma.organizationSubscription.update({
      where: { orgId },
      data: { trialStaffSeatOverride: seatCount, overrideReason: reason, overrideSetBy: actor.userId, overrideSetAt: new Date() },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'billing.trial_staff_seat_override_set',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      before: { trialStaffSeatOverride: subscription.trialStaffSeatOverride },
      after: { trialStaffSeatOverride: seatCount, reason },
    });
    return updated;
  }

  async clearTrialStaffSeatOverride(actor: Principal, orgId: string) {
    const subscription = await this.prisma.organizationSubscription.findUnique({ where: { orgId } });
    if (!subscription) throw AppError.notFound('This institution has no subscription.');
    const updated = await this.prisma.organizationSubscription.update({
      where: { orgId },
      data: { trialStaffSeatOverride: null, overrideReason: null, overrideSetBy: null, overrideSetAt: null },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'billing.trial_staff_seat_override_cleared',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      before: { trialStaffSeatOverride: subscription.trialStaffSeatOverride },
      after: { trialStaffSeatOverride: null },
    });
    return updated;
  }

  /** Academic Head self-serve purchase/renewal for their own institution —
   *  gated on KYC verification so a Head can't unlock paid features before
   *  the institution is confirmed real. Returns a checkoutUrl the frontend
   *  must send the Head to in order to actually complete payment — the
   *  subscription stays TRIALING (no platform access unlocked) until they do
   *  and Razorpay's subscription.charged webhook confirms it. */
  async selfServeSubscribe(actor: Principal, dto: SubscribeOrganization) {
    if (!actor.orgId) throw AppError.conflict('You are not linked to an institution.');
    const linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({ where: { orgId: actor.orgId } });
    if (!linkedAccount || linkedAccount.kycStatus !== 'VERIFIED') {
      throw AppError.conflict('Complete your institution KYC verification before purchasing a subscription plan.');
    }
    const { subscription, checkoutUrl } = await this.provisionSubscription(actor, actor.orgId, dto, { settledImmediately: false });
    // Self-serve always takes provisionSubscription's !settledImmediately branch, which
    // always calls razorpay.createSubscription and so always sets razorpaySubscriptionId
    // (a real sub_* id, or a dev-fallback sub_dev_* one) — this is the id Razorpay's
    // in-page Checkout widget needs as subscription_id, not the local row id.
    if (!subscription.razorpaySubscriptionId) throw AppError.conflict('Subscription payment could not be initialized.');
    // Set only if this Head already saved a card — lets Checkout offer it
    // instead of a blank card-entry form (same mechanism as student checkout).
    const head = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { razorpayCustomerId: true } });
    return {
      subscriptionId: subscription.razorpaySubscriptionId,
      checkoutUrl,
      razorpayKeyId: this.razorpay.configured ? this.razorpay.keyId : null,
      razorpayCustomerId: head?.razorpayCustomerId ?? null,
    };
  }

  /** Confirms payment for a self-serve subscription right after Razorpay's
   *  in-page Checkout succeeds — the synchronous counterpart to
   *  handleSubscriptionEvent's subscription.charged branch below, so the
   *  Head sees ACTIVE immediately instead of waiting on a webhook (which
   *  still arrives and safely no-ops via the same idempotency guard). */
  async confirmSelfServePayment(actor: Principal, dto: ConfirmSelfServePayment) {
    if (!actor.orgId) throw AppError.conflict('You are not linked to an institution.');
    const subscription = await this.prisma.organizationSubscription.findUnique({ where: { orgId: actor.orgId }, include: { plan: true } });
    if (!subscription || subscription.razorpaySubscriptionId !== dto.subscriptionId) {
      throw AppError.notFound('Subscription not found.');
    }
    if (subscription.status === 'ACTIVE') return { status: 'ACTIVE', alreadyProcessed: true };

    const ok = this.razorpay.verifySubscriptionPaymentSignature(dto.subscriptionId, dto.razorpayPaymentId, dto.razorpaySignature);
    if (!ok) {
      await this.audit.record({ actorUserId: actor.userId, action: 'billing.self_serve_verify', targetType: 'Organization', targetId: actor.orgId, result: 'FAILED', reasonCode: 'PAYMENT_SIGNATURE_INVALID' });
      throw AppError.paymentSignatureInvalid();
    }
    await this.activateChargedSubscription(subscription, dto.razorpayPaymentId);
    return { status: 'ACTIVE' };
  }

  /** The calling Academic Head's own subscription + KYC status, for the
   *  self-serve Billing screen (browse plans vs. show current plan / renew).
   *  kycState is granular (not just a verified boolean) so the screen can
   *  tell a Head who has already submitted KYC and is awaiting review apart
   *  from one who hasn't submitted anything yet — those need different
   *  messages and, for NOT_SUBMITTED/REJECTED, a link back to /admin/earnings. */
  async getMySubscription(actor: Principal) {
    if (!actor.orgId) return { subscription: null, kycState: 'NOT_SUBMITTED' as const, kycRejectionReason: null };
    const [subscription, linkedAccount] = await Promise.all([
      this.prisma.organizationSubscription.findUnique({ where: { orgId: actor.orgId }, include: { plan: true } }),
      this.prisma.instituteLinkedAccount.findUnique({ where: { orgId: actor.orgId } }),
    ]);
    const kycState =
      linkedAccount?.kycStatus === 'VERIFIED'
        ? ('VERIFIED' as const)
        : linkedAccount?.kycStatus === 'REJECTED'
          ? ('REJECTED' as const)
          : linkedAccount?.kycSubmittedAt
            ? ('PENDING' as const)
            : ('NOT_SUBMITTED' as const);
    return {
      subscription: subscription
        ? {
            planId: subscription.planId,
            planNameHi: subscription.plan.nameHi,
            planNameEn: subscription.plan.nameEn,
            billingCycle: subscription.billingCycle,
            status: subscription.status,
            currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
          }
        : null,
      kycState,
      kycRejectionReason: kycState === 'REJECTED' ? linkedAccount?.kycRejectionReason ?? null : null,
    };
  }

  listInvoices() {
    // Demo institutions' invoices are excluded from this platform-wide
    // billing list for the same reason they're excluded from the revenue
    // dashboard — a sales-demo's token charges have no place next to real
    // institution billing records. See Organization.isDemo's doc comment.
    return this.prisma.institutionInvoice.findMany({
      where: { subscription: { organization: { isDemo: false } } },
      include: { subscription: { include: { organization: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
    }).then((rows) =>
      rows.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        orgName: i.subscription.organization.name,
        periodLabel: i.periodLabel,
        basePlanMinor: i.basePlanMinor,
        addOnsMinor: i.addOnsMinor,
        taxMinor: i.taxMinor,
        totalMinor: i.totalMinor,
        status: i.status,
        dueAt: i.dueAt.toISOString(),
        paidAt: i.paidAt?.toISOString() ?? null,
      })),
    );
  }

  /** Called from the shared Razorpay webhook handler for subscription.* /
   *  invoice.* events. Replay-of-the-same-webhook-delivery idempotency is
   *  already handled by the caller (PaymentEvent.providerEventId); the
   *  sync-verify-vs-webhook race for one real charge, and recording each
   *  distinct real charge, is handled inside activateChargedSubscription. */
  async handleSubscriptionEvent(
    eventType: string,
    payload: { subscription?: { entity?: { id?: string } }; payment?: { entity?: { id?: string } } },
  ) {
    const razorpaySubscriptionId = payload.subscription?.entity?.id;
    if (!razorpaySubscriptionId) return;
    const subscription = await this.prisma.organizationSubscription.findUnique({ where: { razorpaySubscriptionId }, include: { plan: true } });
    if (!subscription) return;

    if (eventType === 'subscription.charged') {
      await this.activateChargedSubscription(subscription, payload.payment?.entity?.id ?? null);
    } else if (eventType === 'subscription.cancelled') {
      await this.prisma.organizationSubscription.update({ where: { id: subscription.id }, data: { status: 'CANCELED' } });
    } else if (eventType === 'subscription.pending' || eventType === 'subscription.halted') {
      if (subscription.status !== 'PAST_DUE') {
        await this.prisma.organizationSubscription.update({ where: { id: subscription.id }, data: { status: 'PAST_DUE' } });
        await this.notifySubscriptionOutcome(subscription.orgId, 'EXPIRED', subscription.plan);
      }
    }
  }

  /** Flips a TRIALING/PAST_DUE subscription to ACTIVE and records the charge
   *  as a paid invoice. Reachable from two independent triggers for the same
   *  real-world charge — the Head's own Checkout success callback (immediate)
   *  and Razorpay's subscription.charged webhook (eventual, redundant).
   *
   *  Idempotency is keyed on the actual Razorpay payment id (razorpayPaymentId),
   *  NOT on subscription status — a previous version guarded with
   *  `updateMany({ where: { status: { not: 'ACTIVE' } } })` and returned
   *  early whenever count was 0. That correctly deduped the sync-vs-webhook
   *  race for one charge, but it also silently dropped a genuinely SECOND
   *  real charge landing while the row was already ACTIVE (e.g. an institute
   *  paying twice, or a premature renewal charge): updateMany matched 0 rows,
   *  the function returned, and no invoice was ever created for that second
   *  charge — money collected by Razorpay, invisible in RajyaRank's own
   *  ledger. Keying on the payment id instead means two calls for the SAME
   *  charge still no-op the second time (both carry the identical payment
   *  id), while two calls for two DIFFERENT real charges both get recorded. */
  private async activateChargedSubscription(
    subscription: OrganizationSubscription & { plan: SubscriptionPlan },
    razorpayPaymentId: string | null,
  ) {
    if (razorpayPaymentId) {
      const already = await this.prisma.institutionInvoice.findUnique({ where: { razorpayPaymentId } });
      if (already) return; // the other trigger (webhook vs. sync verify) already recorded this exact charge
    }

    const now = new Date();
    const amountMinor = subscription.billingCycle === 'MONTHLY' ? subscription.plan.priceMonthlyMinor : subscription.plan.priceAnnualMinor;
    // A charge landing while the subscription is already ACTIVE with an
    // unexpired period is a genuine extra/duplicate charge, not a renewal —
    // still recorded as an invoice below (so the money isn't invisible), but
    // the period/status aren't re-extended and the Head isn't re-notified
    // for access that hasn't actually changed. Whether to refund or credit
    // that extra charge is a billing-support decision, not one to make here.
    const periodAlreadyCurrent = subscription.status === 'ACTIVE' && !!subscription.currentPeriodEnd && subscription.currentPeriodEnd > now;

    const periodEnd = new Date(subscription.currentPeriodEnd ?? now);
    if (!periodAlreadyCurrent) {
      if (subscription.billingCycle === 'MONTHLY') periodEnd.setMonth(periodEnd.getMonth() + 1);
      else periodEnd.setFullYear(periodEnd.getFullYear() + 1);

      await this.prisma.organizationSubscription.update({
        where: { id: subscription.id },
        data: { status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: periodEnd },
      });
      // Without this, the Head who just paid (and any staff of that org)
      // stays stuck behind the "subscription isn't active" gate for up to
      // 300s — the cached Principal's orgSubscriptionActive flag doesn't
      // otherwise refresh until its Redis TTL expires (see
      // AuthorizationService.resolvePrincipal).
      await this.authz.invalidateOrg(subscription.orgId);
      await this.notifySubscriptionOutcome(subscription.orgId, 'ACTIVATED', subscription.plan);
    }

    // A real charge is proof of payment regardless of why the institution was
    // suspended (manual Super Admin action, or the worker's trial-grace
    // auto-deactivation — see sweepTrialAutoDeactivation in
    // apps/worker/src/main.ts) — so any successful charge lifts a suspension,
    // matching the product's own promise copy ("pick a plan to restore
    // access"). Checked unconditionally, not only inside the
    // !periodAlreadyCurrent branch above, since a suspended org's existing
    // period could in principle still read as current.
    const org = await this.prisma.organization.findUnique({ where: { id: subscription.orgId }, select: { status: true } });
    if (org?.status === 'SUSPENDED') {
      await this.prisma.organization.update({ where: { id: subscription.orgId }, data: { status: 'ACTIVE' } });
      await this.prisma.user.updateMany({ where: { orgId: subscription.orgId }, data: { permVersion: { increment: 1 } } });
      await this.authz.invalidateOrg(subscription.orgId);
      await this.audit.record({
        actorRole: 'SYSTEM',
        action: 'org.status_change',
        targetType: 'Organization',
        targetId: subscription.orgId,
        result: 'SUCCESS',
        reasonCode: 'SUBSCRIPTION_REACTIVATED',
        after: { status: 'ACTIVE' },
      });
    }

    await this.prisma.institutionInvoice.create({
      data: {
        invoiceNumber: generateInvoiceNumber(now),
        subscriptionId: subscription.id,
        periodLabel: subscription.billingCycle === 'MONTHLY' ? now.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : 'Annual',
        basePlanMinor: amountMinor,
        totalMinor: amountMinor,
        status: 'PAID',
        razorpayPaymentId,
        // See the identical comment in provisionSubscription above — dueAt is
        // the plan's validity end / next-renewal date, not a payment deadline.
        dueAt: periodEnd,
        paidAt: now,
      },
    });
  }

  async getInvoiceForPdf(id: string) {
    const invoice = await this.prisma.institutionInvoice.findUnique({
      where: { id },
      include: {
        subscription: {
          include: {
            organization: { include: { head: true } },
            plan: true,
          },
        },
      },
    });
    if (!invoice) throw AppError.notFound('Invoice not found.');
    const { subscription } = invoice;
    const { organization: org, plan } = subscription;
    return {
      ...invoice,
      orgName: org.name,
      orgCode: org.code,
      billingContactName: org.head?.displayName ?? null,
      billingContactEmail: org.head?.email ?? null,
      billingContactPhone: org.head?.phone ?? null,
      planNameEn: plan.nameEn,
      billingCycle: subscription.billingCycle,
      periodStart: subscription.currentPeriodStart,
      periodEnd: subscription.currentPeriodEnd,
      maxActiveStudents: plan.maxActiveStudents,
      maxStaffSeats: plan.maxStaffSeats,
      storageGb: plan.storageGb,
      paymentReference: invoice.razorpayInvoiceId ?? subscription.razorpaySubscriptionId ?? null,
    };
  }

  /** Shared by the PDF-download endpoint and the "send to Academic Head" email —
   *  one place that maps invoice data onto renderInstitutionInvoicePdf's shape. */
  async renderInvoicePdf(id: string) {
    const invoice = await this.getInvoiceForPdf(id);
    const pdf = await renderInstitutionInvoicePdf({
      invoiceNumber: invoice.invoiceNumber,
      issuedAt: invoice.createdAt,
      orgName: invoice.orgName,
      orgCode: invoice.orgCode,
      billingContactName: invoice.billingContactName,
      billingContactEmail: invoice.billingContactEmail,
      billingContactPhone: invoice.billingContactPhone,
      planNameEn: invoice.planNameEn,
      billingCycle: invoice.billingCycle,
      periodLabel: invoice.periodLabel,
      periodStart: invoice.periodStart,
      periodEnd: invoice.periodEnd,
      maxActiveStudents: invoice.maxActiveStudents,
      maxStaffSeats: invoice.maxStaffSeats,
      storageGb: invoice.storageGb,
      basePlanMinor: invoice.basePlanMinor,
      addOnsMinor: invoice.addOnsMinor,
      taxMinor: invoice.taxMinor,
      totalMinor: invoice.totalMinor,
      status: invoice.status,
      dueAt: invoice.dueAt,
      paidAt: invoice.paidAt,
      paymentReference: invoice.paymentReference,
    });
    return { invoice, pdf };
  }

  /** Super Admin's "Send" action on the Institute Billing screen — emails the
   *  invoice PDF straight to the institution's Academic Head. */
  async sendInvoiceEmail(actor: Principal, id: string) {
    const { invoice, pdf } = await this.renderInvoicePdf(id);
    if (!invoice.billingContactEmail) {
      throw AppError.conflict('This institution has no Academic Head email on file yet.');
    }
    const { subject, html } = institutionInvoiceEmail('en', invoice.orgName, invoice.invoiceNumber, invoice.totalMinor, invoice.dueAt);
    await this.notifier.sendEmail({
      to: invoice.billingContactEmail,
      subject,
      html,
      locale: 'en',
      attachments: [{ filename: `${invoice.invoiceNumber}.pdf`, contentBase64: pdf.toString('base64'), contentType: 'application/pdf' }],
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'billing.invoice_emailed',
      targetType: 'InstitutionInvoice',
      targetId: id,
      result: 'SUCCESS',
      after: { to: invoice.billingContactEmail },
    });
    return { sent: true, to: invoice.billingContactEmail };
  }
}
