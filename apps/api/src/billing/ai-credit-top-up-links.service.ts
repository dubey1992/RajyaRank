import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { AiCreditAutoTopUpView, SetAutoTopUp } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { topUpLinkEmail, topUpLinkText, type TopUpLinkFacts } from '../notifications/email-templates/ai-credits';
import { NotificationService } from '../notifications/notification.service';
import { RazorpayService } from '../payments/razorpay.service';
import { PrismaService } from '../prisma/prisma.service';
import { alertThreshold, istMonth, monthRange, shouldSendLink } from './ai-credit-notices.util';

const SWEEP_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
const LINK_DAYS = 7;
/** Razorpay's smallest payment, in paise. */
const MIN_AMOUNT = 100;

const LINK_INCLUDE = { order: { include: { product: true } } } satisfies Prisma.AiCreditTopUpLinkInclude;

/**
 * Auto top-up (UF-06): when an institute that chose it is low on AI credits,
 * its Academic Head gets a Razorpay payment link for the pack they picked. It
 * never charges anything. Credits come only from the payment_link.paid webhook,
 * in PaymentsService. See docs/ai-credit-auto-top-up.md.
 */
@Injectable()
export class AiCreditTopUpLinksService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('AiCreditTopUpLinks');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureFlagsService,
    private readonly razorpay: RazorpayService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep().catch((e: Error) => this.logger.error(`AI credit top-up links did not run: ${e.message}`)), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep(now = new Date()): Promise<void> {
    const ledgers = await this.prisma.orgAiCreditLedger.findMany({ where: { autoTopUpEnabled: true, autoTopUpPackProductId: { not: null } }, select: { orgId: true } });
    for (const { orgId } of ledgers) await this.sendIfLow(orgId, now);
  }

  /** Never throws: one institute's problem must not stop the others. */
  private async sendIfLow(orgId: string, now: Date): Promise<void> {
    try {
      if (!this.razorpay.configured || !(await this.isOn({ orgId }))) return;
      const sent = await this.prisma.$transaction((tx) => this.prepare(tx, orgId, now), { timeout: 30_000 });
      if (!sent) return;
      const { url, headIds, facts } = sent;
      const [hi, en] = [topUpLinkText(facts, 'hi'), topUpLinkText(facts, 'en')];
      for (const userId of headIds) {
        await this.notifications.emit({
          userId, category: 'PAYMENT',
          titleHi: hi.title, titleEn: en.title, bodyHi: hi.body, bodyEn: en.body,
          email: (locale) => topUpLinkEmail(facts, locale, url),
        });
      }
    } catch (err) {
      this.logger.error(`AI credit top-up link for institute ${orgId} failed: ${(err as Error).message}`);
    }
  }

  /** Picks or makes the link to send, if one is due. Only one API copy at a
   *  time works on an institute, so there are never two links to pay. */
  private async prepare(tx: Prisma.TransactionClient, orgId: string, now: Date): Promise<{ url: string; headIds: string[]; facts: TopUpLinkFacts } | null> {
    const [lock] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext(${`ai-top-up:${orgId}`})) AS ok`;
    if (!lock?.ok) return null;
    const ledger = await tx.orgAiCreditLedger.findUnique({ where: { orgId }, include: { organization: { select: { name: true, isDemo: true, status: true } } } });
    if (!ledger?.autoTopUpEnabled || !ledger.autoTopUpPackProductId || ledger.organization.isDemo || ledger.organization.status !== 'ACTIVE') return null;

    const month = istMonth(now);
    const used = await tx.aiCreditTransaction.aggregate({ where: { ledgerId: ledger.id, kind: 'DEBIT', refund: null, createdAt: monthRange(month) }, _sum: { amount: true } });
    const reached = alertThreshold(ledger.balance, used._sum.amount ?? 0);
    if (!reached) return null;
    // A cancelled link (auto top-up turned off, or another pack chosen) doesn't count as sent.
    const last = await tx.aiCreditTopUpLink.findFirst({ where: { orgId, cancelledAt: null }, orderBy: { sentAt: 'desc' }, include: LINK_INCLUDE });
    const bought = last ? await tx.aiCreditTransaction.count({ where: { ledgerId: ledger.id, reason: 'top_up', createdAt: { gt: last.sentAt } } }) : 0;
    if (!shouldSendLink(reached, month, last, bought > 0)) return null;

    const pack = await tx.product.findFirst({ where: { id: ledger.autoTopUpPackProductId, kind: 'AI_CREDIT_PACK', active: true, priceMinor: { gte: MIN_AMOUNT } } });
    const heads = await tx.user.findMany({
      where: { orgId, kind: 'STAFF', status: 'ACTIVE', deletedAt: null, roles: { some: { role: { key: 'ACADEMIC_HEAD' } } } },
      select: { id: true, email: true, locale: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!pack?.aiCreditAmount || !heads[0]) return null;

    const facts = { orgName: ledger.organization.name, balance: ledger.balance, titleHi: pack.titleHi, titleEn: pack.titleEn, credits: pack.aiCreditAmount, amountMinor: pack.priceMinor };
    const headIds = heads.map((h) => h.id);
    const unpaid = last && last.order.status !== 'PAID' && last.expiresAt > now ? last : null;
    if (unpaid) {
      const same = unpaid.order.productId === pack.id && unpaid.order.amountMinor === pack.priceMinor && unpaid.credits === pack.aiCreditAmount;
      if (same && unpaid.expiresAt.getTime() - now.getTime() > DAY_MS) {
        await tx.aiCreditTopUpLink.update({ where: { id: unpaid.id }, data: { sentAt: now, threshold: reached } });
        return { url: unpaid.url, headIds, facts: { ...facts, expiresAt: unpaid.expiresAt } };
      }
      // Fails if it was just paid. Then no second link: the next check sees the credits.
      await this.razorpay.cancelPaymentLink(unpaid.providerLinkId);
      // Not tx: it stays cancelled even if making the next one fails.
      await this.prisma.aiCreditTopUpLink.update({ where: { id: unpaid.id }, data: { cancelledAt: now } });
    }

    const expiresAt = new Date(now.getTime() + LINK_DAYS * DAY_MS);
    const order = await tx.order.create({
      data: {
        userId: heads[0].id, productId: pack.id, amountMinor: pack.priceMinor, currency: pack.currency, status: 'PENDING',
        payments: { create: { status: 'CREATED', amountMinor: pack.priceMinor, currency: pack.currency } },
      },
    });
    const made = await this.razorpay.createPaymentLink({
      amountMinor: pack.priceMinor, currency: pack.currency, reference: order.id, description: `${pack.titleEn} (${pack.aiCreditAmount} credits)`,
      customer: { name: ledger.organization.name.slice(0, 50), ...(heads[0].email ? { email: heads[0].email } : {}) },
      expiresAt, returnUrl: `${this.env.ADMIN_PUBLIC_URL}/${heads[0].locale === 'en' ? 'en' : 'hi'}/admin/ai-credits`,
    });
    await tx.aiCreditTopUpLink.create({ data: { orgId, orderId: order.id, providerLinkId: made.id, url: made.url, credits: pack.aiCreditAmount, threshold: reached, sentAt: now, expiresAt } });
    return { url: made.url, headIds, facts: { ...facts, expiresAt } };
  }

  // ── The Academic Head's AI Credits page ──

  private async isOn(viewer: Parameters<FeatureFlagsService['isOn']>[1]) {
    return (await this.features.isOn('ai_credit_auto_top_up', viewer)) && (await this.features.isOn('ai_credit_top_ups', viewer));
  }

  private async openLink(orgId: string) {
    return this.prisma.aiCreditTopUpLink.findFirst({
      where: { orgId, cancelledAt: null, expiresAt: { gt: new Date() }, order: { status: { not: 'PAID' } } },
      orderBy: { sentAt: 'desc' },
      include: LINK_INCLUDE,
    });
  }

  async view(actor: Principal, orgId: string): Promise<AiCreditAutoTopUpView> {
    await this.features.assertOn('ai_credit_auto_top_up', actor);
    return this.read(orgId);
  }

  private async read(orgId: string): Promise<AiCreditAutoTopUpView> {
    const [ledger, link] = await Promise.all([this.prisma.orgAiCreditLedger.findUnique({ where: { orgId } }), this.openLink(orgId)]);
    const packId = ledger?.autoTopUpPackProductId;
    const pack = packId ? await this.prisma.product.findFirst({ where: { id: packId, kind: 'AI_CREDIT_PACK', active: true }, select: { id: true } }) : null;
    return {
      enabled: ledger?.autoTopUpEnabled ?? false,
      packProductId: pack?.id ?? null,
      link: link && {
        url: link.url, titleHi: link.order.product.titleHi, titleEn: link.order.product.titleEn, credits: link.credits,
        amountMinor: link.order.amountMinor, sentAt: link.sentAt.toISOString(), expiresAt: link.expiresAt.toISOString(),
      },
    };
  }

  /** Turned on while already low, the link goes out at once. */
  async save(actor: Principal, orgId: string, { enabled, packProductId }: SetAutoTopUp): Promise<AiCreditAutoTopUpView> {
    if (enabled) {
      // Turning it off always works.
      await this.features.assertOn('ai_credit_top_ups', actor);
      await this.features.assertOn('ai_credit_auto_top_up', actor);
      const pack = await this.prisma.product.count({ where: { id: packProductId!, kind: 'AI_CREDIT_PACK', active: true, priceMinor: { gte: MIN_AMOUNT }, aiCreditAmount: { gt: 0 } } });
      if (!pack) throw AppError.notFound('Top-up pack not found or inactive.');
    }
    const data = { autoTopUpEnabled: enabled, autoTopUpPackProductId: enabled ? packProductId : null };
    await this.prisma.orgAiCreditLedger.upsert({ where: { orgId }, update: data, create: { orgId, ...data } });
    await this.audit.record({ actorUserId: actor.userId, action: 'ai_credits.auto_top_up_set', targetType: 'Organization', targetId: orgId, result: 'SUCCESS', after: { enabled, packProductId } });

    const link = await this.openLink(orgId);
    if (link && (!enabled || link.order.productId !== packProductId)) await this.cancel(link);
    if (enabled) await this.sendIfLow(orgId, new Date());
    return this.read(orgId);
  }

  /** If Razorpay can't, the link runs out on its own, and credits still come if it is paid. */
  private async cancel(link: { id: string; providerLinkId: string }) {
    try {
      await this.razorpay.cancelPaymentLink(link.providerLinkId);
      await this.prisma.aiCreditTopUpLink.update({ where: { id: link.id }, data: { cancelledAt: new Date() } });
    } catch (err) {
      this.logger.warn(`AI credit top-up link ${link.id} was not cancelled: ${(err as Error).message}`);
    }
  }
}
