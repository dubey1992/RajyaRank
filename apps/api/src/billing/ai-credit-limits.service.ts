import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { AiCreditLimitsView, AiCreditUserRole } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { unusualUseEmail, unusualUseText } from '../notifications/email-templates/ai-credits';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { AiCreditNoticesService } from './ai-credit-notices.service';
import { creditsOff, istDay, istMonth, monthRange, UNUSUAL_USE_DAYS, usedUnusually } from './ai-credit-notices.util';

const SWITCH = 'ai_credit_person_limits';
const SWEEP_MS = 5 * 60_000;
const DAY = 86_400_000;
const TOP_STUDENTS = 10;

export type LimitReached = 'off' | 'staff_limit' | 'batch_limit';
type Db = PrismaService | Prisma.TransactionClient;
type Row = { userId: string | null; batchId: string | null; monthlyLimit: number | null; offAt: Date | null; offReason: string | null };

/**
 * What an Academic Head set for one person or one batch (CL-03): a monthly
 * limit for a staff member or for a batch's students, and credits switched off
 * for one person. Also tells the Head about unusual use. A used credit that
 * came back never counts.
 */
@Injectable()
export class AiCreditLimitsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('AiCreditLimits');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly notifications: NotificationService,
    private readonly notices: AiCreditNoticesService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep().catch((e: Error) => this.logger.error(`Unusual use was not checked: ${e.message}`)), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Takes a credit with `take` unless a limit is reached. The limits stay
   *  locked until the credit is saved, so questions asked together can't pass
   *  a limit. Pass `batchId` for a student only: a batch's limit is for its
   *  students. */
  async within<T>(orgId: string, ledgerId: string, { userId, batchId }: { userId: string; batchId?: string | null }, take: (db: Db) => Promise<T>): Promise<T | { ok: false; reason: LimitReached }> {
    const where = { orgId, OR: [{ userId }, ...(batchId ? [{ batchId }] : [])] };
    if (!(await this.features.isOn(SWITCH, { orgId })) || !(await this.prisma.aiCreditLimit.count({ where }))) return take(this.prisma);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM ai_credit_limits WHERE org_id = ${orgId} AND (user_id = ${userId} OR batch_id = ${batchId ?? null}) ORDER BY id FOR UPDATE`;
      const rows = await tx.aiCreditLimit.findMany({ where });
      if (rows.some((r) => r.offAt)) return { ok: false as const, reason: 'off' as const };
      for (const { batchId: batch, monthlyLimit } of rows) {
        if (monthlyLimit === null) continue;
        const { _sum } = await tx.aiCreditTransaction.aggregate({ where: { ...this.spent(ledgerId), ...(batch ? { batchId: batch, role: 'STUDENT' } : { userId }) }, _sum: { amount: true } });
        if ((_sum.amount ?? 0) >= monthlyLimit) return { ok: false as const, reason: batch ? ('batch_limit' as const) : ('staff_limit' as const) };
      }
      return take(tx);
    });
  }

  private spent(ledgerId: string, now = new Date()) {
    return { ledgerId, kind: 'DEBIT' as const, refund: null, createdAt: monthRange(istMonth(now)) };
  }

  /** Tells a student, once, that their questions now come from their own plan.
   *  Never fails or holds up the question. */
  async tellStudent(orgId: string, userId: string, reason: LimitReached): Promise<void> {
    try {
      const row = reason === 'off' ? await this.prisma.aiCreditLimit.findUnique({ where: { orgId_userId: { orgId, userId } } }) : null;
      const period = row?.offAt?.toISOString() ?? istMonth(new Date());
      if (!(await this.claim([{ orgId, userId, kind: reason === 'off' ? 'OFF' : 'BATCH_LIMIT', period }])).length) return;
      await this.notifications.emit({
        userId, category: 'PAYMENT',
        ...(reason === 'off'
          ? { titleHi: 'संस्थान के AI क्रेडिट आपके लिए बंद हैं', titleEn: 'Your institute’s AI credits are off for you' }
          : { titleHi: 'आपके बैच की इस महीने की AI सीमा पूरी हो गई है', titleEn: 'Your batch has reached your institute’s AI limit for this month' }),
        bodyHi: 'RajyaRank AI ट्यूटर से आपके सवाल अब आपके अपने प्लान से गिने जाएँगे।',
        bodyEn: 'Your questions to RajyaRank AI Tutor now count towards your own plan.',
      });
    } catch (err) {
      this.logger.error(`Student was not told about an AI limit: ${(err as Error).message}`);
    }
  }

  /** The ones not sent before. Two API copies never both get the same one. */
  private claim(notices: Prisma.AiCreditPersonNoticeCreateManyInput[]) {
    return this.prisma.aiCreditPersonNotice.createManyAndReturn({ data: notices, skipDuplicates: true });
  }

  // ── Unusual use ──

  async sweep(now = new Date()): Promise<void> {
    const ledgers = await this.prisma.orgAiCreditLedger.findMany({ where: { organization: { isDemo: false, status: 'ACTIVE' } }, select: { id: true, orgId: true } });
    for (const { id, orgId } of ledgers) {
      if (!(await this.features.isOn(SWITCH, { orgId }))) continue;
      await this.checkInstitute(orgId, id, now).catch((e: Error) => this.logger.error(`Unusual use for institute ${orgId} was not checked: ${e.message}`));
    }
  }

  private async checkInstitute(orgId: string, ledgerId: string, now: Date) {
    const day = istDay(now);
    const from = new Date(Date.parse(`${day}T00:00:00+05:30`));
    const rule = { times: this.env.AI_UNUSUAL_USE_TIMES, min: this.env.AI_UNUSUAL_USE_MIN_CREDITS };
    const used = (createdAt: Prisma.DateTimeFilter, userId: Prisma.StringNullableFilter) =>
      this.prisma.aiCreditTransaction.groupBy({ by: ['userId'], where: { ledgerId, kind: 'DEBIT', refund: null, createdAt, userId }, _sum: { amount: true } });
    const today = (await used({ gte: from, lt: new Date(from.getTime() + DAY) }, { not: null })).filter((u) => (u._sum.amount ?? 0) >= rule.min);
    if (!today.length) return;
    const earlier = new Map((await used({ gte: new Date(from.getTime() - UNUSUAL_USE_DAYS * DAY), lt: from }, { in: today.map((u) => u.userId!) })).map((u) => [u.userId, u._sum.amount ?? 0]));
    const unusual = today
      .map((u) => ({ userId: u.userId!, credits: u._sum.amount ?? 0, before: earlier.get(u.userId) ?? 0 }))
      .filter((u) => usedUnusually(u.credits, u.before, rule));
    if (!unusual.length) return;
    const fresh = new Set((await this.claim(unusual.map(({ userId }) => ({ orgId, userId, kind: 'UNUSUAL_USE', period: day })))).map((n) => n.userId));
    if (!fresh.size) return;
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...fresh] } }, select: { id: true, displayName: true } })).map((u) => [u.id, u.displayName]));
    const facts = unusual
      .filter((u) => fresh.has(u.userId))
      .sort((a, b) => b.credits - a.credits)
      .map((u) => ({ name: names.get(u.userId) ?? null, credits: u.credits, average: Math.round(u.before / UNUSUAL_USE_DAYS) }));
    const [hi, en] = [unusualUseText(facts, 'hi'), unusualUseText(facts, 'en')];
    await this.notices.tellHeads(orgId, {
      titleHi: hi.title, titleEn: en.title, bodyHi: hi.body, bodyEn: en.body,
      email: (locale) => unusualUseEmail(facts, locale, this.notices.pageUrl(locale)),
    });
  }

  // ── The Academic Head's AI Credits page ──

  private async open(actor: Principal): Promise<string> {
    if (!actor.orgId) throw AppError.conflict('You are not linked to an institution.');
    await this.features.assertOn(SWITCH, actor);
    return actor.orgId;
  }

  async view(actor: Principal): Promise<AiCreditLimitsView> {
    const orgId = await this.open(actor);
    const ledger = await this.prisma.orgAiCreditLedger.findUnique({ where: { orgId }, select: { id: true } });
    const spent = this.spent(ledger?.id ?? '');
    const _sum = { amount: true } as const;
    const [rows, staff, batches, byPerson, byBatch] = await Promise.all([
      this.prisma.aiCreditLimit.findMany({ where: { orgId } }),
      this.prisma.user.findMany({ where: { orgId, kind: 'STAFF', status: 'ACTIVE', deletedAt: null }, select: { id: true, displayName: true, roles: { select: { role: { select: { key: true } } } } }, orderBy: { displayName: 'asc' } }),
      this.prisma.batch.findMany({ where: { orgId, deletedAt: null, isActive: true }, select: { id: true, nameHi: true, nameEn: true }, orderBy: { nameEn: 'asc' } }),
      this.prisma.aiCreditTransaction.groupBy({ by: ['userId', 'role'], where: { ...spent, userId: { not: null } }, _sum, orderBy: { _sum: { amount: 'desc' } } }),
      this.prisma.aiCreditTransaction.groupBy({ by: ['batchId'], where: { ...spent, batchId: { not: null }, role: 'STUDENT' }, _sum }),
    ]);
    const limitOf = new Map(rows.map((r) => [r.userId ?? r.batchId, r]));
    const usedBy = new Map<string | null, number>();
    for (const u of [...byPerson.map((p) => ({ id: p.userId, n: p._sum.amount })), ...byBatch.map((b) => ({ id: b.batchId, n: b._sum.amount }))]) usedBy.set(u.id, (usedBy.get(u.id) ?? 0) + (u.n ?? 0));
    const top = byPerson.filter((p) => p.role === 'STUDENT').slice(0, TOP_STUDENTS).map((p) => p.userId!);
    const students = await this.prisma.user.findMany({
      where: { orgId, kind: 'STUDENT', deletedAt: null, OR: [{ id: { in: top } }, { aiCreditLimits: { some: { orgId, offAt: { not: null } } } }] },
      select: { id: true, displayName: true },
    });
    const person = (id: string, name: string | null, role: AiCreditUserRole) => ({ userId: id, name, role, used: usedBy.get(id) ?? 0, monthlyLimit: limitOf.get(id)?.monthlyLimit ?? null, off: creditsOff(limitOf.get(id)) });
    const roleOf = (keys: string[]): AiCreditUserRole => (keys.includes('ACADEMIC_HEAD') ? 'ACADEMIC_HEAD' : keys.includes('TEACHER') ? 'TEACHER' : 'OTHER_STAFF');
    return {
      people: [
        ...staff.map((s) => person(s.id, s.displayName, roleOf(s.roles.map((r) => r.role.key)))),
        ...students.map((s) => person(s.id, s.displayName, 'STUDENT')).sort((a, b) => b.used - a.used),
      ],
      batches: batches.map((b) => ({ batchId: b.id, nameHi: b.nameHi, nameEn: b.nameEn, used: usedBy.get(b.id) ?? 0, monthlyLimit: limitOf.get(b.id)?.monthlyLimit ?? null })),
    };
  }

  async setStaffLimit(actor: Principal, userId: string, monthlyLimit: number | null) {
    const orgId = await this.open(actor);
    await this.personIn(orgId, userId, 'STAFF');
    await this.save(actor, orgId, { userId }, { monthlyLimit }, 'ai_credits.staff_limit_set', { monthlyLimit });
    return { monthlyLimit };
  }

  async setBatchLimit(actor: Principal, batchId: string, monthlyLimit: number | null) {
    const orgId = await this.open(actor);
    if (!(await this.prisma.batch.count({ where: { id: batchId, orgId, deletedAt: null } }))) throw AppError.notFound('Batch not found.');
    await this.save(actor, orgId, { batchId }, { monthlyLimit }, 'ai_credits.batch_limit_set', { monthlyLimit });
    return { monthlyLimit };
  }

  async switchOff(actor: Principal, userId: string, reason: string) {
    const orgId = await this.open(actor);
    if (userId === actor.userId) throw AppError.conflict('You can’t switch off your own AI credits.');
    await this.personIn(orgId, userId);
    const offAt = new Date();
    await this.save(actor, orgId, { userId }, { offAt, offReason: reason }, 'ai_credits.person_switched_off', { reason });
    return { off: { since: offAt.toISOString(), reason } };
  }

  async switchOn(actor: Principal, userId: string) {
    const orgId = await this.open(actor);
    await this.personIn(orgId, userId);
    await this.save(actor, orgId, { userId }, { offAt: null, offReason: null }, 'ai_credits.person_switched_on', {});
    return { off: null };
  }

  private async personIn(orgId: string, userId: string, kind?: 'STAFF') {
    if (!(await this.prisma.user.count({ where: { id: userId, orgId, kind, deletedAt: null } }))) throw AppError.notFound('Person not found.');
  }

  private async save(actor: Principal, orgId: string, who: { userId: string } | { batchId: string }, data: Partial<Pick<Row, 'monthlyLimit' | 'offAt' | 'offReason'>>, action: string, after: object) {
    const where = 'userId' in who ? { orgId_userId: { orgId, userId: who.userId } } : { orgId_batchId: { orgId, batchId: who.batchId } };
    await this.prisma.aiCreditLimit.upsert({ where, update: { ...data, updatedBy: actor.userId }, create: { orgId, ...who, ...data, updatedBy: actor.userId } });
    await this.audit.record({
      actorUserId: actor.userId, actorRole: 'ACADEMIC_HEAD', action, result: 'SUCCESS', after,
      ...('userId' in who ? { targetType: 'User', targetId: who.userId } : { targetType: 'Batch', targetId: who.batchId }),
    });
  }
}
