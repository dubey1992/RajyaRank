import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Principal } from '@rajyarank/auth';
import type { ConfirmKycDocumentUpload, KycDocumentUploadIntent, KycSubmissionView, SubmitKyc } from '@rajyarank/contracts';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RazorpayService } from '../payments/razorpay.service';
import { S3Service } from '../s3/s3.service';
import { AssetScanService } from '../assets/asset-scan.service';
import { NotifierService } from '../notifications/notifier.service';
import { kycVerifiedEmail, kycRejectedEmail } from '../notifications/email-templates/institution-lifecycle';
import { encryptField, decryptField } from '../common/crypto.util';
import { AppError } from '../common/errors/app-error';

// Fixed platform-wide rates matching the profit-model prototype's calculator
// defaults. The platform's own commission is the only variable rate (per the
// org's subscription plan, by audience) — these two are flat operating costs.
const GATEWAY_RATE = 0.02;
const RESERVE_RATE = 0.02;

/** Same ceiling as kycDocumentUploadIntentSchema, applied to the real file. */
const KYC_MAX_BYTES = 10 * 1024 * 1024;

function maskPan(pan: string): string {
  return pan.length >= 6 ? `${pan.slice(0, 2)}${'*'.repeat(pan.length - 4)}${pan.slice(-2)}` : '****';
}

function maskBankAccount(acct: string): string {
  return acct.length > 4 ? `${'*'.repeat(acct.length - 4)}${acct.slice(-4)}` : '****';
}

@Injectable()
export class SettlementsService {
  private readonly logger = new Logger('Settlements');

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly razorpay: RazorpayService,
    private readonly s3: S3Service,
    private readonly notifier: NotifierService,
    private readonly scanner: AssetScanService,
  ) {}

  /** Best-effort — a notification failure must never block or roll back the
   *  KYC decision itself. */
  private async notifyKycOutcome(orgId: string, outcome: 'VERIFIED' | 'REJECTED', reason?: string) {
    try {
      const org = await this.prisma.organization.findUnique({ where: { id: orgId }, include: { head: true } });
      if (!org?.head?.email) return;
      const locale = org.head.locale === 'hi' ? 'hi' : 'en';
      const settlementsUrl = `${this.env.ADMIN_PUBLIC_URL}/admin/earnings`;
      const { subject, html } =
        outcome === 'VERIFIED'
          ? kycVerifiedEmail(locale, org.name, settlementsUrl)
          : kycRejectedEmail(locale, org.name, reason ?? '', settlementsUrl);
      await this.notifier.sendEmail({ to: org.head.email, subject, html, locale });
    } catch (e) {
      this.logger.warn(`KYC ${outcome} notification failed for org ${orgId}: ${(e as Error).message}`);
    }
  }

  /** Called from payments.service.ts's markPaid() right after a student's
   *  order is confirmed. Splits the sale between platform and institute and
   *  records a Transfer — never blocks or rolls back the payment/entitlement
   *  it's called after; failures here are logged for manual reconciliation. */
  async createTransferForOrder(orderId: string, providerPaymentId?: string) {
    try {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        include: { product: true },
      });
      // product.orgId (denormalized from whichever content path applies —
      // course, lesson, test, or pack) is the real fix here: this used to key
      // on product.course?.orgId, which silently skipped the institute payout
      // split for every lesson/test/pack sale (TEST_SERIES/BUNDLE existed in
      // the schema but were unused until now, so this never fired for them
      // either) — institutes selling individual content would otherwise never
      // get paid for it.
      if (!order || !order.product.orgId) return; // platform-owned content — nothing to split
      const orgId = order.product.orgId;

      const linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({ where: { orgId } });
      if (!linkedAccount || !linkedAccount.payoutsEnabled) return; // institute not onboarded for payouts yet

      const subscription = await this.prisma.organizationSubscription.findUnique({ where: { orgId }, include: { plan: true } });
      if (!subscription || subscription.status !== 'ACTIVE') {
        this.logger.warn(`Order ${orderId}: institute has no active subscription plan — skipping settlement split.`);
        return;
      }

      const existing = await this.prisma.transfer.findUnique({ where: { orderId } });
      if (existing) return; // idempotent — already split (e.g. webhook + verify both fired)

      const feeBps = order.product.audience === 'INSTITUTE' ? subscription.plan.internalFeeBps : subscription.plan.externalFeeBps;
      const gross = order.amountMinor;
      const gatewayFeeMinor = Math.round(gross * GATEWAY_RATE);
      const reserveMinor = Math.round(gross * RESERVE_RATE);
      const net = gross - gatewayFeeMinor - reserveMinor;
      const platformFeeMinor = Math.round((net * feeBps) / 10000);
      const netMinor = net - platformFeeMinor;

      // The real Razorpay Route call is the one step here that depends on an
      // external account feature (Route must be separately enabled by
      // Razorpay for the merchant account) and can fail for reasons entirely
      // outside this app's control. Previously a failure here aborted the
      // whole function before the Transfer row was ever created — the sale
      // stayed real (order PAID, student entitled) but silently never
      // appeared anywhere in Earnings/Payouts, with only a log line as any
      // trace. Recording it as ON_HOLD instead keeps the sale visible to the
      // institute (gross sales, order list) while correctly excluding it from
      // "available payout" until someone resolves the underlying Razorpay
      // issue and reconciles it.
      //
      // The row is written BEFORE any money moves: its unique orderId lets only
      // one caller continue, and a crash mid-payout still leaves a trace.
      const { count } = await this.prisma.transfer.createMany({
        data: [
          {
            orderId,
            linkedAccountId: linkedAccount.id,
            grossMinor: gross,
            gatewayFeeMinor,
            platformFeeMinor,
            reserveMinor,
            netMinor,
            status: 'ON_HOLD',
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0 || !providerPaymentId) return;
      const transfer = await this.prisma.transfer.findUniqueOrThrow({ where: { orderId }, select: { id: true } });
      try {
        await this.payOut(transfer.id, providerPaymentId);
      } catch (e) {
        this.logger.error(`Razorpay transfer failed for order ${orderId} — recorded as on-hold for manual reconciliation: ${(e as Error).message}`);
      }
    } catch (e) {
      this.logger.error(`Settlement split failed for order ${orderId}: ${(e as Error).message}`);
    }
  }

  /** The only place that pays an institute. Holds the row lock for the whole
   *  payout, so concurrent callers queue up and find it already PROCESSED, and
   *  asks Razorpay first whether an earlier attempt went through after all.
   *  Returns false when there was nothing left to pay; throws if it failed. */
  private async payOut(transferId: string, providerPaymentId: string): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<{ status: string }[]>`SELECT status FROM transfers WHERE id = ${transferId} FOR UPDATE`;
        if (row?.status !== 'ON_HOLD') return false;
        const transfer = await tx.transfer.findUniqueOrThrow({ where: { id: transferId }, include: { linkedAccount: true } });
        const account = transfer.linkedAccount.razorpayAccountId ?? '';
        const razorpayTransferId =
          (await this.razorpay.findTransfer(providerPaymentId, account)) ??
          (await this.razorpay.createTransfer(providerPaymentId, account, transfer.netMinor));
        await tx.transfer.update({ where: { id: transferId }, data: { status: 'PROCESSED', razorpayTransferId } });
        // Only a genuinely PROCESSED transfer actually moved money we need to
        // hold reserve against — an ON_HOLD row hasn't settled anywhere yet.
        await tx.instituteLinkedAccount.update({
          where: { id: transfer.linkedAccountId },
          data: { reserveHeldMinor: { increment: transfer.reserveMinor } },
        });
        return true;
      },
      // Longer than two Razorpay calls at their own timeout, plus a queued one.
      { maxWait: 10_000, timeout: 50_000 },
    );
  }

  /** Super Admin: re-attempt the Razorpay transfer for an ON_HOLD row — e.g.
   *  once Route has been enabled on the merchant account, or after any other
   *  transient provider issue. No-ops on an already-PROCESSED row so a stale
   *  double-click (or two admins clicking Retry at once) can't double-pay. A
   *  renewed provider failure is an expected, non-exceptional outcome here
   *  (the row just stays ON_HOLD) — only a missing payment/transfer is a
   *  real error, since retrying is meaningless without one. */
  async retryTransfer(actor: Principal, transferId: string) {
    const load = () =>
      this.prisma.transfer.findUnique({
        where: { id: transferId },
        include: { order: { include: { product: true, payments: { where: { status: 'PAID' }, take: 1 } } } },
      });
    const transfer = await load();
    if (!transfer) throw AppError.notFound('Transfer not found.');

    const toView = (t: NonNullable<typeof transfer>) => ({
      id: t.id,
      orderId: t.orderId,
      productTitle: t.order.product.titleEn,
      audience: t.order.product.audience,
      grossMinor: t.grossMinor,
      gatewayFeeMinor: t.gatewayFeeMinor,
      platformFeeMinor: t.platformFeeMinor,
      reserveMinor: t.reserveMinor,
      netMinor: t.netMinor,
      status: t.status,
      createdAt: t.createdAt.toISOString(),
    });

    if (transfer.status !== 'ON_HOLD') return toView(transfer);

    const providerPaymentId = transfer.order.payments[0]?.providerPaymentId;
    if (!providerPaymentId) throw AppError.conflict('No paid payment found for this order — cannot retry.');

    try {
      if (await this.payOut(transferId, providerPaymentId)) {
        await this.audit.record({ actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action: 'settlements.transfer_retried', targetType: 'Transfer', targetId: transferId, result: 'SUCCESS' });
      }
    } catch (e) {
      this.logger.error(`Retry failed for transfer ${transferId} — remains on-hold: ${(e as Error).message}`);
    }
    return toView((await load()) ?? transfer);
  }

  /** Whether an order's sale has already been settled to the institute —
   *  refunding it needs the transfer reversed, and always escalates to
   *  Super Admin (an Academic Head can't unwind money already paid out). */
  async hasProcessedTransfer(orderId: string): Promise<boolean> {
    const transfer = await this.prisma.transfer.findUnique({ where: { orderId } });
    return transfer?.status === 'PROCESSED';
  }

  /** Reverses a settled transfer as part of processing a refund. Real bank
   *  clawback (or netting against the institute's next payout) is a Razorpay
   *  Route operation outside this app's code — this records the reversal on
   *  our side and releases the reserve that had been held for it. */
  async reverseTransferForOrder(orderId: string) {
    const transfer = await this.prisma.transfer.findUnique({ where: { orderId } });
    if (!transfer || transfer.status !== 'PROCESSED') return;
    await this.prisma.$transaction([
      this.prisma.transfer.update({ where: { id: transfer.id }, data: { status: 'REVERSED' } }),
      this.prisma.instituteLinkedAccount.update({ where: { id: transfer.linkedAccountId }, data: { reserveHeldMinor: { decrement: transfer.reserveMinor } } }),
    ]);
  }

  // ── Super Admin: cross-institution views ──
  async listLinkedAccounts() {
    const rows = await this.prisma.instituteLinkedAccount.findMany({ include: { organization: { select: { name: true } } } });
    return rows.map((a) => ({
      id: a.id,
      orgId: a.orgId,
      orgName: a.organization.name,
      razorpayAccountId: a.razorpayAccountId,
      kycStatus: a.kycStatus,
      payoutsEnabled: a.payoutsEnabled,
      reserveHeldMinor: a.reserveHeldMinor,
    }));
  }

  /** Finds the institute's linked account, creating the Razorpay account
   *  shell on first use — shared by the Super Admin manual-verify path and
   *  the Head's self-service KYC submission below. */
  private async findOrCreateLinkedAccount(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, include: { head: true } });
    if (!org) throw AppError.notFound('Institution not found.');

    let linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({ where: { orgId } });
    if (!linkedAccount) {
      // Best-effort, like updateLinkedAccountKyc below — Route isn't
      // provisioned on every Razorpay account (needs separate activation from
      // Razorpay), and a Head's KYC submission/document upload must still
      // work locally either way; callers already treat razorpayAccountId as
      // optional (see submitKyc's `updated.razorpayAccountId ? ... : { synced: false, error: 'no_linked_account' }`).
      let razorpayAccountId: string | null = null;
      try {
        razorpayAccountId = await this.razorpay.createLinkedAccount({
          orgName: org.name,
          contactEmail: org.head?.email ?? 'finance@rajyarank.dev',
          contactPhone: org.head?.phone ?? '9999999999',
        });
      } catch (e) {
        this.logger.warn(`Razorpay linked-account creation failed for org ${orgId} — continuing without it: ${(e as Error).message}`);
      }
      linkedAccount = await this.prisma.instituteLinkedAccount.create({ data: { orgId, razorpayAccountId } });
    }
    return { org, linkedAccount };
  }

  /** Marks an institute's already-submitted KYC packet verified, enabling
   *  payouts. Super Admin only — a real business/compliance review step, so
   *  this requires a linked account with an actual submitted packet
   *  (legalBusinessName/PAN/bank/etc via the Head's self-service submitKyc());
   *  it no longer fabricates a linked account or rubber-stamps one with no
   *  real data behind it. */
  async verifyKyc(actor: Principal, orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw AppError.notFound('Institution not found.');
    const existing = await this.prisma.instituteLinkedAccount.findUnique({ where: { orgId } });
    if (!existing || !existing.kycSubmittedAt) {
      throw AppError.conflict('This institution has not submitted a KYC packet yet — nothing to verify.');
    }
    const linkedAccount = await this.prisma.instituteLinkedAccount.update({
      where: { id: existing.id },
      data: { kycStatus: 'VERIFIED', payoutsEnabled: true },
    });
    await this.audit.record({ actorUserId: actor.userId, action: 'settlements.kyc_verified', targetType: 'Organization', targetId: orgId, result: 'SUCCESS' });
    await this.notifyKycOutcome(orgId, 'VERIFIED');
    return {
      id: linkedAccount.id,
      orgId: linkedAccount.orgId,
      orgName: org.name,
      razorpayAccountId: linkedAccount.razorpayAccountId,
      kycStatus: linkedAccount.kycStatus,
      payoutsEnabled: linkedAccount.payoutsEnabled,
      reserveHeldMinor: linkedAccount.reserveHeldMinor,
    };
  }

  /** Rejects an already-submitted KYC packet with a reason the Head sees on
   *  their Earnings page — the counterpart to verifyKyc() above. Also
   *  requires a real submission (same reasoning as verifyKyc): there's
   *  nothing to reject if the Head never submitted anything. */
  async rejectKyc(actor: Principal, orgId: string, reason: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) throw AppError.notFound('Institution not found.');
    const existing = await this.prisma.instituteLinkedAccount.findUnique({ where: { orgId } });
    if (!existing || !existing.kycSubmittedAt) {
      throw AppError.conflict('This institution has not submitted a KYC packet yet — nothing to reject.');
    }
    const linkedAccount = await this.prisma.instituteLinkedAccount.update({
      where: { id: existing.id },
      data: { kycStatus: 'REJECTED', payoutsEnabled: false, kycRejectionReason: reason },
    });
    await this.audit.record({ actorUserId: actor.userId, action: 'settlements.kyc_rejected', targetType: 'Organization', targetId: orgId, result: 'SUCCESS', after: { reason } });
    await this.notifyKycOutcome(orgId, 'REJECTED', reason);
    return {
      id: linkedAccount.id,
      orgId: linkedAccount.orgId,
      orgName: org.name,
      razorpayAccountId: linkedAccount.razorpayAccountId,
      kycStatus: linkedAccount.kycStatus,
      payoutsEnabled: linkedAccount.payoutsEnabled,
      reserveHeldMinor: linkedAccount.reserveHeldMinor,
    };
  }

  // Razorpay Route's linked-account (KYC) webhook lifecycle. Called from the
  // shared /webhooks/razorpay handler for account.* events — real, automatic
  // KYC sync instead of relying solely on Super Admin's manual "Verify KYC"
  // click above (which remains as a fallback/override).
  //
  // account.instantly_activated is the event name Razorpay actually sends for
  // accounts without full Route/Marketplace approval (the under_review /
  // needs_clarification / rejected / suspended lifecycle only appears once
  // Razorpay approves Route on the account) — functionally the same "fully
  // verified, payouts on" outcome as account.activated, so mapped the same.
  private static readonly ACCOUNT_EVENT_STATUS: Record<string, { kycStatus: 'PENDING' | 'VERIFIED' | 'REJECTED'; payoutsEnabled: boolean }> = {
    'account.activated': { kycStatus: 'VERIFIED', payoutsEnabled: true },
    'account.instantly_activated': { kycStatus: 'VERIFIED', payoutsEnabled: true },
    'account.under_review': { kycStatus: 'PENDING', payoutsEnabled: false },
    'account.activated_kyc_pending': { kycStatus: 'PENDING', payoutsEnabled: false },
    'account.needs_clarification': { kycStatus: 'PENDING', payoutsEnabled: false },
    'account.rejected': { kycStatus: 'REJECTED', payoutsEnabled: false },
    'account.suspended': { kycStatus: 'REJECTED', payoutsEnabled: false },
  };

  async handleAccountEvent(eventType: string, payload: { account?: { entity?: { id?: string } } }) {
    const mapped = SettlementsService.ACCOUNT_EVENT_STATUS[eventType];
    if (!mapped) {
      this.logger.warn(`Unhandled Razorpay account event: ${eventType}`);
      return;
    }
    const razorpayAccountId = payload.account?.entity?.id;
    if (!razorpayAccountId) return;

    const linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({ where: { razorpayAccountId } });
    if (!linkedAccount) {
      this.logger.warn(`Razorpay account event for unknown linked account: ${razorpayAccountId}`);
      return;
    }
    if (linkedAccount.kycStatus === mapped.kycStatus && linkedAccount.payoutsEnabled === mapped.payoutsEnabled) return;

    await this.prisma.instituteLinkedAccount.update({ where: { id: linkedAccount.id }, data: mapped });
    await this.audit.record({
      action: 'settlements.kyc_webhook',
      targetType: 'Organization',
      targetId: linkedAccount.orgId,
      result: 'SUCCESS',
      after: { eventType, ...mapped },
    });
    if (mapped.kycStatus === 'VERIFIED' || mapped.kycStatus === 'REJECTED') {
      await this.notifyKycOutcome(
        linkedAccount.orgId,
        mapped.kycStatus,
        mapped.kycStatus === 'REJECTED' ? 'Reported by Razorpay during account review.' : undefined,
      );
    }
  }

  /** Real Razorpay bank settlement for a Route linked account — the
   *  settlement.processed webhook. One settlement batches many transfers with
   *  no per-transfer breakdown in the payload (Razorpay only reports
   *  account-level totals), so this records the settlement itself rather than
   *  trying to reconcile it against individual Transfer rows. Upserted on
   *  razorpaySettlementId so a redelivered webhook is a safe no-op update,
   *  not a duplicate row or a crash. */
  async handleSettlementProcessed(
    razorpayAccountId: string | undefined,
    entity: { id?: string; amount?: number; fees?: number; tax?: number; utr?: string; status?: string; created_at?: number } | undefined,
  ) {
    if (!razorpayAccountId || !entity?.id) {
      this.logger.warn('settlement.processed webhook missing account id or settlement id — ignoring.');
      return;
    }

    const linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({ where: { razorpayAccountId } });
    if (!linkedAccount) {
      this.logger.warn(`settlement.processed for unknown linked account: ${razorpayAccountId}`);
      return;
    }

    const data = {
      linkedAccountId: linkedAccount.id,
      amountMinor: entity.amount ?? 0,
      feesMinor: entity.fees ?? 0,
      taxMinor: entity.tax ?? 0,
      utr: entity.utr ?? null,
      status: (entity.status === 'processed' ? 'PROCESSED' : 'FAILED') as 'PROCESSED' | 'FAILED',
      settledAt: entity.created_at ? new Date(entity.created_at * 1000) : new Date(),
    };

    const settlement = await this.prisma.settlement.upsert({
      where: { razorpaySettlementId: entity.id },
      create: { razorpaySettlementId: entity.id, ...data },
      update: data,
    });

    await this.audit.record({
      action: 'settlements.settlement_processed',
      targetType: 'Organization',
      targetId: linkedAccount.orgId,
      result: 'SUCCESS',
      after: { razorpaySettlementId: entity.id, amountMinor: data.amountMinor, utr: data.utr },
    });

    return settlement;
  }

  async superSummary() {
    // Demo institutions are excluded throughout this platform-wide summary —
    // a sales-demo's (if it even has one) linked payout account must never
    // contribute to real platform revenue/payable/reserve numbers. See
    // Organization.isDemo's doc comment.
    const transfers = await this.prisma.transfer.findMany({ where: { linkedAccount: { organization: { isDemo: false } } } });
    const processed = transfers.filter((t) => t.status === 'PROCESSED');
    const held = transfers.filter((t) => t.status === 'ON_HOLD');
    const grossMinor = transfers.reduce((sum, t) => sum + t.grossMinor, 0);
    const institutionPayableMinor = processed.reduce((sum, t) => sum + t.netMinor, 0);
    const platformRevenueMinor = processed.reduce((sum, t) => sum + t.platformFeeMinor, 0);
    const heldMinor = held.reduce((sum, t) => sum + t.netMinor, 0);
    const reserveHeldMinor = (await this.prisma.instituteLinkedAccount.aggregate({ _sum: { reserveHeldMinor: true }, where: { organization: { isDemo: false } } }))._sum.reserveHeldMinor ?? 0;

    const settlements = await this.prisma.settlement.findMany({
      where: { linkedAccount: { organization: { isDemo: false } } },
      include: { linkedAccount: { include: { organization: { select: { name: true } } } } },
      orderBy: { settledAt: 'desc' },
    });
    const bankSettledMinor = settlements.filter((s) => s.status === 'PROCESSED').reduce((sum, s) => sum + s.amountMinor, 0);
    const recentSettlements = settlements.slice(0, 50).map((s) => ({
      id: s.id,
      orgName: s.linkedAccount.organization.name,
      amountMinor: s.amountMinor,
      feesMinor: s.feesMinor,
      taxMinor: s.taxMinor,
      utr: s.utr,
      status: s.status,
      settledAt: s.settledAt.toISOString(),
    }));

    return { grossMinor, institutionPayableMinor, platformRevenueMinor, reserveHeldMinor, heldMinor, bankSettledMinor, recentSettlements };
  }

  async listTransfers(orgId?: string) {
    // A specific orgId is an authenticated institution's own view of its own
    // transfers (fine, even for a demo org) — the unscoped, cross-org branch
    // is Super Admin's platform-wide view and must exclude demo institutions,
    // same as superSummary() above.
    const rows = await this.prisma.transfer.findMany({
      where: orgId ? { linkedAccount: { orgId } } : { linkedAccount: { organization: { isDemo: false } } },
      include: { order: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((t) => ({
      id: t.id,
      orderId: t.orderId,
      productTitle: t.order.product.titleEn,
      audience: t.order.product.audience,
      grossMinor: t.grossMinor,
      gatewayFeeMinor: t.gatewayFeeMinor,
      platformFeeMinor: t.platformFeeMinor,
      reserveMinor: t.reserveMinor,
      netMinor: t.netMinor,
      status: t.status,
      createdAt: t.createdAt.toISOString(),
    }));
  }

  // ── Academic Head: their own institution only ──
  async institutionEarnings(principal: Principal) {
    if (!principal.orgId) throw AppError.permissionDenied('No institution assigned.');
    return this.institutionEarningsForOrg(principal.orgId);
  }

  /** Same computation as institutionEarnings above, keyed by an explicit
   *  orgId instead of the caller's own — backs Super Admin's read-only
   *  "View Institute" page (org.manage), which needs to look at ANY
   *  institution's earnings, not just its own. */
  async institutionEarningsForOrg(orgId: string) {
    const [linkedAccountRaw, transfers] = await Promise.all([
      this.prisma.instituteLinkedAccount.findUnique({ where: { orgId }, include: { organization: { select: { name: true } } } }),
      this.listTransfers(orgId),
    ]);

    const settlementsRaw = linkedAccountRaw
      ? await this.prisma.settlement.findMany({ where: { linkedAccountId: linkedAccountRaw.id }, orderBy: { settledAt: 'desc' } })
      : [];
    const bankSettledMinor = settlementsRaw.filter((s) => s.status === 'PROCESSED').reduce((sum, s) => sum + s.amountMinor, 0);
    const settlements = settlementsRaw.map((s) => ({
      id: s.id,
      orgName: linkedAccountRaw!.organization.name,
      amountMinor: s.amountMinor,
      feesMinor: s.feesMinor,
      taxMinor: s.taxMinor,
      utr: s.utr,
      status: s.status,
      settledAt: s.settledAt.toISOString(),
    }));

    const internal = transfers.filter((t) => t.audience === 'INSTITUTE');
    const external = transfers.filter((t) => t.audience === 'PUBLIC');
    const sum = (rows: typeof transfers, key: 'grossMinor' | 'platformFeeMinor' | 'gatewayFeeMinor' | 'reserveMinor') => rows.reduce((s, t) => s + t[key], 0);

    const linkedAccount = linkedAccountRaw
      ? {
          id: linkedAccountRaw.id,
          orgId: linkedAccountRaw.orgId,
          orgName: linkedAccountRaw.organization.name,
          razorpayAccountId: linkedAccountRaw.razorpayAccountId,
          kycStatus: linkedAccountRaw.kycStatus,
          payoutsEnabled: linkedAccountRaw.payoutsEnabled,
          reserveHeldMinor: linkedAccountRaw.reserveHeldMinor,
        }
      : null;

    return {
      internalGrossMinor: sum(internal, 'grossMinor'),
      externalGrossMinor: sum(external, 'grossMinor'),
      internalFeeMinor: sum(internal, 'platformFeeMinor'),
      externalFeeMinor: sum(external, 'platformFeeMinor'),
      gatewayFeeMinor: sum(transfers, 'gatewayFeeMinor'),
      reserveHeldMinor: linkedAccount?.reserveHeldMinor ?? 0,
      payableMinor: transfers.filter((t) => t.status === 'PROCESSED').reduce((s, t) => s + t.netMinor, 0),
      heldMinor: transfers.filter((t) => t.status === 'ON_HOLD').reduce((s, t) => s + t.netMinor, 0),
      bankSettledMinor,
      settlements,
      linkedAccount,
      transfers,
    };
  }

  private toKycSubmissionView(
    linkedAccount: {
      legalBusinessName: string | null;
      panEnc: string | null;
      gstin: string | null;
      addressLine1: string | null;
      addressLine2: string | null;
      addressCity: string | null;
      addressState: string | null;
      addressPincode: string | null;
      bankAccountNumberEnc: string | null;
      bankIfsc: string | null;
      beneficiaryName: string | null;
      kycSubmittedAt: Date | null;
      kycStatus: string;
      kycRejectionReason: string | null;
    },
    documents: { id: string; docType: string; originalFilename: string; uploadedAt: Date }[],
  ): KycSubmissionView {
    return {
      legalBusinessName: linkedAccount.legalBusinessName,
      panMasked: linkedAccount.panEnc ? maskPan(decryptField(linkedAccount.panEnc, this.env.FIELD_ENCRYPTION_KEY)) : null,
      gstin: linkedAccount.gstin,
      addressLine1: linkedAccount.addressLine1,
      addressLine2: linkedAccount.addressLine2,
      addressCity: linkedAccount.addressCity,
      addressState: linkedAccount.addressState,
      addressPincode: linkedAccount.addressPincode,
      bankAccountNumberMasked: linkedAccount.bankAccountNumberEnc
        ? maskBankAccount(decryptField(linkedAccount.bankAccountNumberEnc, this.env.FIELD_ENCRYPTION_KEY))
        : null,
      bankIfsc: linkedAccount.bankIfsc,
      beneficiaryName: linkedAccount.beneficiaryName,
      kycSubmittedAt: linkedAccount.kycSubmittedAt ? linkedAccount.kycSubmittedAt.toISOString() : null,
      kycStatus: linkedAccount.kycStatus,
      kycRejectionReason: linkedAccount.kycRejectionReason,
      documents: documents.map((d) => ({
        id: d.id,
        docType: d.docType as KycSubmissionView['documents'][number]['docType'],
        originalFilename: d.originalFilename,
        uploadedAt: d.uploadedAt.toISOString(),
      })),
    };
  }

  // ── Academic Head: self-service KYC submission ──
  async getMyKycSubmission(principal: Principal): Promise<KycSubmissionView | null> {
    if (!principal.orgId) throw AppError.permissionDenied('No institution assigned.');
    const linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({
      where: { orgId: principal.orgId },
      include: { kycDocuments: { orderBy: { uploadedAt: 'desc' } } },
    });
    if (!linkedAccount) return null;
    return this.toKycSubmissionView(linkedAccount, linkedAccount.kycDocuments);
  }

  /** The Head's self-service submission — collects the same structured fields
   *  Super Admin's manual "Verify KYC" used to require out-of-band, encrypts
   *  PAN/bank account at rest, and best-effort syncs them to Razorpay. Does
   *  NOT itself verify — Razorpay's real review (via the account.* webhook)
   *  or Super Admin's manual verify/reject still gates that; this only
   *  records that the Head has done their part. The one exception: a
   *  resubmission after a rejection clears kycStatus back to PENDING and
   *  drops the old rejection reason, since the corrected packet supersedes
   *  it and Super Admin should review it fresh, not under a stale REJECTED
   *  badge. Never downgrades an already-VERIFIED org — the UI hides this
   *  form once payouts are enabled, so that path isn't reachable normally. */
  async submitKyc(principal: Principal, dto: SubmitKyc): Promise<KycSubmissionView> {
    if (!principal.orgId) throw AppError.permissionDenied('No institution assigned.');
    const { linkedAccount } = await this.findOrCreateLinkedAccount(principal.orgId);

    const panEnc = encryptField(dto.pan, this.env.FIELD_ENCRYPTION_KEY);
    const bankAccountNumberEnc = encryptField(dto.bankAccountNumber, this.env.FIELD_ENCRYPTION_KEY);

    const updated = await this.prisma.instituteLinkedAccount.update({
      where: { id: linkedAccount.id },
      data: {
        legalBusinessName: dto.legalBusinessName,
        panEnc,
        gstin: dto.gstin || null,
        addressLine1: dto.addressLine1,
        addressLine2: dto.addressLine2 || null,
        addressCity: dto.addressCity,
        addressState: dto.addressState,
        addressPincode: dto.addressPincode,
        bankAccountNumberEnc,
        bankIfsc: dto.bankIfsc,
        beneficiaryName: dto.beneficiaryName,
        kycSubmittedAt: new Date(),
        kycSubmittedBy: principal.userId,
        ...(linkedAccount.kycStatus === 'REJECTED' ? { kycStatus: 'PENDING' as const, kycRejectionReason: null } : {}),
      },
      include: { kycDocuments: { orderBy: { uploadedAt: 'desc' } } },
    });

    const sync = updated.razorpayAccountId
      ? await this.razorpay.updateLinkedAccountKyc(updated.razorpayAccountId, {
          legalBusinessName: dto.legalBusinessName,
          pan: dto.pan,
          gstin: dto.gstin || undefined,
          addressLine1: dto.addressLine1,
          addressLine2: dto.addressLine2 || undefined,
          addressCity: dto.addressCity,
          addressState: dto.addressState,
          addressPincode: dto.addressPincode,
          bankAccountNumber: dto.bankAccountNumber,
          bankIfsc: dto.bankIfsc,
          beneficiaryName: dto.beneficiaryName,
        })
      : { synced: false, error: 'no_linked_account' };

    await this.audit.record({
      actorUserId: principal.userId,
      action: 'settlements.kyc_submitted',
      targetType: 'Organization',
      targetId: principal.orgId,
      result: 'SUCCESS',
      after: { legalBusinessName: dto.legalBusinessName, panLast4: dto.pan.slice(-4), razorpaySynced: sync.synced },
    });

    return this.toKycSubmissionView(updated, updated.kycDocuments);
  }

  /** No DB row yet — just mints a storage key + presigned PUT. The row is only
   *  created once confirmKycDocumentUpload() below proves the PUT succeeded,
   *  so an abandoned upload never shows up as if it were "uploaded". */
  async createKycDocumentUploadIntent(principal: Principal, dto: KycDocumentUploadIntent) {
    if (!principal.orgId) throw AppError.permissionDenied('No institution assigned.');
    const { linkedAccount } = await this.findOrCreateLinkedAccount(principal.orgId);

    const safeName = dto.fileName.replace(/[^\w.-]+/g, '_').slice(0, 120);
    const documentId = randomUUID();
    const storageKey = `kyc/${linkedAccount.id}/${documentId}/${safeName}`;
    const uploadUrl = await this.s3.presignPut(storageKey, dto.mimeType, dto.sizeBytes, 900);
    return { documentId, storageKey, uploadUrl, expiresInSeconds: 900 };
  }

  /** Records the document only after the client's PUT actually succeeded and
   *  a sealed copy of it passed the upload check. The key must be one that
   *  createKycDocumentUploadIntent issued to this institute for this document;
   *  otherwise a Head could file any object in the bucket as their own.
   *  Replaces (not accumulates) any prior document of the same type — a
   *  re-upload is meant to supersede the old one, not sit alongside it. */
  async confirmKycDocumentUpload(principal: Principal, dto: ConfirmKycDocumentUpload) {
    if (!principal.orgId) throw AppError.permissionDenied('No institution assigned.');
    const { linkedAccount } = await this.findOrCreateLinkedAccount(principal.orgId);

    const issuedPrefix = `kyc/${linkedAccount.id}/${dto.documentId}/`;
    const fileName = dto.storageKey.slice(issuedPrefix.length);
    if (!dto.storageKey.startsWith(issuedPrefix) || !/^[\w.-]+$/.test(fileName)) {
      throw AppError.permissionDenied('This file does not belong to your institution.');
    }
    // A new key every time: confirming again must not change a stored file.
    const storageKey = `kyc-files/${linkedAccount.id}/${dto.documentId}/${randomUUID()}/${fileName}`;
    const scan = await this.scanner.takeIn({
      from: dto.storageKey,
      to: storageKey,
      assetType: dto.mimeType === 'application/pdf' ? 'DOCUMENT' : 'IMAGE',
      mimeType: dto.mimeType,
      maxBytes: KYC_MAX_BYTES,
    });
    if (scan.verdict === 'INFECTED') {
      await this.audit.record({
        actorUserId: principal.userId,
        action: 'settlements.kyc_document_rejected',
        targetType: 'Organization',
        targetId: principal.orgId,
        result: 'FAILED',
        after: { docType: dto.docType, detail: scan.detail ?? null },
      });
      throw AppError.conflict('This file did not pass its check. Upload a JPG, PNG or PDF of up to 10 MB.');
    }

    const [, document] = await this.prisma.$transaction([
      this.prisma.instituteKycDocument.deleteMany({ where: { linkedAccountId: linkedAccount.id, docType: dto.docType } }),
      this.prisma.instituteKycDocument.create({
        data: {
          id: dto.documentId,
          linkedAccountId: linkedAccount.id,
          docType: dto.docType,
          storageKey,
          originalFilename: dto.originalFilename,
          mimeType: dto.mimeType,
          sizeBytes: scan.sizeBytes,
          uploadedBy: principal.userId,
        },
      }),
    ]);
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'settlements.kyc_document_uploaded',
      targetType: 'InstituteKycDocument',
      targetId: document.id,
      result: 'SUCCESS',
      after: { docType: dto.docType },
    });
    return { id: document.id };
  }

  // ── Super Admin: review a submitted KYC packet ──
  async getKycSubmissionForOrg(orgId: string): Promise<KycSubmissionView | null> {
    const linkedAccount = await this.prisma.instituteLinkedAccount.findUnique({
      where: { orgId },
      include: { kycDocuments: { orderBy: { uploadedAt: 'desc' } } },
    });
    if (!linkedAccount) return null;
    return this.toKycSubmissionView(linkedAccount, linkedAccount.kycDocuments);
  }

  /** Short-lived signed URL to view/download one submitted document. */
  async getKycDocumentDownloadUrl(documentId: string): Promise<string> {
    const doc = await this.prisma.instituteKycDocument.findUnique({ where: { id: documentId } });
    if (!doc) throw AppError.notFound('Document not found.');
    return this.s3.presignGet(doc.storageKey, 300);
  }
}
