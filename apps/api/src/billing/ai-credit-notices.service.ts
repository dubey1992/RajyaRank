import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { AiCreditFeature, AiCreditNoticesView, AiCreditStatementDetails } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { renderAiCreditStatementPdf } from '../common/pdf/ai-credit-statement.pdf';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { creditAlertEmail, creditAlertText, creditStatementEmail, creditStatementText } from '../notifications/email-templates/ai-credits';
import { NotificationService, type EmitInput } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { featureOf } from './ai-credit-activity.service';
import { alertThreshold, istMonth, monthBefore, monthRange } from './ai-credit-notices.util';

const SWEEP_MS = 5 * 60_000;
/** A question asked just before midnight can still fail and give its credit
 *  back, so last month is added up an hour into the new one. */
const SETTLE_MS = 60 * 60_000;

interface Institute {
  orgId: string;
  name: string;
  ledgerId: string;
  balance: number;
}

/**
 * Warns an institute's Academic Head when AI credits are low or used up, and
 * sends a statement of each month (UF-06). Runs on a timer, apart from the
 * chat, so nothing here can slow or fail a question. Every notice first writes
 * a unique row, so only one API copy sends it.
 */
@Injectable()
export class AiCreditNoticesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('AiCreditNotices');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureFlagsService,
    private readonly notifications: NotificationService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep().catch((e: Error) => this.logger.error(`AI credit notices did not run: ${e.message}`)), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep(now = new Date()): Promise<void> {
    const ledgers = await this.prisma.orgAiCreditLedger.findMany({
      where: { organization: { isDemo: false, status: 'ACTIVE' } },
      select: { id: true, orgId: true, balance: true, organization: { select: { name: true } } },
    });
    const institutes: Institute[] = [];
    for (const { id, orgId, balance, organization } of ledgers) {
      if (await this.features.isOn('ai_credit_notices', { orgId })) institutes.push({ orgId, name: organization.name, ledgerId: id, balance });
    }
    if (!institutes.length) return;
    await this.sendAlerts(institutes, istMonth(now));
    if (now.getTime() >= monthRange(istMonth(now)).gte.getTime() + SETTLE_MS) await this.sendStatements(institutes, monthBefore(istMonth(now)));
  }

  private async sendAlerts(institutes: Institute[], month: string) {
    const [used, sent] = await Promise.all([
      this.prisma.aiCreditTransaction.groupBy({
        by: ['ledgerId'],
        where: { ledgerId: { in: institutes.map((i) => i.ledgerId) }, kind: 'DEBIT', refund: null, createdAt: monthRange(month) },
        _sum: { amount: true },
      }),
      this.prisma.aiCreditAlert.findMany({ where: { month }, select: { orgId: true, threshold: true } }),
    ]);
    const usedBy = new Map(used.map((u) => [u.ledgerId, u._sum.amount ?? 0]));
    const done = new Set(sent.map((a) => `${a.orgId} ${a.threshold}`));
    for (const { orgId, name, ledgerId, balance } of institutes) {
      const usedNow = usedBy.get(ledgerId) ?? 0;
      const threshold = alertThreshold(balance, usedNow);
      if (!threshold || done.has(`${orgId} ${threshold}`)) continue;
      await this.one(orgId, async () => {
        const { count } = await this.prisma.aiCreditAlert.createMany({ data: [{ orgId, month, threshold }], skipDuplicates: true });
        if (!count) return;
        const facts = { orgName: name, balance, percentUsed: Math.floor((usedNow * 100) / (usedNow + balance)) };
        const [hi, en] = [creditAlertText(facts, 'hi'), creditAlertText(facts, 'en')];
        await this.tellHeads(orgId, {
          titleHi: hi.title, titleEn: en.title, bodyHi: hi.body, bodyEn: en.body,
          email: (locale) => creditAlertEmail(facts, locale, this.pageUrl(locale)),
        });
      });
    }
  }

  private async sendStatements(institutes: Institute[], month: string) {
    const made = new Set((await this.prisma.aiCreditStatement.findMany({ where: { month }, select: { orgId: true } })).map((s) => s.orgId));
    for (const { orgId, name, ledgerId } of institutes) {
      if (made.has(orgId)) continue;
      await this.one(orgId, async () => {
        const totals = await this.totals(ledgerId, month);
        if (!totals) return;
        const { details, ...numbers } = totals;
        const { count } = await this.prisma.aiCreditStatement.createMany({
          data: [{ orgId, month, ...numbers, details: details as unknown as Prisma.InputJsonValue }],
          skipDuplicates: true,
        });
        if (!count) return;
        const facts = { orgName: name, month, ...totals };
        const [hi, en] = [creditStatementText(facts, 'hi'), creditStatementText(facts, 'en')];
        await this.tellHeads(orgId, {
          titleHi: hi.title, titleEn: en.title, bodyHi: hi.body, bodyEn: en.body,
          email: (locale) => creditStatementEmail(facts, locale, `${this.pageUrl(locale)}#statements`),
        });
      });
    }
  }

  /** One month added up from the log of credits. null: this institute had no
   *  credits in the month and used none. */
  private async totals(ledgerId: string, month: string) {
    const range = monthRange(month);
    // A used credit that came back is left out together with its refund.
    const added = { ledgerId, kind: 'CREDIT', refundOfId: null } as const;
    const spent = { ledgerId, kind: 'DEBIT', refund: null } as const;
    const _sum = { amount: true } as const;
    const table = this.prisma.aiCreditTransaction;
    const [addedBefore, spentBefore, credits, actions, batches] = await Promise.all([
      table.aggregate({ where: { ...added, createdAt: { lt: range.gte } }, _sum }),
      table.aggregate({ where: { ...spent, createdAt: { lt: range.gte } }, _sum }),
      table.groupBy({ by: ['reason'], where: { ...added, createdAt: range }, _sum }),
      table.groupBy({ by: ['action'], where: { ...spent, createdAt: range }, _sum }),
      table.groupBy({ by: ['batchId'], where: { ...spent, createdAt: range }, _sum }),
    ]);
    const opening = (addedBefore._sum.amount ?? 0) - (spentBefore._sum.amount ?? 0);
    if (!opening && !credits.length && !actions.length) return null;

    const sum = (rows: { _sum: { amount: number | null } }[]) => rows.reduce((n, r) => n + (r._sum.amount ?? 0), 0);
    const granted = sum(credits.filter((c) => c.reason === 'monthly_allotment'));
    const toppedUp = sum(credits.filter((c) => c.reason === 'top_up'));
    const otherAdded = sum(credits) - granted - toppedUp;
    const used = sum(actions);
    const byFeature = new Map<AiCreditFeature, number>();
    for (const a of actions) byFeature.set(featureOf(a.action), (byFeature.get(featureOf(a.action)) ?? 0) + (a._sum.amount ?? 0));
    const names = new Map(
      (await this.prisma.batch.findMany({ where: { id: { in: batches.flatMap((b) => b.batchId ?? []) } }, select: { id: true, nameHi: true, nameEn: true } })).map((b) => [b.id, b]),
    );
    const most = (a: { credits: number }, b: { credits: number }) => b.credits - a.credits;
    const details: AiCreditStatementDetails = {
      byFeature: [...byFeature].map(([feature, n]) => ({ feature, credits: n })).sort(most),
      byBatch: batches
        .map(({ batchId, _sum: s }) => ({
          batchId,
          nameHi: batchId ? names.get(batchId)?.nameHi || names.get(batchId)?.nameEn || batchId : 'बिना बैच',
          nameEn: batchId ? names.get(batchId)?.nameEn || names.get(batchId)?.nameHi || batchId : 'No batch',
          credits: s.amount ?? 0,
        }))
        .sort(most),
    };
    return { opening, granted, toppedUp, otherAdded, used, closing: opening + granted + toppedUp + otherAdded - used, details };
  }

  private pageUrl(locale: 'hi' | 'en') {
    return `${this.env.ADMIN_PUBLIC_URL}/${locale}/admin/ai-credits`;
  }

  /** PAYMENT can't be muted: an institute must not miss running out. */
  private async tellHeads(orgId: string, message: Omit<EmitInput, 'userId' | 'category'>) {
    const heads = await this.prisma.user.findMany({
      where: { orgId, kind: 'STAFF', status: 'ACTIVE', deletedAt: null, roles: { some: { role: { key: 'ACADEMIC_HEAD' } } } },
      select: { id: true },
    });
    for (const { id } of heads) await this.one(orgId, async () => void (await this.notifications.emit({ ...message, userId: id, category: 'PAYMENT' })));
  }

  /** One institute's problem must not stop the others. */
  private async one(orgId: string, work: () => Promise<void>) {
    try {
      await work();
    } catch (err) {
      this.logger.error(`AI credit notice for institute ${orgId} failed: ${(err as Error).message}`);
    }
  }

  // ── The Academic Head's AI Credits page ──

  private async open(actor: Principal): Promise<string> {
    if (!actor.orgId) throw AppError.conflict('You are not linked to an institution.');
    await this.features.assertOn('ai_credit_notices', actor);
    return actor.orgId;
  }

  async view(actor: Principal): Promise<AiCreditNoticesView> {
    const orgId = await this.open(actor);
    const [alert, statements] = await Promise.all([
      this.prisma.aiCreditAlert.findFirst({ where: { orgId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.aiCreditStatement.findMany({ where: { orgId }, orderBy: { month: 'desc' }, select: { id: true, month: true, opening: true, granted: true, toppedUp: true, otherAdded: true, used: true, closing: true, createdAt: true } }),
    ]);
    return {
      lastAlert: alert && { threshold: alert.threshold, sentAt: alert.createdAt.toISOString() },
      statements: statements.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })),
    };
  }

  async pdf(actor: Principal, id: string, locale: 'hi' | 'en'): Promise<{ month: string; file: Buffer }> {
    const orgId = await this.open(actor);
    const row = await this.prisma.aiCreditStatement.findFirst({ where: { id, orgId }, include: { organization: { select: { name: true } } } });
    if (!row) throw AppError.notFound('Statement not found.');
    const file = await renderAiCreditStatementPdf({ ...row, orgName: row.organization.name, details: row.details as unknown as AiCreditStatementDetails }, locale);
    return { month: row.month, file };
  }
}
