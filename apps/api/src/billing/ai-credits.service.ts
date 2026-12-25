import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { AiCreditUserRole, UpsertAiCreditPack } from '@rajyarank/contracts';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';

function staffRole(principal: Pick<Principal, 'roleKeys'>): AiCreditUserRole {
  if (principal.roleKeys.includes('ACADEMIC_HEAD')) return 'ACADEMIC_HEAD';
  return principal.roleKeys.includes('TEACHER') ? 'TEACHER' : 'OTHER_STAFF';
}

/**
 * Institute AI-credits ledger (Phase 11) — the staff-assistant-side
 * counterpart to the student tutor's AgentQuotaService, but Postgres-backed
 * (not a Redis counter) since this needs a real, auditable balance and the
 * Inst-AI-Credits page's usage-by-action/usage-by-batch breakdowns, not
 * just a rate limit. One AI credit = one STAFF_ASSISTANT chat turn, flat —
 * confirmed with the user, not weighted by which tool the turn calls.
 */
@Injectable()
export class AiCreditsService {
  private readonly logger = new Logger('AiCredits');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async getOrCreateLedger(orgId: string) {
    const existing = await this.prisma.orgAiCreditLedger.findUnique({ where: { orgId } });
    if (existing) return existing;
    return this.prisma.orgAiCreditLedger.create({ data: { orgId } });
  }

  /** The Inst-AI-Credits page's top-up catalog — actual purchase goes
   *  through PaymentsService.createTopUpOrder (payments/ai-credit-topup.
   *  controller.ts), which this service deliberately has no dependency on:
   *  PaymentsModule already imports BillingModule, so the reverse import
   *  would be circular. */
  listTopUpPacks() {
    return this.prisma.product.findMany({ where: { kind: 'AI_CREDIT_PACK', active: true }, orderBy: { priceMinor: 'asc' } });
  }

  async getBalance(orgId: string) {
    const ledger = await this.getOrCreateLedger(orgId);
    return {
      balance: ledger.balance,
      autoTopUpEnabled: ledger.autoTopUpEnabled,
      assistantPaused: ledger.assistantPaused,
      studentDailyTutorLimit: ledger.studentDailyTutorLimit,
    };
  }

  /** Inst-AI-Credits page's usage-by-action/usage-by-batch breakdowns —
   *  aggregated from the append-only transaction log, not a separately
   *  maintained counter, so it can never drift from the balance itself. */
  async getUsageBreakdown(orgId: string, sinceDays = 30) {
    const ledger = await this.getOrCreateLedger(orgId);
    const since = new Date(Date.now() - sinceDays * 86400 * 1000);
    const debits = await this.prisma.aiCreditTransaction.findMany({
      where: { ledgerId: ledger.id, kind: 'DEBIT', createdAt: { gte: since }, refund: null },
      select: { amount: true, action: true, batchId: true },
    });
    const byAction = new Map<string, number>();
    const byBatch = new Map<string, number>();
    for (const d of debits) {
      const actionKey = d.action ?? 'unspecified';
      byAction.set(actionKey, (byAction.get(actionKey) ?? 0) + d.amount);
      if (d.batchId) byBatch.set(d.batchId, (byBatch.get(d.batchId) ?? 0) + d.amount);
    }
    const batchIds = [...byBatch.keys()];
    const batches = batchIds.length ? await this.prisma.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, nameHi: true, nameEn: true } }) : [];
    const batchById = new Map(batches.map((b) => [b.id, b]));
    return {
      balance: ledger.balance,
      byAction: [...byAction.entries()].map(([action, amount]) => ({ action, amount })),
      byBatch: [...byBatch.entries()].map(([batchId, amount]) => ({
        batchId,
        nameHi: batchById.get(batchId)?.nameHi ?? batchId,
        nameEn: batchById.get(batchId)?.nameEn ?? batchId,
        amount,
      })),
    };
  }

  /** AT-02 — read-only settings AgentService.chat needs before an
   *  institute-paid STUDENT_TUTOR turn: whether the assistant is paused, and
   *  the Academic Head's own per-student daily cap (checked separately from
   *  the ledger balance, via AgentQuotaService.consumeOrgStudentDaily). */
  async getStudentTutorSettings(orgId: string): Promise<{ assistantPaused: boolean; studentDailyLimit: number }> {
    const ledger = await this.getOrCreateLedger(orgId);
    return { assistantPaused: ledger.assistantPaused, studentDailyLimit: ledger.studentDailyTutorLimit };
  }

  /** Called before a STAFF_ASSISTANT turn starts — mirrors
   *  AgentQuotaService.consume's pre-paid gate (same reason: the hard cap
   *  must hold under concurrent requests, so the check-and-decrement has to
   *  be one atomic statement, not a separate read then write). On success,
   *  returns the new transaction's id so AgentService can annotate it with
   *  the real action/batchId once the turn's tool call (if any) is known —
   *  the same create-pending-then-update-after idiom AgentToolCall itself
   *  already uses a few lines away in AgentService.chat. `paused` is
   *  reported separately from `exhausted` so the caller can give the staff
   *  member a distinct, actionable message for each. */
  async debitOneForTurn(orgId: string, staff: Pick<Principal, 'userId' | 'roleKeys'>, chatId: string): Promise<{ ok: true; transactionId: string } | { ok: false; reason: 'paused' | 'exhausted' }> {
    const ledger = await this.getOrCreateLedger(orgId);
    if (ledger.assistantPaused) return { ok: false, reason: 'paused' };
    const updated = await this.prisma.orgAiCreditLedger.updateMany({
      where: { id: ledger.id, balance: { gte: 1 } },
      data: { balance: { decrement: 1 } },
    });
    if (updated.count === 0) return { ok: false, reason: 'exhausted' };
    const tx = await this.prisma.aiCreditTransaction.create({
      data: { ledgerId: ledger.id, kind: 'DEBIT', amount: 1, reason: 'staff_assistant_turn', userId: staff.userId, role: staffRole(staff), chatId },
    });
    return { ok: true, transactionId: tx.id };
  }

  /** AT-02 — the STUDENT_TUTOR counterpart to debitOneForTurn: same atomic
   *  conditional decrement (safe under concurrent turns), but the
   *  action/batchId are known upfront (the caller IS the student, so their
   *  own active batch membership resolves immediately) rather than needing
   *  the create-pending-then-annotate-after idiom the staff-assistant path
   *  uses once its tool call's target student becomes known. */
  async debitOneForStudentTurn(orgId: string, studentId: string, chatId: string | null): Promise<{ ok: true; transactionId: string } | { ok: false; reason: 'paused' | 'exhausted' }> {
    const ledger = await this.getOrCreateLedger(orgId);
    if (ledger.assistantPaused) return { ok: false, reason: 'paused' };
    const updated = await this.prisma.orgAiCreditLedger.updateMany({
      where: { id: ledger.id, balance: { gte: 1 } },
      data: { balance: { decrement: 1 } },
    });
    if (updated.count === 0) return { ok: false, reason: 'exhausted' };
    const membership = await this.prisma.batchMembership.findFirst({ where: { studentId, status: 'ACTIVE' }, select: { batchId: true } });
    const tx = await this.prisma.aiCreditTransaction.create({
      data: {
        ledgerId: ledger.id,
        kind: 'DEBIT',
        amount: 1,
        reason: 'student_tutor_turn',
        action: 'student_tutor',
        batchId: membership?.batchId ?? null,
        userId: studentId,
        role: 'STUDENT',
        chatId,
      },
    });
    return { ok: true, transactionId: tx.id };
  }

  async setStudentDailyLimit(actor: Principal, orgId: string, limit: number) {
    const ledger = await this.getOrCreateLedger(orgId);
    const updated = await this.prisma.orgAiCreditLedger.update({ where: { id: ledger.id }, data: { studentDailyTutorLimit: limit } });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'ai_credits.student_daily_limit_set',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      after: { limit },
    });
    return updated;
  }

  /** What the turn turned out to be about. Never fails the turn: by now the
   *  person has their answer. */
  async annotateTransaction(transactionId: string, meta: { action?: string | null; batchId?: string | null; topicId?: string | null }) {
    if (!meta.action && !meta.batchId && !meta.topicId) return;
    try {
      await this.prisma.aiCreditTransaction.update({ where: { id: transactionId }, data: meta });
    } catch (err) {
      this.logger.warn(`Could not add details to AI-credit transaction ${transactionId}: ${(err as Error).name}`);
    }
  }

  /** Gives back the credit of a turn that failed before it was answered
   *  (CL-01). The unique refundOfId makes a second call do nothing. Never
   *  throws, so the caller can report the failure that caused it. */
  async refundFailedTurn(debitId: string): Promise<void> {
    try {
      const debit = await this.prisma.aiCreditTransaction.findUnique({ where: { id: debitId } });
      if (debit?.kind !== 'DEBIT') return;
      const { ledgerId, amount, action, batchId, userId, role, chatId } = debit;
      await this.prisma.$transaction([
        this.prisma.aiCreditTransaction.create({
          data: { ledgerId, kind: 'CREDIT', amount, reason: 'failed_turn_refund', action, batchId, userId, role, chatId, refundOfId: debit.id },
        }),
        this.prisma.orgAiCreditLedger.update({ where: { id: ledgerId }, data: { balance: { increment: amount } } }),
      ]);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return;
      this.logger.error(`AI credit ${debitId} was not refunded after a failed turn: ${(err as Error).name}`);
    }
  }

  async creditFromTopUp(orgId: string, amount: number) {
    const ledger = await this.getOrCreateLedger(orgId);
    await this.prisma.$transaction([
      this.prisma.orgAiCreditLedger.update({ where: { id: ledger.id }, data: { balance: { increment: amount } } }),
      this.prisma.aiCreditTransaction.create({ data: { ledgerId: ledger.id, kind: 'CREDIT', amount, reason: 'top_up' } }),
    ]);
  }

  /** Called once near the start of each UTC calendar month by the worker
   *  sweep — grants every active-subscription org its plan's
   *  aiCreditsMonthly. Idempotent per org per calendar month: a monthly
   *  CREDIT transaction already logged this month means the sweep already
   *  ran for this org, so re-running the sweep (e.g. after a worker restart)
   *  can't double-grant. */
  async grantMonthlyAllotment(orgId: string, amount: number) {
    if (amount <= 0) return;
    const ledger = await this.getOrCreateLedger(orgId);
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const already = await this.prisma.aiCreditTransaction.findFirst({
      where: { ledgerId: ledger.id, reason: 'monthly_allotment', createdAt: { gte: monthStart } },
    });
    if (already) return;
    await this.prisma.$transaction([
      this.prisma.orgAiCreditLedger.update({ where: { id: ledger.id }, data: { balance: { increment: amount } } }),
      this.prisma.aiCreditTransaction.create({ data: { ledgerId: ledger.id, kind: 'CREDIT', amount, reason: 'monthly_allotment' } }),
    ]);
  }

  async setAutoTopUp(actor: Principal, orgId: string, enabled: boolean, packProductId: string | null) {
    const ledger = await this.getOrCreateLedger(orgId);
    const updated = await this.prisma.orgAiCreditLedger.update({
      where: { id: ledger.id },
      data: { autoTopUpEnabled: enabled, autoTopUpPackProductId: enabled ? packProductId : null },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'ai_credits.auto_top_up_set',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      after: { enabled, packProductId },
    });
    return updated;
  }

  async setPaused(actor: Principal, orgId: string, paused: boolean) {
    const ledger = await this.getOrCreateLedger(orgId);
    const updated = await this.prisma.orgAiCreditLedger.update({ where: { id: ledger.id }, data: { assistantPaused: paused } });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'ai_credits.assistant_paused_set',
      targetType: 'Organization',
      targetId: orgId,
      result: 'SUCCESS',
      after: { paused },
    });
    return updated;
  }

  /** Best-effort notice, NOT a real silent charge — called by AgentService
   *  right after a debit comes back `exhausted` with autoTopUpEnabled on.
   *  Actually charging a saved card with no customer present at checkout
   *  needs Razorpay's recurring-charge-on-token flow, which nothing in this
   *  codebase integrates yet (every existing saved-card use is still
   *  customer-initiated at Checkout, per razorpay.service.ts) — building that
   *  unreviewed here would be the highest-risk part of this feature, so this
   *  intentionally only logs for now. The admin AI-credits page's top-up
   *  buttons are the real, working purchase path in the meantime. */
  async triggerAutoTopUpIfNeeded(orgId: string) {
    const ledger = await this.getOrCreateLedger(orgId);
    if (!ledger.autoTopUpEnabled || !ledger.autoTopUpPackProductId || ledger.balance > 0) return;
    this.logger.warn(`Org ${orgId} AI-credit balance exhausted with auto-top-up enabled — no automatic charge was made (not yet implemented); an admin must top up manually from AI Credits.`);
  }

  // ── Super Admin: top-up pack catalog (Manage Plans → AI Credits tab) ──
  // Previously only settable via prisma/seed.ts's seedAiCreditPacks(); these
  // Product rows (kind AI_CREDIT_PACK) are the same ones listTopUpPacks()
  // above shows an Academic Head, just without the active:true filter.

  adminListPacks() {
    return this.prisma.product.findMany({ where: { kind: 'AI_CREDIT_PACK' }, orderBy: { priceMinor: 'asc' } });
  }

  async adminCreatePack(actor: Principal, dto: UpsertAiCreditPack) {
    const pack = await this.prisma.product.create({ data: { kind: 'AI_CREDIT_PACK', ...dto } });
    await this.audit.record({ actorUserId: actor.userId, action: 'ai_credits.pack_created', targetType: 'Product', targetId: pack.id, result: 'SUCCESS', after: dto });
    return pack;
  }

  async adminUpdatePack(actor: Principal, id: string, dto: Partial<UpsertAiCreditPack>) {
    const pack = await this.prisma.product.findFirst({ where: { id, kind: 'AI_CREDIT_PACK' } });
    if (!pack) throw AppError.notFound('Top-up pack not found.');
    const updated = await this.prisma.product.update({ where: { id }, data: dto });
    await this.audit.record({ actorUserId: actor.userId, action: 'ai_credits.pack_updated', targetType: 'Product', targetId: id, result: 'SUCCESS', after: dto });
    return updated;
  }

  // ── Super Admin: platform-wide transaction ledger (same screen) ──
  // Every org's CREDIT/DEBIT history, not just the calling org's own — the
  // org-scoped equivalent an Academic Head sees is getUsageBreakdown above.
  async adminListTransactions(orgId?: string) {
    const transactions = await this.prisma.aiCreditTransaction.findMany({
      where: orgId ? { ledger: { orgId } } : {},
      include: { ledger: { select: { orgId: true, organization: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const userIds = [...new Set(transactions.flatMap((t) => t.userId ?? []))];
    const users = userIds.length ? await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } }) : [];
    const nameById = new Map(users.map((u) => [u.id, u.displayName]));
    return transactions.map((t) => ({
      id: t.id,
      orgId: t.ledger.orgId,
      orgName: t.ledger.organization.name,
      kind: t.kind,
      amount: t.amount,
      reason: t.reason,
      action: t.action,
      batchId: t.batchId,
      createdAt: t.createdAt.toISOString(),
      role: t.role as AiCreditUserRole | null,
      userName: (t.userId && nameById.get(t.userId)) || null,
    }));
  }
}
