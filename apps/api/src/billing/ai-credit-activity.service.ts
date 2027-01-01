import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import {
  AI_ACTIVITY_PAGE_SIZE,
  AI_CREDIT_BEFORE_TRACKING,
  AI_CREDIT_FEATURE_LABELS,
  AI_CREDIT_ROLE_LABELS,
  type AiActivityPage,
  type AiActivityQuery,
  type AiActivityRow,
  type AiActivitySummary,
  type AiCreditFeature,
  type AiCreditUserRole,
} from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { csvCell } from '../common/csv.util';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { creditsOff } from './ai-credit-notices.util';

const DAY = 86_400_000;
const IST = 330 * 60_000;
const EXPORT_PART = 2000;

const FEATURE_OF: Record<string, AiCreditFeature> = {
  student_tutor: 'TUTOR_QUESTION',
  draft_nudge: 'NUDGE_DRAFT',
  draft_questions: 'QUESTION_DRAFT',
  get_radar_alerts: 'RADAR_EXPLANATION',
};
const KNOWN_ACTIONS = Object.keys(FEATURE_OF);
const actionOf = (feature: AiCreditFeature) => KNOWN_ACTIONS.find((a) => FEATURE_OF[a] === feature)!;
export const featureOf = (action: string | null): AiCreditFeature => FEATURE_OF[action ?? ''] ?? 'STAFF_CHAT';

type Row = Prisma.AiCreditTransactionGetPayload<object>;
interface Filters extends Pick<AiActivityQuery, 'role' | 'batchId' | 'feature'> {
  ledgerId: string;
  createdAt: { gte: Date; lt: Date };
  /** null: everyone. */
  userIds: string[] | null;
}

/** The start of `from` and the end of `to`, in Indian time. */
function range({ from, to }: Pick<AiActivityQuery, 'from' | 'to'>) {
  return { gte: new Date(Date.parse(from) - IST), lt: new Date(Date.parse(to) + DAY - IST) };
}

/**
 * The Academic Head's view of who used the institute's AI credits (CL-02).
 * Every query starts from the caller's own ledger. A credit that came back
 * after a failed question is left out everywhere, so all totals agree.
 */
@Injectable()
export class AiCreditActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
  ) {}

  /** Checks the switch, records the look in the audit log, and returns the
   *  caller's ledger (none until the institute first has credits). */
  private async open(actor: Principal, action: string, q: AiActivityQuery) {
    if (!actor.orgId) throw AppError.conflict('You are not linked to an institution.');
    await this.features.assertOn('ai_activity_log', actor);
    const { from, to, userId, role, batchId, feature, page, name } = q;
    await this.audit.record({
      actorUserId: actor.userId,
      actorRole: 'ACADEMIC_HEAD',
      action,
      targetType: 'Organization',
      targetId: actor.orgId,
      result: 'SUCCESS',
      after: { from, to, userId, role, batchId, feature, page, searchedByName: name ? true : undefined },
    });
    return this.prisma.orgAiCreditLedger.findUnique({ where: { orgId: actor.orgId }, select: { id: true, studentDailyTutorLimit: true } });
  }

  /** The query turned into plain conditions, used by both `where` and `perDay`. */
  private async resolve(ledgerId: string, q: AiActivityQuery): Promise<Filters> {
    let userIds = q.userId ? [q.userId] : null;
    if (q.name) userIds = await this.peopleNamed({ ledgerId, kind: 'DEBIT', refund: null, createdAt: range(q), ...(userIds ? { userId: { in: userIds } } : {}) }, q.name);
    return { ledgerId, createdAt: range(q), userIds, role: q.role, batchId: q.batchId, feature: q.feature };
  }

  private where(f: Filters): Prisma.AiCreditTransactionWhereInput {
    return {
      ledgerId: f.ledgerId,
      kind: 'DEBIT',
      refund: null,
      createdAt: f.createdAt,
      ...(f.userIds ? { userId: { in: f.userIds } } : {}),
      ...(f.role ? { role: f.role } : {}),
      ...(f.batchId ? { batchId: f.batchId } : {}),
      ...(f.feature === 'STAFF_CHAT' ? { OR: [{ action: null }, { action: { notIn: KNOWN_ACTIONS } }] } : f.feature ? { action: actionOf(f.feature) } : {}),
    };
  }

  /** Credits per Indian day. Raw SQL because Prisma can't group by day; keep
   *  the conditions the same as in `where`. */
  private async perDay(f: Filters): Promise<Map<string, number>> {
    // created_at has no time zone and holds UTC, so compare it as such.
    const utc = (d: Date) => Prisma.sql`${d.toISOString().slice(0, 23)}::text::timestamp`;
    const and = [
      Prisma.sql`t.ledger_id = ${f.ledgerId}`,
      Prisma.sql`t.kind = 'DEBIT'`,
      Prisma.sql`NOT EXISTS (SELECT 1 FROM ai_credit_transactions r WHERE r.refund_of_id = t.id)`,
      Prisma.sql`t.created_at >= ${utc(f.createdAt.gte)}`,
      Prisma.sql`t.created_at < ${utc(f.createdAt.lt)}`,
    ];
    if (f.userIds) and.push(Prisma.sql`t.user_id = ANY(${f.userIds}::text[])`);
    if (f.role) and.push(Prisma.sql`t.role = ${f.role}`);
    if (f.batchId) and.push(Prisma.sql`t.batch_id = ${f.batchId}`);
    if (f.feature === 'STAFF_CHAT') and.push(Prisma.sql`(t.action IS NULL OR t.action <> ALL(${KNOWN_ACTIONS}::text[]))`);
    else if (f.feature) and.push(Prisma.sql`t.action = ${actionOf(f.feature)}`);
    const rows = await this.prisma.$queryRaw<{ day: string; credits: number }[]>`
      SELECT to_char(t.created_at + interval '330 minutes', 'YYYY-MM-DD') AS day, sum(t.amount)::int AS credits
      FROM ai_credit_transactions t WHERE ${Prisma.join(and, ' AND ')} GROUP BY 1`;
    return new Map(rows.map((r) => [r.day, r.credits]));
  }

  /** Searches only people already in this institute's log. */
  private async peopleNamed(inRange: Prisma.AiCreditTransactionWhereInput, name: string): Promise<string[]> {
    const used = await this.prisma.aiCreditTransaction.groupBy({ by: ['userId'], where: { ...inRange, userId: { not: null } } });
    const users = await this.prisma.user.findMany({
      where: { id: { in: used.map((u) => u.userId!) }, displayName: { contains: name, mode: 'insensitive' } },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  async list(actor: Principal, q: AiActivityQuery): Promise<AiActivityPage> {
    const ledger = await this.open(actor, 'ai_credits.activity_viewed', q);
    const empty = { rows: [], total: 0, page: q.page, pageSize: AI_ACTIVITY_PAGE_SIZE };
    if (!ledger) return empty;
    const where = this.where(await this.resolve(ledger.id, q));
    const [total, rows] = await Promise.all([
      this.prisma.aiCreditTransaction.count({ where }),
      this.prisma.aiCreditTransaction.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (q.page - 1) * AI_ACTIVITY_PAGE_SIZE,
        take: AI_ACTIVITY_PAGE_SIZE,
      }),
    ]);
    return { ...empty, total, rows: await this.withNames(rows) };
  }

  async summary(actor: Principal, q: AiActivityQuery): Promise<AiActivitySummary> {
    const ledger = await this.open(actor, 'ai_credits.summary_viewed', q);
    const days = Array.from({ length: (Date.parse(q.to) - Date.parse(q.from)) / DAY + 1 }, (_, i) => new Date(Date.parse(q.from) + i * DAY).toISOString().slice(0, 10));
    if (!ledger) {
      return { creditsUsed: 0, creditsAdded: 0, byDay: days.map((day) => ({ day, credits: 0 })), topPeople: [], byRole: [], byFeature: [], byBatch: [], person: null };
    }
    const filters = await this.resolve(ledger.id, q);
    const where = this.where(filters);
    const table = this.prisma.aiCreditTransaction;
    const _sum = { amount: true } as const;
    const [added, perDay, people, roles, actions, batches, latest] = await Promise.all([
      table.aggregate({ where: { ledgerId: ledger.id, kind: 'CREDIT', refundOfId: null, createdAt: range(q) }, _sum }),
      this.perDay(filters),
      table.groupBy({ by: ['userId'], where: { AND: [where, { userId: { not: null } }] }, _sum, orderBy: [{ _sum: { amount: 'desc' } }, { userId: 'asc' }], take: 10 }),
      table.groupBy({ by: ['role'], where, _sum, orderBy: { _sum: { amount: 'desc' } } }),
      table.groupBy({ by: ['action'], where, _sum }),
      table.groupBy({ by: ['batchId'], where: { AND: [where, { batchId: { not: null } }] }, _sum, orderBy: { _sum: { amount: 'desc' } } }),
      // From this ledger, so another institute's person never gets a name here.
      q.userId ? table.findFirst({ where: { ledgerId: ledger.id, userId: q.userId, role: { not: null } }, orderBy: { createdAt: 'desc' } }) : null,
    ]);

    const topIds = people.map((p) => p.userId!);
    const [names, lastRoles, batchNames] = await Promise.all([
      this.names([...topIds, ...(latest ? [latest.userId!] : [])]),
      table.findMany({ where: { ledgerId: ledger.id, userId: { in: topIds }, role: { not: null } }, distinct: ['userId'], orderBy: [{ userId: 'asc' }, { createdAt: 'desc' }], select: { userId: true, role: true } }),
      this.batches(batches.map((b) => b.batchId!)),
    ]);
    const roleOf = new Map(lastRoles.map((r) => [r.userId, r.role as AiCreditUserRole]));
    const byFeature = new Map<AiCreditFeature, number>();
    for (const a of actions) byFeature.set(featureOf(a.action), (byFeature.get(featureOf(a.action)) ?? 0) + (a._sum.amount ?? 0));

    return {
      creditsUsed: roles.reduce((n, r) => n + (r._sum.amount ?? 0), 0),
      creditsAdded: added._sum.amount ?? 0,
      byDay: days.map((day) => ({ day, credits: perDay.get(day) ?? 0 })),
      topPeople: people.map((p) => ({ userId: p.userId!, userName: names.get(p.userId!) ?? null, role: roleOf.get(p.userId!) ?? 'OTHER_STAFF', credits: p._sum.amount ?? 0 })),
      byRole: roles.map((r) => ({ role: r.role as AiCreditUserRole | null, credits: r._sum.amount ?? 0 })),
      byFeature: [...byFeature].map(([feature, credits]) => ({ feature, credits })).sort((a, b) => b.credits - a.credits),
      byBatch: batches.map((b) => ({ batchId: b.batchId!, ...(batchNames.get(b.batchId!) ?? { nameHi: b.batchId!, nameEn: b.batchId! }), credits: b._sum.amount ?? 0 })),
      person: latest
        ? { userId: latest.userId!, userName: names.get(latest.userId!) ?? null, role: latest.role as AiCreditUserRole, dailyLimit: latest.role === 'STUDENT' ? ledger.studentDailyTutorLimit : null, off: await this.switchedOff(actor, latest.userId!) }
        : null,
    };
  }

  /** null too while the limits feature is off. */
  private async switchedOff(actor: Principal, userId: string) {
    if (!(await this.features.isOn('ai_credit_person_limits', actor))) return null;
    return creditsOff(await this.prisma.aiCreditLimit.findUnique({ where: { orgId_userId: { orgId: actor.orgId!, userId } } }));
  }

  /** The CSV, in parts. The audit entry is written before the first part. */
  async csv(actor: Principal, q: AiActivityQuery): Promise<AsyncGenerator<string>> {
    const ledger = await this.open(actor, 'ai_credits.activity_exported', q);
    const where = ledger && this.where(await this.resolve(ledger.id, q));
    return this.csvParts(where, q.locale);
  }

  private async *csvParts(where: Prisma.AiCreditTransactionWhereInput | null, lang: 'hi' | 'en'): AsyncGenerator<string> {
    const line = (cells: string[]) => `${cells.map(csvCell).join(',')}\r\n`;
    const head = { hi: ['तारीख़', 'समय', 'नाम', 'भूमिका', 'बैच', 'काम', 'टॉपिक', 'क्रेडिट'], en: ['Date', 'Time', 'Name', 'Role', 'Batch', 'Feature', 'Topic', 'Credits'] };
    yield `\ufeff${line(head[lang])}`; // the mark lets Excel read Hindi
    const name = (x: { nameHi: string; nameEn: string } | null) => (x ? (lang === 'hi' ? x.nameHi || x.nameEn : x.nameEn || x.nameHi) : '');
    let after: string | undefined;
    while (where) {
      const rows: Row[] = await this.prisma.aiCreditTransaction.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: EXPORT_PART,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      });
      if (rows.length) {
        yield (await this.withNames(rows))
          .map((r) => {
            const [date, time] = new Date(Date.parse(r.createdAt) + IST).toISOString().split('T') as [string, string];
            const role = r.role ? AI_CREDIT_ROLE_LABELS[r.role][lang] : AI_CREDIT_BEFORE_TRACKING[lang];
            return line([date, time.slice(0, 5), r.userName ?? '', role, name(r.batch), AI_CREDIT_FEATURE_LABELS[r.feature][lang], name(r.topic), String(r.credits)]);
          })
          .join('');
      }
      if (rows.length < EXPORT_PART) return;
      after = rows.at(-1)!.id;
    }
  }

  private async withNames(rows: Row[]): Promise<AiActivityRow[]> {
    const ids = (pick: (r: Row) => string | null) => [...new Set(rows.flatMap((r) => pick(r) ?? []))];
    const topicIds = ids((r) => (r.role === 'STUDENT' ? r.topicId : null));
    const [names, batches, topics] = await Promise.all([
      this.names(ids((r) => r.userId)),
      this.batches(ids((r) => r.batchId)),
      topicIds.length ? this.prisma.topic.findMany({ where: { id: { in: topicIds } }, select: { id: true, nameHi: true, nameEn: true } }) : [],
    ]);
    const topicById = new Map(topics.map(({ id, nameHi, nameEn }) => [id, { nameHi, nameEn }]));
    return rows.map((r) => {
      const batch = r.batchId ? batches.get(r.batchId) : undefined;
      return {
        id: r.id,
        createdAt: r.createdAt.toISOString(),
        userId: r.userId,
        userName: (r.userId && names.get(r.userId)) || null,
        role: r.role as AiCreditUserRole | null,
        batch: batch ? { id: r.batchId!, ...batch } : null,
        feature: featureOf(r.action),
        topic: (r.role === 'STUDENT' && r.topicId && topicById.get(r.topicId)) || null,
        credits: r.amount,
      };
    });
  }

  private async names(userIds: string[]): Promise<Map<string, string | null>> {
    if (!userIds.length) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true } });
    return new Map(users.map((u) => [u.id, u.displayName]));
  }

  private async batches(batchIds: string[]): Promise<Map<string, { nameHi: string; nameEn: string }>> {
    if (!batchIds.length) return new Map();
    const rows = await this.prisma.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, nameHi: true, nameEn: true } });
    return new Map(rows.map(({ id, nameHi, nameEn }) => [id, { nameHi, nameEn }]));
  }
}
