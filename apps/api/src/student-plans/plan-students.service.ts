import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { PLAN_STUDENTS_PAGE, TUTOR_INR_PER_USD, type PlanStudentDetail, type PlanStudentEvent, type PlanStudentFamily, type PlanStudentRow, type PlanStudentsOverview, type PlanStudentsPage, type PlanStudentsQuery, type PlanStudentStatus } from '@rajyarank/contracts';
import { spendDay } from '../agent/tutor-ops.service';
import { AuditService } from '../audit/audit.service';
import { familyPlaces, familyStanding } from '../billing/family-plan.util';
import { DAY_MS } from '../billing/student-plan-access';
import { csvCell } from '../common/csv.util';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';

const IST_MS = 5.5 * 3_600_000;
const EXPORT_BATCH = 500;
/** Money a student paid for a plan: today's plans, and the older Plus and Pro. */
export const PLAN_PRODUCTS = ['STUDENT_PLAN', 'SUBSCRIPTION'] as const;
const costMinor = (usd: number) => Math.round(usd * TUTOR_INR_PER_USD * 100);

/** "+91 98•••••210": enough to tell two students apart, not to call one. */
export function maskMobile(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  const indian = /^91(\d{10})$/.exec(digits)?.[1];
  return indian ? `+91 ${indian.slice(0, 2)}•••••${indian.slice(-3)}` : `•••••${digits.slice(-3)}`;
}

/** The start of today and of this month in India, as UTC times. */
function indiaStarts(now = new Date()) {
  const ist = new Date(now.getTime() + IST_MS);
  const [y, m, d] = [ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()];
  return { today: new Date(Date.UTC(y, m, d) - IST_MS), month: new Date(Date.UTC(y, m, 1) - IST_MS) };
}
const usageDayAgo = (days: number) => spendDay(new Date(Date.now() - days * DAY_MS));

interface Row {
  id: string; name: string | null; email: string | null; phone: string | null; status: PlanStudentStatus; ends_at: Date | null; autopay: boolean;
  plan_code: string | null; plan_hi: string | null; plan_en: string | null; who: 'STUDENT' | 'PARENT' | 'AUTOPAY' | null; method: string | null; questions: number; cost: number;
  fam_children: number | null; fam_names: string[] | null;
}

/** Every approved student without an institute, with the same state that
 *  studentPlanAccess gives one student. Change both together: an integration
 *  test compares them. */
export function planStudentsSql(): Prisma.Sql {
  const now = Prisma.sql`(NOW() AT TIME ZONE 'UTC')`;
  // hasTimeLeft, for a paid plan.
  const timeLeft = (s: Prisma.Sql, p: Prisma.Sql) => Prisma.sql`(${p}.price_monthly_minor > 0 AND ${s}.current_period_end > ${now} AND (${s}.status IN ('ACTIVE', 'TRIALING') OR (${s}.months IS NOT NULL AND ${s}.status = 'PAST_DUE')))`;
  return Prisma.sql`
  WITH base AS (
    SELECT u.id, u.display_name AS name, u.email, u.phone, u.created_at, f.ends_at AS free_end, f.held_at,
      s.status::text AS sub_status, s.months, s.current_period_end AS plan_end, p.code, p.name_hi, p.name_en, p.price_monthly_minor AS price,
      s.id IS NOT NULL AND s.user_id <> u.id AND EXISTS (SELECT 1 FROM users h WHERE h.id = fam.holder_id AND h.org_id IS NULL AND h.deleted_at IS NULL) AS covered, fm.children AS fam_children, fm.names AS fam_names,
      COALESCE(s.user_id = u.id AND fo.ends_at > s.current_period_end, false) AS family_next,
      COALESCE(s.razorpay_subscription_id IS NOT NULL AND s.status <> 'CANCELED' AND p.price_monthly_minor > 0, false) AS autopay,
      COALESCE(p.price_monthly_minor > 0 AND s.current_period_end IS NOT NULL, false) AS paid,
      n.code AS next_code, n.name_hi AS next_hi, n.name_en AS next_en, n.ends_at AS next_end,
      l.id AS old_id, l.title_hi AS old_hi, l.title_en AS old_en, l.ends_at AS old_end,
      y.by_parent, y.method, y.monthly, y.paid_at, c.by_parent AS auto_parent, c.started_at AS auto_at,
      (y.paid_at IS NOT NULL AND y.is_plan) OR c.started_at IS NOT NULL AS bought,
      (COALESCE(t.questions, 0) + COALESCE(fm.questions, 0))::int AS questions, (COALESCE(t.cost, 0) + COALESCE(fm.cost, 0))::float AS cost, (COALESCE(t.month_cost, 0) + COALESCE(fm.month_cost, 0))::float AS month_cost
    FROM users u
    LEFT JOIN student_free_days f ON f.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT x.holder_id FROM student_family_members m JOIN student_families x ON x.id = m.family_id WHERE m.user_id = u.id AND m.removed_at IS NULL AND x.holder_id <> u.id
    ) fam ON true
    LEFT JOIN LATERAL (
      -- readPlan: their own plan with time left, then the family's, then whichever ended later.
      SELECT z.* FROM student_subscriptions z JOIN student_subscription_plans zp ON zp.id = z.plan_id
      WHERE z.user_id = u.id OR (z.user_id = fam.holder_id AND zp.max_children IS NOT NULL)
      ORDER BY COALESCE(${timeLeft(Prisma.sql`z`, Prisma.sql`zp`)}, false) DESC, CASE WHEN ${timeLeft(Prisma.sql`z`, Prisma.sql`zp`)} AND z.user_id = u.id THEN 0 ELSE 1 END, z.current_period_end DESC NULLS LAST, z.user_id = u.id DESC LIMIT 1
    ) s ON true
    LEFT JOIN student_subscription_plans p ON p.id = s.plan_id
    LEFT JOIN LATERAL (
      SELECT z.current_period_end AS ends_at FROM student_subscriptions z JOIN student_subscription_plans zp ON zp.id = z.plan_id WHERE z.user_id = fam.holder_id AND zp.max_children IS NOT NULL AND ${timeLeft(Prisma.sql`z`, Prisma.sql`zp`)}
    ) fo ON true
    LEFT JOIN LATERAL (
      -- The holder's row carries the whole family. A child still on a plan of their own has a row, and a cost, of their own.
      SELECT 1 + COUNT(*)::int AS children, ARRAY_AGG(mu.display_name) FILTER (WHERE mu.display_name IS NOT NULL) AS names, SUM(d.questions) AS questions, SUM(d.cost) AS cost, SUM(d.month_cost) AS month_cost
      FROM student_families x JOIN student_family_members m ON m.family_id = x.id AND m.removed_at IS NULL AND m.user_id <> u.id JOIN users mu ON mu.id = m.user_id
      LEFT JOIN LATERAL (
        SELECT SUM(e.questions) FILTER (WHERE e.day >= ${usageDayAgo(6)}) AS questions, SUM(e.cost_usd) FILTER (WHERE e.day >= ${usageDayAgo(6)}) AS cost, SUM(e.cost_usd) FILTER (WHERE e.day >= ${`${spendDay().slice(0, 7)}-01`}) AS month_cost
        FROM tutor_usage_days e WHERE e.user_id = m.user_id AND e.day >= ${usageDayAgo(31)}
          AND NOT EXISTS (SELECT 1 FROM student_subscriptions z JOIN student_subscription_plans zp ON zp.id = z.plan_id WHERE z.user_id = m.user_id AND ${timeLeft(Prisma.sql`z`, Prisma.sql`zp`)})
      ) d ON true
      WHERE x.holder_id = u.id AND s.user_id = u.id AND p.max_children IS NOT NULL
    ) fm ON p.max_children IS NOT NULL AND s.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT q.ends_at, pl.code, pl.name_hi, pl.name_en FROM student_plan_purchases q JOIN student_subscription_plans pl ON pl.id = q.plan_id
      WHERE (q.user_id = u.id OR (q.user_id = s.user_id AND pl.max_children IS NOT NULL)) AND q.queued_at IS NOT NULL AND q.applied_at IS NULL AND q.refunded_at IS NULL ORDER BY q.queued_at LIMIT 1
    ) n ON true
    LEFT JOIN LATERAL (
      SELECT e.id, e.ends_at, pr.title_hi, pr.title_en FROM entitlements e JOIN products pr ON pr.id = e.product_id
      WHERE e.user_id = u.id AND e.status = 'ACTIVE' AND pr.kind = 'SUBSCRIPTION' AND (e.ends_at IS NULL OR e.ends_at > ${now}) ORDER BY e.ends_at DESC NULLS FIRST LIMIT 1
    ) l ON true
    LEFT JOIN LATERAL (
      SELECT o.idempotency_key LIKE 'parent-link:%' OR b.parent_link_id IS NOT NULL AS by_parent, pay.raw_metadata->>'method' AS method, pay.paid_at, pr.kind = 'STUDENT_PLAN' AS is_plan,
        o.amount_minor / COALESCE(b.months, GREATEST(1, pr.validity_days / 30), 1) AS monthly
      FROM orders o JOIN products pr ON pr.id = o.product_id JOIN payments pay ON pay.order_id = o.id LEFT JOIN student_plan_purchases b ON b.order_id = o.id
      WHERE o.user_id = u.id AND pr.kind IN ('STUDENT_PLAN', 'SUBSCRIPTION') AND pay.status IN ('PAID', 'REFUNDED_PARTIAL') ORDER BY pay.paid_at DESC NULLS LAST LIMIT 1
    ) y ON true
    LEFT JOIN LATERAL (
      SELECT k.started_at, k.parent_link_id IS NOT NULL AS by_parent FROM student_plan_checkouts k WHERE k.user_id = u.id AND k.started_at IS NOT NULL ORDER BY k.started_at DESC LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
      SELECT SUM(d.questions) FILTER (WHERE d.day >= ${usageDayAgo(6)}) AS questions, SUM(d.cost_usd) FILTER (WHERE d.day >= ${usageDayAgo(6)}) AS cost, SUM(d.cost_usd) FILTER (WHERE d.day >= ${`${spendDay().slice(0, 7)}-01`}) AS month_cost
      FROM tutor_usage_days d WHERE d.user_id = u.id AND d.day >= ${usageDayAgo(31)}
    ) t ON true
    WHERE u.kind = 'STUDENT' AND u.org_id IS NULL AND u.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM student_sign_up_approvals a WHERE a.user_id = u.id AND a.status <> 'APPROVED')
  ), known AS (
    SELECT *, COALESCE(paid AND plan_end > ${now} AND (sub_status IN ('ACTIVE', 'TRIALING') OR (months IS NOT NULL AND sub_status = 'PAST_DUE')), false) AS live FROM base
  ), stated AS (
    SELECT *, CASE
      WHEN paid AND sub_status = 'PAST_DUE' AND plan_end > ${now} - INTERVAL '3 days' AND next_code IS NULL AND old_id IS NULL THEN 'PAYMENT_FAILED'
      WHEN live AND plan_end <= ${now} + INTERVAL '7 days' AND NOT autopay AND next_code IS NULL AND NOT family_next THEN 'ENDING'
      WHEN live OR next_code IS NOT NULL OR old_id IS NOT NULL THEN 'ACTIVE'
      WHEN free_end IS NULL OR held_at IS NOT NULL OR free_end > ${now} THEN 'FREE'
      WHEN paid AND sub_status <> 'CANCELED' AND plan_end > ${now} - INTERVAL '3 days' THEN 'GRACE'
      WHEN paid AND plan_end > free_end AND plan_end <= ${now} THEN 'ENDED'
      ELSE 'FREE_ENDED' END AS status
    FROM known
  ), s AS (
    SELECT *,
      CASE WHEN status IN ('FREE', 'FREE_ENDED') THEN CASE WHEN held_at IS NULL THEN free_end END
        WHEN status = 'GRACE' OR (status = 'PAYMENT_FAILED' AND NOT live) THEN plan_end + INTERVAL '3 days'
        WHEN status = 'ACTIVE' AND NOT live THEN COALESCE(next_end, old_end) ELSE plan_end END AS ends_at,
      CASE WHEN status IN ('FREE', 'FREE_ENDED') THEN NULL WHEN status <> 'ACTIVE' OR live THEN code ELSE COALESCE(next_code, 'PRO') END AS plan_code,
      CASE WHEN status <> 'ACTIVE' OR live THEN name_hi ELSE COALESCE(next_hi, old_hi) END AS plan_hi,
      CASE WHEN status <> 'ACTIVE' OR live THEN name_en ELSE COALESCE(next_en, old_en) END AS plan_en,
      CASE WHEN auto_at IS NOT NULL AND (paid_at IS NULL OR auto_at > paid_at) THEN CASE WHEN auto_parent THEN 'PARENT' ELSE 'AUTOPAY' END
        WHEN paid_at IS NOT NULL THEN CASE WHEN by_parent THEN 'PARENT' ELSE 'STUDENT' END END AS who,
      status IN ('ACTIVE', 'ENDING', 'GRACE', 'PAYMENT_FAILED') AND month_cost * ${TUTOR_INR_PER_USD * 100} > COALESCE(monthly, NULLIF(price, 0), 'Infinity'::float) AS cost_above
    FROM stated
  )`;
}

function matching({ q, show, plan }: Pick<PlanStudentsQuery, 'q' | 'show' | 'plan'>): Prisma.Sql {
  // A child on a family's plan is on the family's row, not one of their own.
  const all: Prisma.Sql[] = [Prisma.sql`NOT covered`];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = q.replace(/\D/g, '');
    all.push(Prisma.sql`(name ILIKE ${like} OR EXISTS (SELECT 1 FROM UNNEST(fam_names) f WHERE f ILIKE ${like}) OR email ILIKE ${like} ${digits.length >= 4 ? Prisma.sql`OR phone LIKE ${`%${digits}%`}` : Prisma.empty})`);
  }
  if (show === 'AUTOPAY') all.push(Prisma.sql`autopay`);
  else if (show === 'COST_ABOVE') all.push(Prisma.sql`cost_above`);
  else if (show) all.push(Prisma.sql`status = ${show}`);
  if (plan) all.push(Prisma.sql`plan_code = ${plan}`);
  return Prisma.join(all, ' AND ');
}

const COLUMNS = Prisma.sql`id, name, email, phone, status, ends_at, autopay, plan_code, plan_hi, plan_en, who, CASE WHEN who = 'STUDENT' OR by_parent THEN method END AS method, questions, cost, fam_children, fam_names`;

const view = (r: Row): PlanStudentRow => ({
  userId: r.id, name: r.name, email: r.email, phone: maskMobile(r.phone), status: r.status, endsAt: r.ends_at?.toISOString() ?? null, autopay: r.autopay,
  plan: r.plan_code ? { code: r.plan_code, nameHi: r.plan_hi ?? r.plan_code, nameEn: r.plan_en ?? r.plan_code } : null,
  paidBy: r.who ? { who: r.who, method: r.method } : null,
  tutor: { questions: r.questions, costMinor: costMinor(r.cost) },
  family: r.fam_children ? { children: r.fam_children, names: r.fam_names ?? [] } : null,
});

/** What Super Admins see on the Student plans page. Chats are never read here:
 *  only how many questions were asked and what they cost. */
@Injectable()
export class PlanStudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
  ) {}

  async overview(): Promise<PlanStudentsOverview> {
    const { today, month } = indiaStarts();
    const ofPlans = { order: { product: { kind: { in: [...PLAN_PRODUCTS] } } } };
    const [switchedOn, familyOn, [n], bought, charged, refunded, failedToday, refundsWaiting] = await Promise.all([
      this.features.isOn('one_student_plan'),
      this.features.isOn('family_plan'),
      this.prisma.$queryRaw<Record<'free' | 'active' | 'paid' | 'tried' | 'due' | 'due_autopay' | 'grace' | 'cost', number>[]>`${planStudentsSql()}
        SELECT COUNT(*) FILTER (WHERE status = 'FREE')::int AS free,
          COUNT(*) FILTER (WHERE status IN ('ACTIVE', 'ENDING') OR (status = 'PAYMENT_FAILED' AND live))::int AS active,
          COUNT(*) FILTER (WHERE bought)::int AS paid,
          COUNT(*) FILTER (WHERE bought OR (free_end IS NOT NULL AND status <> 'FREE'))::int AS tried,
          COUNT(*) FILTER (WHERE live AND plan_end <= (NOW() AT TIME ZONE 'UTC') + INTERVAL '7 days')::int AS due,
          COUNT(*) FILTER (WHERE live AND autopay AND plan_end <= (NOW() AT TIME ZONE 'UTC') + INTERVAL '7 days')::int AS due_autopay,
          COUNT(*) FILTER (WHERE status = 'GRACE')::int AS grace,
          COUNT(*) FILTER (WHERE cost_above)::int AS cost
        FROM s WHERE NOT covered`,
      this.prisma.payment.aggregate({ where: { ...ofPlans, paidAt: { gte: month } }, _sum: { amountMinor: true } }),
      this.prisma.auditLog.findMany({ where: { action: 'self_learning.autopay_charged', createdAt: { gte: month } }, select: { after: true } }),
      this.prisma.refund.aggregate({ where: { status: 'PROCESSED', createdAt: { gte: month }, payment: ofPlans }, _sum: { amountMinor: true } }),
      this.prisma.auditLog.count({ where: { action: { in: ['self_learning.payment_failed', 'self_learning.autopay_failed'] }, createdAt: { gte: today } } }),
      this.prisma.refund.count({ where: { payment: ofPlans, OR: [{ status: 'PENDING_APPROVAL' }, { status: 'PROCESSED', providerRefundId: null }] } }),
    ]);
    const autopay = charged.reduce((sum, c) => sum + (Number((c.after as { amountMinor?: number } | null)?.amountMinor) || 0), 0);
    const refundedMinor = refunded._sum.amountMinor ?? 0;
    return {
      switchedOn,
      familyOn: switchedOn && familyOn,
      onFreeDays: n!.free,
      paidActive: n!.active,
      freeToPaid: { paid: n!.paid, of: n!.tried },
      renewalsDue: { total: n!.due, autopay: n!.due_autopay },
      inGrace: n!.grace,
      paidThisMonth: { netMinor: (bought._sum.amountMinor ?? 0) + autopay - refundedMinor, refundedMinor },
      alerts: { failedToday, costAbovePrice: n!.cost, refundsWaiting },
    };
  }

  async list(query: PlanStudentsQuery): Promise<PlanStudentsPage> {
    const where = matching(query);
    const [rows, [count]] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${planStudentsSql()} SELECT ${COLUMNS} FROM s WHERE ${where} ORDER BY created_at DESC, id LIMIT ${PLAN_STUDENTS_PAGE} OFFSET ${query.skip}`,
      this.prisma.$queryRaw<{ total: number }[]>`${planStudentsSql()} SELECT COUNT(*)::int AS total FROM s WHERE ${where}`,
    ]);
    return { rows: rows.map(view), total: count!.total };
  }

  /** The list as a CSV file, with the same filters and hidden mobile numbers. */
  async csv(actor: Principal, query: PlanStudentsQuery): Promise<AsyncGenerator<string>> {
    await this.audit.record({ actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action: 'student_plan.list_exported', targetType: 'StudentPlanList', result: 'SUCCESS', after: { show: query.show ?? null, plan: query.plan ?? null, searched: Boolean(query.q) } });
    const { prisma } = this;
    const where = matching(query);
    const line = (cells: (string | number)[]) => `${cells.map((c) => (typeof c === 'number' ? String(c) : csvCell(c))).join(',')}\r\n`;
    return (async function* () {
      yield `\uFEFF${line(['Name', 'Email', 'Mobile', 'Plan', 'Status', 'Ends', 'Autopay', 'Paid by', 'Method', 'Tutor questions, 7 days', 'Tutor cost, 7 days (INR)', 'Children on plan'])}`;
      for (let after = ''; ; ) {
        const rows = await prisma.$queryRaw<Row[]>`${planStudentsSql()} SELECT ${COLUMNS} FROM s WHERE ${where} AND id > ${after} ORDER BY id LIMIT ${EXPORT_BATCH}`;
        yield rows.map(view).map((r) => line([r.name ?? '', r.email ?? '', r.phone ?? '', r.plan?.nameEn ?? '', r.status, r.endsAt ? new Date(Date.parse(r.endsAt) + IST_MS).toISOString().slice(0, 10) : '', r.autopay ? 'Yes' : 'No', r.paidBy?.who ?? '', r.paidBy?.method ?? '', r.tutor.questions, r.tutor.costMinor / 100, r.family?.children ?? ''])).join('');
        if (rows.length < EXPORT_BATCH) return;
        after = rows.at(-1)!.id;
      }
    })();
  }

  /** One student's row, or null for a student with an institute. */
  async row(userId: string): Promise<PlanStudentRow | null> {
    const [row] = await this.prisma.$queryRaw<Row[]>`${planStudentsSql()} SELECT ${COLUMNS} FROM s WHERE id = ${userId}`;
    return row ? view(row) : null;
  }

  async detail(userId: string): Promise<PlanStudentDetail> {
    const [[row], user] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${planStudentsSql()} SELECT ${COLUMNS} FROM s WHERE id = ${userId}`,
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          createdAt: true, studentSubscription: { include: { plan: { select: { priceMonthlyMinor: true } } } }, studentFreeDays: true,
          planPurchases: { select: { id: true, orderId: true } }, studentPlanCheckouts: { select: { id: true } }, parentPaymentLinks: { select: { id: true } },
          tutorUsageDays: { where: { day: { gte: usageDayAgo(29) } }, orderBy: { day: 'desc' } },
          orders: {
            where: { product: { kind: { in: [...PLAN_PRODUCTS] } }, payments: { some: { paidAt: { not: null } } } }, orderBy: { createdAt: 'desc' },
            include: { product: { select: { kind: true, titleHi: true, titleEn: true } }, payments: { include: { refunds: true } } },
          },
        },
      }),
    ]);
    if (!row || !user) throw AppError.notFound('Student not found.');
    const payments = user.orders.flatMap((o) => o.payments.filter((p) => p.paidAt).map((p) => ({ ...p, order: o })));
    const sub = user.studentSubscription;
    const paidSub = sub && sub.plan.priceMonthlyMinor > 0 ? sub : null;
    return {
      student: view(row),
      signedUpAt: user.createdAt.toISOString(),
      subscription: paidSub ? { planId: paidSub.planId, examId: paidSub.examId, subject: paidSub.subject, months: paidSub.months, endsAt: paidSub.currentPeriodEnd?.toISOString() ?? null } : null,
      freeEndsAt: user.studentFreeDays?.endsAt.toISOString() ?? null,
      family: await this.familyOf(userId),
      events: await this.events(userId, user.createdAt, {
        payments,
        purchases: user.planPurchases,
        targets: [
          { targetType: 'User', targetId: userId },
          ...(sub ? [{ targetType: 'StudentSubscription', targetId: sub.id }] : []),
          { targetType: 'StudentPlanPurchase', targetId: { in: user.planPurchases.map((x) => x.id) } },
          { targetType: 'StudentPlanCheckout', targetId: { in: user.studentPlanCheckouts.map((x) => x.id) } },
          { targetType: 'ParentPaymentLink', targetId: { in: user.parentPaymentLinks.map((x) => x.id) } },
          { targetType: 'Payment', targetId: { in: payments.map((x) => x.id) } },
          { targetType: 'Refund', targetId: { in: payments.flatMap((x) => x.refunds.map((r) => r.id)) } },
        ],
      }),
      usage: user.tutorUsageDays.map((d) => ({ day: d.day, questions: d.questions, costMinor: costMinor(d.costUsd) })),
      refundable: payments.flatMap((p) => {
        const leftMinor = p.amountMinor - p.refunds.filter((r) => r.status === 'PROCESSED' || r.status === 'PENDING_APPROVAL').reduce((sum, r) => sum + r.amountMinor, 0);
        const open = (p.status === 'PAID' || p.status === 'REFUNDED_PARTIAL') && leftMinor > 0;
        return open ? [{ paymentId: p.id, titleHi: p.order.product.titleHi, titleEn: p.order.product.titleEn, paidAt: p.paidAt!.toISOString(), amountMinor: p.amountMinor, leftMinor }] : [];
      }),
    };
  }

  /** Every child on this student's Family plan. */
  private async familyOf(userId: string): Promise<PlanStudentFamily | null> {
    const place = await this.prisma.studentFamilyMember.findFirst({
      where: { userId, removedAt: null },
      select: { family: { include: { members: { orderBy: { joinedAt: 'asc' }, select: { id: true, userId: true, joinedAt: true, removedAt: true, user: { select: { displayName: true, tutorUsageDays: { where: { day: { gte: usageDayAgo(6) } }, select: { questions: true, costUsd: true } } } } } } } } },
    });
    if (!place) return null;
    const { family } = place;
    const { plan } = await familyStanding(this.prisma, family.holderId);
    if (!plan) return null; // the plan it was is over
    const children = family.members.filter((m) => !m.removedAt);
    const each = (await this.features.isOn('fair_limits')) ? plan.tutorMessagesPerDay : plan.dailyTutorQuestionCap;
    return {
      holderId: family.holderId, max: familyPlaces(family, plan, family.members).max, questionsADay: each === null ? null : each * children.length,
      children: children.map((m) => ({
        memberId: m.id, userId: m.userId, name: m.user.displayName, holder: m.userId === family.holderId, joinedAt: m.joinedAt.toISOString(),
        tutor: { questions: m.user.tutorUsageDays.reduce((n, d) => n + d.questions, 0), costMinor: costMinor(m.user.tutorUsageDays.reduce((n, d) => n + d.costUsd, 0)) },
      })),
    };
  }

  private async events(
    userId: string,
    signedUpAt: Date,
    from: { payments: { orderId: string; providerPaymentId: string | null; paidAt: Date | null; amountMinor: number; rawMetadata: Prisma.JsonValue; order: { product: { kind: string; titleHi: string; titleEn: string } } }[]; purchases: { id: string; orderId: string }[]; targets: Prisma.AuditLogWhereInput[] },
  ): Promise<PlanStudentEvent[]> {
    const [logs, plans] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { AND: [{ OR: from.targets }, { OR: ['self_learning.', 'student_plan.', 'parent_payment.', 'payment.refund'].map((p) => ({ action: { startsWith: p } })) }] },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
      this.prisma.studentSubscriptionPlan.findMany({ select: { id: true, code: true } }),
    ]);
    const staffIds = [...new Set(logs.flatMap((l) => (l.actorUserId && l.actorUserId !== userId ? [l.actorUserId] : [])))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, displayName: true, email: true } })).map((s) => [s.id, s.displayName ?? s.email]));
    const code = new Map(plans.map((p) => [p.id, p.code]));
    const paidWith = (orderId: string | undefined) => {
      const p = from.payments.find((x) => x.orderId === orderId);
      return p ? { razorpayPaymentId: p.providerPaymentId, method: (p.rawMetadata as { method?: string } | null)?.method ?? null } : {};
    };
    // A refund made on this page is logged twice; its own row has the reason.
    const refundedHere = new Set(logs.flatMap((l) => (l.action === 'student_plan.admin_refund' ? [(l.after as { refundId?: string } | null)?.refundId] : [])));
    const shown = logs.filter((l) => l.action !== 'payment.refunded' || !refundedHere.has((l.after as { refundId?: string } | null)?.refundId));
    const events = shown.map((l): PlanStudentEvent => {
      const after = (l.after ?? {}) as Record<string, unknown>;
      const before = (l.before ?? {}) as Record<string, unknown>;
      const extra = l.action === 'self_learning.plan_paid' ? paidWith(from.purchases.find((p) => p.id === l.targetId)?.orderId) : {};
      const planCode = after.planCode ?? code.get(String(after.planId));
      return {
        at: l.createdAt.toISOString(), action: l.action, ok: l.result === 'SUCCESS',
        who: after.byParent || l.action === 'parent_payment.paid' || l.action === 'parent_payment.declined' ? 'PARENT'
          : l.actorUserId === userId ? 'STUDENT' : l.actorUserId ? 'STAFF' : RAZORPAY_SAYS.has(l.action) ? 'RAZORPAY' : 'SYSTEM',
        staffName: (l.actorUserId !== userId && names.get(l.actorUserId ?? '')) || null,
        facts: { ...only(after), ...only(extra), ...(planCode ? { planCode: String(planCode) } : {}), ...(before.endsAt ? { endedAtBefore: String(before.endsAt) } : {}), ...(before.planCode ? { planCodeBefore: String(before.planCode) } : {}) },
      };
    });
    // Plus and Pro were bought before plan payments were written to the log.
    for (const p of from.payments.filter((x) => x.order.product.kind === 'SUBSCRIPTION')) {
      events.push({ at: p.paidAt!.toISOString(), action: 'order.paid', ok: true, who: 'STUDENT', staffName: null, facts: { titleHi: p.order.product.titleHi, titleEn: p.order.product.titleEn, amountMinor: p.amountMinor, ...only(paidWith(p.orderId)) } });
    }
    events.push({ at: signedUpAt.toISOString(), action: 'signed_up', ok: true, who: 'STUDENT', staffName: null, facts: {} });
    return events.sort((a, b) => b.at.localeCompare(a.at));
  }
}

const RAZORPAY_SAYS = new Set(['self_learning.autopay_charged', 'self_learning.autopay_failed', 'self_learning.payment_failed', 'self_learning.plan_renewed']);
/** A saved log row can hold more than this page should show. */
const FACTS = ['days', 'startsAt', 'endsAt', 'planEndedAt', 'firstChargeAt', 'months', 'billingCycle', 'amountMinor', 'full', 'waiting', 'autopay', 'kind', 'inApp', 'email', 'method', 'razorpayPaymentId', 'reason', 'via'];
function only(from: Record<string, unknown>): PlanStudentEvent['facts'] {
  return Object.fromEntries(FACTS.flatMap((k) => { const v = from[k]; return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? [[k, v]] : []; }));
}
