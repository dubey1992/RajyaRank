import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type {
  AtRiskStudentView,
  RiskLevel,
  PerformanceOverview,
  PerformanceTrendPoint,
  SubjectPerformanceRow,
  InstitutionLeaderboardRow,
  StudentLeaderboardRow,
  StudentPerformanceDetail,
  LiveClassEngagementRow,
  AttemptRecordRow,
  AttemptRecordsPage,
  AttemptRecordFilters,
  TestRosterRow,
  SendAtRiskMessageInput,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizationService } from '../authz/authorization.service';
import { EntitlementService } from '../payments/entitlement.service';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { announcementEmail } from '../notifications/email-templates/engagement';
import { AppError } from '../common/errors/app-error';

const SCORED_STATUSES = ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] as const;

const RISK_RANK: Record<RiskLevel, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };

/** Aggregated product/academic/ops metrics for the admin dashboard.
 *  Read-only Prisma counts/aggregates — no raw data leaves the API. */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly entitlements: EntitlementService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  async overview() {
    const [
      students,
      activeStudents,
      staff,
      publishedLessons,
      pendingReview,
      attempts,
      completedAttempts,
      openDoubts,
      openTickets,
    ] = await Promise.all([
      this.prisma.user.count({ where: { kind: 'STUDENT', deletedAt: null } }),
      this.prisma.user.count({ where: { kind: 'STUDENT', status: 'ACTIVE', deletedAt: null } }),
      this.prisma.user.count({ where: { kind: 'STAFF', deletedAt: null } }),
      this.prisma.lessonVersion.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.lessonVersion.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } }),
      this.prisma.attempt.count(),
      this.prisma.attempt.count({ where: { submittedAt: { not: null } } }),
      this.prisma.doubt.count({ where: { status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
      this.prisma.supportTicket.count({ where: { status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
    ]);

    return {
      students,
      activeStudents,
      staff,
      publishedLessons,
      pendingReview,
      attempts,
      completedAttempts,
      openDoubts,
      openTickets,
    };
  }

  /** Super Admin revenue dashboard — combines the two direct-sale revenue
   *  streams that nothing previously summed together: student Orders/Payments
   *  (course + subscription-plan purchases) and institution InstitutionInvoices
   *  (platform licence fees). Deliberately excludes marketplace commission
   *  (Transfer.platformFeeMinor, shown separately in the existing "Platform
   *  Finance" card) — that's RajyaRank's cut of an institution's OWN course
   *  sales, a different revenue mechanism, not money paid directly to
   *  RajyaRank the way these two streams are. */
  async revenueOverview() {
    const now = new Date();
    const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const dayAgo = new Date(now.getTime() - 24 * 3_600_000);
    const twoDaysAgo = new Date(now.getTime() - 48 * 3_600_000);

    const [
      allStudentPayments,
      allInstitutionInvoices,
      recentStudentPayments,
      recentInstitutionInvoices,
      activeInstitutionSubs,
      activeStudentPlans,
      overdueInvoiceCount,
      institutionPlanRows,
      studentPlanRows,
      stalledTrials,
      overdueInvoiceRows,
      unpaidOrderRows,
    ] = await Promise.all([
      this.prisma.payment.aggregate({ _sum: { amountMinor: true }, where: { status: 'PAID' } }),
      // Demo institutions are excluded from every institution-revenue query
      // below (via subscription.organization / organization.isDemo) — a
      // sales-demo's token invoices/subscriptions must never inflate real
      // revenue numbers or show up as a stalled-trial/overdue-invoice alert.
      this.prisma.institutionInvoice.aggregate({ _sum: { totalMinor: true }, where: { status: 'PAID', subscription: { organization: { isDemo: false } } } }),
      this.prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: twelveMonthsAgo } }, select: { amountMinor: true, paidAt: true } }),
      this.prisma.institutionInvoice.findMany({ where: { status: 'PAID', paidAt: { gte: twelveMonthsAgo }, subscription: { organization: { isDemo: false } } }, select: { totalMinor: true, paidAt: true } }),
      this.prisma.organizationSubscription.count({ where: { status: 'ACTIVE', organization: { isDemo: false } } }),
      this.prisma.entitlement.count({ where: { status: 'ACTIVE', product: { kind: 'SUBSCRIPTION' }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } }),
      this.prisma.institutionInvoice.count({ where: { status: 'OVERDUE', subscription: { organization: { isDemo: false } } } }),
      this.prisma.organizationSubscription.findMany({ where: { status: 'ACTIVE', organization: { isDemo: false } }, select: { plan: { select: { nameHi: true, nameEn: true } } } }),
      this.prisma.entitlement.findMany({
        where: { status: 'ACTIVE', product: { kind: 'SUBSCRIPTION' }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        select: { product: { select: { titleHi: true, titleEn: true } } },
      }),
      this.prisma.organizationSubscription.findMany({
        where: { status: 'TRIALING', createdAt: { lt: twoDaysAgo }, organization: { isDemo: false } },
        select: { orgId: true, createdAt: true, organization: { select: { name: true } }, plan: { select: { nameEn: true } } },
        orderBy: { createdAt: 'asc' },
        take: 10,
      }),
      this.prisma.institutionInvoice.findMany({
        where: { status: 'OVERDUE', subscription: { organization: { isDemo: false } } },
        select: { id: true, invoiceNumber: true, totalMinor: true, dueAt: true, subscription: { select: { organization: { select: { name: true } } } } },
        orderBy: { dueAt: 'asc' },
        take: 10,
      }),
      this.prisma.order.findMany({
        where: { status: 'CREATED', createdAt: { lt: dayAgo } },
        select: { id: true, amountMinor: true, createdAt: true, user: { select: { displayName: true, email: true, phone: true } }, product: { select: { titleEn: true } } },
        orderBy: { createdAt: 'asc' },
        take: 10,
      }),
    ]);

    const recentInstitutionAmounts = recentInstitutionInvoices.map((i) => ({ amountMinor: i.totalMinor, paidAt: i.paidAt }));
    const sumInRange = (rows: { amountMinor: number; paidAt: Date | null }[], from: Date, to?: Date) =>
      rows.reduce((sum, r) => (!r.paidAt || r.paidAt < from || (to && r.paidAt >= to) ? sum : sum + r.amountMinor), 0);

    // Last 12 calendar months, oldest first, keyed YYYY-MM.
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(twelveMonthsAgo.getFullYear(), twelveMonthsAgo.getMonth() + i, 1);
      return { label: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), start: d, end: new Date(d.getFullYear(), d.getMonth() + 1, 1) };
    });
    const monthly = months.map((m) => ({
      month: m.label,
      studentRevenueMinor: sumInRange(recentStudentPayments, m.start, m.end),
      institutionRevenueMinor: sumInRange(recentInstitutionAmounts, m.start, m.end),
    }));

    const countBy = <T,>(rows: T[], keyOf: (row: T) => string) => {
      const map = new Map<string, number>();
      for (const row of rows) map.set(keyOf(row), (map.get(keyOf(row)) ?? 0) + 1);
      return map;
    };
    const institutionPlanCounts = countBy(institutionPlanRows, (r) => r.plan.nameEn);
    const institutionPlanMix = Array.from(institutionPlanCounts, ([nameEn, count]) => ({ nameEn, count }));
    const studentPlanCounts = countBy(studentPlanRows, (r) => r.product.titleEn);
    const studentPlanMix = Array.from(studentPlanCounts, ([titleEn, count]) => ({ titleEn, count }));

    const dayMs = 86_400_000;
    return {
      totalRevenueMinor: (allStudentPayments._sum.amountMinor ?? 0) + (allInstitutionInvoices._sum.totalMinor ?? 0),
      thisMonthRevenueMinor: sumInRange(recentStudentPayments, startOfThisMonth) + sumInRange(recentInstitutionAmounts, startOfThisMonth),
      lastMonthRevenueMinor:
        sumInRange(recentStudentPayments, startOfLastMonth, startOfThisMonth) + sumInRange(recentInstitutionAmounts, startOfLastMonth, startOfThisMonth),
      activeInstitutionSubs,
      activeStudentPlans,
      overdueInvoiceCount,
      monthly,
      institutionPlanMix,
      studentPlanMix,
      needsAttention: {
        stalledTrials: stalledTrials.map((s) => ({
          orgId: s.orgId,
          orgName: s.organization.name,
          planNameEn: s.plan.nameEn,
          sinceDays: Math.floor((now.getTime() - s.createdAt.getTime()) / dayMs),
        })),
        overdueInvoices: overdueInvoiceRows.map((i) => ({
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          orgName: i.subscription.organization.name,
          amountMinor: i.totalMinor,
          dueAt: i.dueAt.toISOString(),
        })),
        unpaidOrders: unpaidOrderRows.map((o) => ({
          id: o.id,
          buyer: o.user.displayName ?? o.user.email ?? o.user.phone ?? '—',
          product: o.product.titleEn,
          amountMinor: o.amountMinor,
          createdAt: o.createdAt.toISOString(),
        })),
      },
    };
  }

  /** Academic Head's institution snapshot — strictly scoped to their own org. */
  async institutionOverview(principal: Principal) {
    const orgId = principal.orgId;
    if (!orgId) throw AppError.permissionDenied('This overview is only available to institution staff.');

    const courseFilter = { topic: { chapter: { subject: { course: { orgId } } } } };
    const [staff, students, courses, lessonsPublished, lessonsPendingReview, tests, openDoubts, openTickets] = await Promise.all([
      this.prisma.user.count({ where: { kind: 'STAFF', orgId, deletedAt: null } }),
      this.prisma.user.count({ where: { kind: 'STUDENT', orgId, deletedAt: null } }),
      this.prisma.course.count({ where: { orgId, deletedAt: null } }),
      this.prisma.lessonVersion.count({ where: { status: 'PUBLISHED', lesson: courseFilter } }),
      this.prisma.lessonVersion.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] }, lesson: courseFilter } }),
      this.prisma.test.count({ where: { orgId, deletedAt: null } }),
      this.prisma.doubt.count({ where: { orgId, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
      this.prisma.supportTicket.count({ where: { orgId, status: { notIn: ['RESOLVED', 'CLOSED'] } } }),
    ]);

    return { staff, students, courses, lessonsPublished, lessonsPendingReview, tests, openDoubts, openTickets };
  }

  /** Institute Intervention Radar (Phase 3) — reads the worker's pre-
   *  aggregated StudentRiskSignal rows (never computed live across a whole
   *  roster, see readiness/mistake-dna's own single-student-only precedent
   *  for why). Org-scoped exactly like institutionOverview above, plus an
   *  explicit re-check that the org hasn't been suspended since this staff
   *  member's session started — the sweep itself already skips SUSPENDED
   *  orgs, this is defense in depth on the read path too. */
  async atRiskStudents(principal: Principal): Promise<AtRiskStudentView[]> {
    const orgId = principal.orgId;
    if (!orgId) throw AppError.permissionDenied('This view is only available to institution staff.');
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { status: true } });
    if (org?.status !== 'ACTIVE') return [];

    const rows = await this.prisma.studentRiskSignal.findMany({
      where: { orgId },
      include: { user: { select: { displayName: true, phone: true, studentProfile: { select: { fullName: true } } } } },
    });

    return rows
      .map((r) => ({
        studentId: r.studentId,
        name: r.user.studentProfile?.fullName ?? r.user.displayName ?? '',
        phone: r.user.phone ?? '',
        riskLevel: r.riskLevel,
        flags: r.flags as AtRiskStudentView['flags'],
        inactiveDays: r.inactiveDays,
        planAdherencePercent: r.planAdherencePercent,
        avgScoreRecentPercent: r.avgScoreRecentPercent,
        avgScorePriorPercent: r.avgScorePriorPercent,
        dominantMistakeType: r.dominantMistakeType,
        attendancePercent: r.attendancePercent,
        computedAt: r.computedAt.toISOString(),
      }))
      .sort((a, b) => RISK_RANK[a.riskLevel] - RISK_RANK[b.riskLevel] || b.computedAt.localeCompare(a.computedAt));
  }

  /** Intervention Radar's "Message" action (Phase 2) — a staff member's
   *  one-to-one nudge to a flagged student. The StudentRiskSignal lookup is
   *  both "does this student exist" AND "is this student actually in my own
   *  org's radar" in one check — a staff member can't message an arbitrary
   *  user id, only one already surfaced by their own atRiskStudents() above. */
  async sendAtRiskMessage(principal: Principal, studentId: string, dto: SendAtRiskMessageInput): Promise<{ sent: true }> {
    const orgId = principal.orgId;
    if (!orgId) throw AppError.permissionDenied('This action is only available to institution staff.');
    const signal = await this.prisma.studentRiskSignal.findFirst({ where: { studentId, orgId } });
    if (!signal) throw AppError.notFound('Student not found.');

    const titleHi = 'आपके संस्थान से एक संदेश';
    const titleEn = 'A message from your institute';
    await this.notifications.emit({
      userId: studentId,
      category: 'STAFF_MESSAGE',
      titleHi,
      titleEn,
      bodyHi: dto.bodyHi,
      bodyEn: dto.bodyEn,
      email: (locale) => announcementEmail(locale, titleHi, titleEn, dto.bodyHi, dto.bodyEn),
    });
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'at_risk.message_sent',
      targetType: 'User',
      targetId: studentId,
      result: 'SUCCESS',
    });
    return { sent: true };
  }

  /** Content pipeline breakdown — org-scoped for an institution's Content
   *  Admin/Academic Head, platform-wide for the platform Content Admin (no orgId). */
  async contentPipeline(principal: Principal) {
    const orgId = principal.orgId;
    const courseFilter = orgId ? { topic: { chapter: { subject: { course: { orgId } } } } } : {};
    // Question's course lives one hop closer (subject -> course, no
    // topic/chapter) than Lesson's, so it needs its own filter shape — and,
    // unlike lesson/course/test above, this was previously missing BOTH the
    // org scope (an Academic Head saw every institute's pending count, not
    // just their own) and deletedAt (soft-deleted questions kept counting
    // forever, e.g. after a bulk-delete). UNDER_REVIEW is included alongside
    // DRAFT/SUBMITTED since content.approve only acts on UNDER_REVIEW — a
    // question sitting there is still "pending approval", not done.
    const questionFilter = { deletedAt: null, ...(orgId ? { subject: { course: { orgId } } } : {}) };
    const [draft, submittedOrUnderReview, correctionRequired, approved, published, archivedOrRejected, courses, tests, questionsPending] =
      await Promise.all([
        this.prisma.lessonVersion.count({ where: { status: 'DRAFT', lesson: courseFilter } }),
        this.prisma.lessonVersion.count({ where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] }, lesson: courseFilter } }),
        this.prisma.lessonVersion.count({ where: { status: 'CORRECTION_REQUIRED', lesson: courseFilter } }),
        this.prisma.lessonVersion.count({ where: { status: { in: ['APPROVED', 'READY_TO_PUBLISH', 'SCHEDULED'] }, lesson: courseFilter } }),
        this.prisma.lessonVersion.count({ where: { status: 'PUBLISHED', lesson: courseFilter } }),
        this.prisma.lessonVersion.count({ where: { status: { in: ['ARCHIVED', 'REJECTED'] }, lesson: courseFilter } }),
        this.prisma.course.count({ where: { deletedAt: null, ...(orgId ? { orgId } : {}) } }),
        this.prisma.test.count({ where: { deletedAt: null, ...(orgId ? { orgId } : {}) } }),
        this.prisma.questionVersion.count({ where: { status: { in: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'] }, question: questionFilter } }),
      ]);

    return { draft, submittedOrUnderReview, correctionRequired, approved, published, archivedOrRejected, courses, tests, questionsPending };
  }

  /** Academic Reviewer's queue snapshot — pending count matches their exact
   *  scope-filtered review queue (same policy-engine filter as the queue itself). */
  async reviewOverview(principal: Principal) {
    const candidates = await this.prisma.lessonVersion.findMany({
      where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } },
      select: {
        status: true,
        lesson: { select: { topic: { select: { chapter: { select: { subject: true } } } } } },
      },
      take: 500,
    });
    let submitted = 0;
    let underReview = 0;
    for (const v of candidates) {
      const subject = v.lesson.topic.chapter.subject;
      const inScope = this.authz.check(principal, 'content.review', {
        type: 'content',
        status: v.status,
        scope: { subjectId: subject.id, courseId: subject.courseId },
      }).allow;
      if (!inScope) continue;
      if (v.status === 'SUBMITTED') submitted += 1;
      else underReview += 1;
    }

    const weekAgo = new Date(Date.now() - 7 * 86_400_000);
    const [approvedByMeTotal, approvedByMeThisWeek, openDoubts] = await Promise.all([
      this.prisma.lessonVersion.count({ where: { approvedBy: principal.userId } }),
      this.prisma.lessonVersion.count({ where: { approvedBy: principal.userId, approvedAt: { gte: weekAgo } } }),
      this.prisma.doubt.count({
        where: {
          status: { notIn: ['RESOLVED', 'CLOSED'] },
          ...(principal.orgId ? { orgId: principal.orgId } : {}),
        },
      }),
    ]);

    return { pendingReview: submitted + underReview, submitted, underReview, approvedByMeTotal, approvedByMeThisWeek, openDoubts };
  }

  // ── Student & Institution Performance Reports ───────────────────────────
  // Backed by StudentPerformanceSnapshot/StudentSubjectPerformance, both
  // incrementally upserted in student-tests.service.ts#submit — these are
  // cheap groupBy/aggregate reads over small flat tables, never a live loop
  // over raw Attempt/AttemptAnswer rows. Every platform-wide query (no orgId)
  // excludes demo orgs, same convention as revenueOverview above.

  private pct(numerator: number, denominator: number): number | null {
    return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null;
  }

  /** Platform-wide scope must include independent (no-org) students, not just
   *  exclude demo orgs — a naive `{ organization: { isDemo: false } }` filter
   *  on a nullable relation silently drops every student with orgId=null. */
  private snapshotScope(orgId: string | undefined) {
    return orgId ? { orgId } : { OR: [{ orgId: null }, { organization: { isDemo: false } }] };
  }
  private attemptStudentScope(orgId: string | undefined) {
    return orgId ? { orgId } : { OR: [{ orgId: null }, { org: { isDemo: false } }] };
  }

  async performanceOverview(principal: Principal): Promise<PerformanceOverview> {
    const orgId = principal.orgId;
    const snapshotScope = this.snapshotScope(orgId);
    const studentScope = this.attemptStudentScope(orgId);
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);
    const priorWeekAgo = new Date(Date.now() - 14 * 86_400_000);

    const [agg, studentsAssessed, passFailRows, recentAgg, priorAgg] = await Promise.all([
      this.prisma.studentPerformanceSnapshot.aggregate({ where: snapshotScope, _sum: { totalAttempts: true, totalScore: true, totalMaxScore: true } }),
      this.prisma.studentPerformanceSnapshot.count({ where: snapshotScope }),
      // Pass rate needs each test's own passingScore (not a fixed threshold),
      // so this is a bounded flat select (newest 5000 submitted attempts in
      // scope, matching reviewOverview's own take-bound style above) rather
      // than a single aggregate — Prisma can't compare two columns of the
      // same row in a `where` clause.
      this.prisma.attempt.findMany({
        where: { status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] }, student: studentScope },
        select: { score: true, testVersion: { select: { passingScore: true } } },
        orderBy: { submittedAt: 'desc' },
        take: 5000,
      }),
      this.prisma.attempt.aggregate({ where: { submittedAt: { gte: weekAgo }, student: studentScope }, _sum: { score: true, maxScore: true } }),
      this.prisma.attempt.aggregate({ where: { submittedAt: { gte: priorWeekAgo, lt: weekAgo }, student: studentScope }, _sum: { score: true, maxScore: true } }),
    ]);

    const gradable = passFailRows.filter((a) => a.testVersion.passingScore !== null);
    const passed = gradable.filter((a) => (a.score ?? 0) >= (a.testVersion.passingScore as number)).length;

    return {
      totalStudentsAssessed: studentsAssessed,
      totalAttempts: agg._sum.totalAttempts ?? 0,
      avgScorePercent: this.pct(agg._sum.totalScore ?? 0, agg._sum.totalMaxScore ?? 0),
      passRatePercent: this.pct(passed, gradable.length),
      // "This week" vs. "a week before that" — what the dashboard's trend
      // arrow (▲/▼) compares against, same two-window shape as
      // revenueOverview's thisMonth/lastMonth delta above.
      avgScorePercentPrior: this.pct(priorAgg._sum.score ?? 0, priorAgg._sum.maxScore ?? 0),
      avgScorePercentRecent: this.pct(recentAgg._sum.score ?? 0, recentAgg._sum.maxScore ?? 0),
    };
  }

  async performanceTrend(principal: Principal): Promise<PerformanceTrendPoint[]> {
    const studentScope = this.attemptStudentScope(principal.orgId);
    const twelveWeeksAgo = new Date(Date.now() - 12 * 7 * 86_400_000);

    const attempts = await this.prisma.attempt.findMany({
      where: { submittedAt: { gte: twelveWeeksAgo }, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] }, student: studentScope },
      select: { score: true, maxScore: true, submittedAt: true },
    });

    const weeks = Array.from({ length: 12 }, (_, i) => {
      const start = new Date(twelveWeeksAgo.getTime() + i * 7 * 86_400_000);
      return { start, end: new Date(start.getTime() + 7 * 86_400_000) };
    });

    return weeks.map((w) => {
      const inWeek = attempts.filter((a) => a.submittedAt && a.submittedAt >= w.start && a.submittedAt < w.end);
      const sumScore = inWeek.reduce((s, a) => s + (a.score ?? 0), 0);
      const sumMax = inWeek.reduce((s, a) => s + a.maxScore, 0);
      return { weekStart: w.start.toISOString().slice(0, 10), avgScorePercent: this.pct(sumScore, sumMax), attempts: inWeek.length };
    });
  }

  async performanceBySubject(principal: Principal): Promise<SubjectPerformanceRow[]> {
    const rows = await this.prisma.studentSubjectPerformance.groupBy({
      by: ['subjectId'],
      where: this.snapshotScope(principal.orgId),
      _sum: { attemptsCount: true, correctCount: true },
    });
    if (rows.length === 0) return [];
    const subjects = await this.prisma.subject.findMany({
      where: { id: { in: rows.map((r) => r.subjectId) } },
      select: { id: true, nameEn: true, nameHi: true },
    });
    const subjectById = new Map(subjects.map((s) => [s.id, s]));
    return rows
      .map((r) => {
        const subject = subjectById.get(r.subjectId);
        return {
          subjectId: r.subjectId,
          subjectNameEn: subject?.nameEn ?? '—',
          subjectNameHi: subject?.nameHi ?? '—',
          accuracyPercent: this.pct(r._sum.correctCount ?? 0, r._sum.attemptsCount ?? 0),
          attemptCount: r._sum.attemptsCount ?? 0,
        };
      })
      .sort((a, b) => b.attemptCount - a.attemptCount);
  }

  /** Super Admin only — a platform-wide ranking across institutions would be
   *  meaningless (and a privacy overreach) for an Academic Head to see. */
  async institutionLeaderboard(principal: Principal): Promise<InstitutionLeaderboardRow[]> {
    if (principal.orgId) throw AppError.permissionDenied('Institution leaderboard is a platform-wide view.');

    const rows = await this.prisma.studentPerformanceSnapshot.groupBy({
      by: ['orgId'],
      where: { orgId: { not: null }, organization: { isDemo: false } },
      _sum: { totalScore: true, totalMaxScore: true, totalAttempts: true },
      _count: { studentId: true },
    });
    if (rows.length === 0) return [];
    const orgs = await this.prisma.organization.findMany({
      where: { id: { in: rows.map((r) => r.orgId as string) } },
      select: { id: true, name: true },
    });
    const orgById = new Map(orgs.map((o) => [o.id, o]));
    return rows
      .map((r) => ({
        orgId: r.orgId as string,
        orgName: orgById.get(r.orgId as string)?.name ?? '—',
        studentsAssessed: r._count.studentId,
        avgScorePercent: this.pct(r._sum.totalScore ?? 0, r._sum.totalMaxScore ?? 0),
        totalAttempts: r._sum.totalAttempts ?? 0,
      }))
      .sort((a, b) => (b.avgScorePercent ?? -1) - (a.avgScorePercent ?? -1));
  }

  /** Org-scoped only — Super Admin drills into one institution at a time via
   *  institutionLeaderboard rather than a single platform-wide student rank. */
  async studentLeaderboard(principal: Principal): Promise<StudentLeaderboardRow[]> {
    const orgId = principal.orgId;
    if (!orgId) throw AppError.permissionDenied('This view is only available to institution staff.');

    const rows = await this.prisma.studentPerformanceSnapshot.findMany({
      where: { orgId },
      include: { user: { select: { displayName: true, studentProfile: { select: { fullName: true } } } } },
      orderBy: { totalScore: 'desc' },
      take: 50,
    });
    return rows
      .map((r) => ({
        studentId: r.studentId,
        name: r.user.studentProfile?.fullName ?? r.user.displayName ?? '—',
        avgScorePercent: this.pct(r.totalScore, r.totalMaxScore),
        totalAttempts: r.totalAttempts,
        lastAttemptAt: r.lastAttemptAt?.toISOString() ?? null,
      }))
      .sort((a, b) => (b.avgScorePercent ?? -1) - (a.avgScorePercent ?? -1));
  }

  /** Super Admin: any student. Academic Head: only a student in their own
   *  org — explicit ownership check, matching atRiskStudents' defense-in-
   *  depth style rather than trusting the list endpoint already filtered. */
  async studentPerformanceDetail(principal: Principal, studentId: string): Promise<StudentPerformanceDetail> {
    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { orgId: true, displayName: true, studentProfile: { select: { fullName: true } } },
    });
    if (!student) throw AppError.notFound('Student not found.');
    if (principal.orgId && student.orgId !== principal.orgId) {
      throw AppError.permissionDenied('This student is not in your institution.');
    }

    const [snapshot, subjects, recentAttempts, weakConcepts] = await Promise.all([
      this.prisma.studentPerformanceSnapshot.findUnique({ where: { studentId } }),
      this.performanceBySubjectForStudent(studentId),
      // A short, recent-first sample — the full, filterable/paginated history
      // lives in the Test Records report (attemptRecords below), linked from
      // this page rather than duplicated here.
      this.prisma.attempt.findMany({
        where: { studentId, status: { in: [...SCORED_STATUSES] } },
        orderBy: { submittedAt: 'desc' },
        take: 25,
        select: { id: true, score: true, maxScore: true, submittedAt: true, testVersion: { select: { test: { select: { titleEn: true } } } } },
      }),
      this.prisma.studentConceptMastery.findMany({
        where: { studentId },
        include: { concept: { select: { nameEn: true } } },
        orderBy: { attemptsCount: 'desc' },
        take: 200,
      }),
    ]);

    return {
      studentId,
      name: student.studentProfile?.fullName ?? student.displayName ?? '—',
      avgScorePercent: snapshot ? this.pct(snapshot.totalScore, snapshot.totalMaxScore) : null,
      totalAttempts: snapshot?.totalAttempts ?? 0,
      recentAttempts: recentAttempts.map((a) => ({
        attemptId: a.id,
        testTitleEn: a.testVersion.test.titleEn,
        scorePercent: a.score !== null ? this.pct(a.score, a.maxScore) : null,
        submittedAt: a.submittedAt?.toISOString() ?? null,
      })),
      subjects,
      weakConcepts: weakConcepts
        .map((m) => ({
          conceptId: m.conceptId,
          conceptNameEn: m.concept.nameEn,
          accuracyPercent: this.pct(m.correctCount, m.attemptsCount),
          attemptsCount: m.attemptsCount,
        }))
        .filter((c) => c.accuracyPercent !== null && c.accuracyPercent < 60)
        .sort((a, b) => (a.accuracyPercent ?? 0) - (b.accuracyPercent ?? 0))
        .slice(0, 10),
    };
  }

  private async performanceBySubjectForStudent(studentId: string): Promise<SubjectPerformanceRow[]> {
    const rows = await this.prisma.studentSubjectPerformance.findMany({
      where: { studentId },
      include: { subject: { select: { nameEn: true, nameHi: true } } },
    });
    return rows
      .map((r) => ({
        subjectId: r.subjectId,
        subjectNameEn: r.subject.nameEn,
        subjectNameHi: r.subject.nameHi,
        accuracyPercent: this.pct(r.correctCount, r.attemptsCount),
        attemptCount: r.attemptsCount,
      }))
      .sort((a, b) => b.attemptCount - a.attemptCount);
  }

  /** Live Classes engagement — the most recent ended classes in scope
   *  (Super Admin: platform-wide; Academic Head: their own org only, same
   *  principal.orgId branch as performanceOverview above). Live-queried, not
   *  a precomputed snapshot — matches performanceTrend's pattern, since
   *  live-class volume is low by design. entitledCount reuses
   *  EntitlementService.entitledUserIdsForCourse (same shared method the
   *  T-15 reminder and reschedule/cancel notifications use), one call per
   *  distinct course among the recent classes rather than per class. */
  async liveClassEngagement(principal: Principal): Promise<LiveClassEngagementRow[]> {
    const classes = await this.prisma.liveClass.findMany({
      where: {
        deletedAt: null,
        status: 'SCHEDULED',
        orgId: principal.orgId ?? undefined,
        startsAt: { lt: new Date() }, // already started — a stable "ended" proxy good enough for a recent-classes list; exact end is startsAt+durationMinutes, checked below
      },
      orderBy: { startsAt: 'desc' },
      take: 20,
      include: { course: { select: { examId: true } }, attendees: { select: { joinedAt: true, lastSeenAt: true } } },
    });
    const ended = classes.filter((c) => c.startsAt.getTime() + c.durationMinutes * 60_000 <= Date.now());

    const entitledCountByCourse = new Map<string, number>();
    for (const c of ended) {
      if (entitledCountByCourse.has(c.courseId)) continue;
      const ids = await this.entitlements.entitledUserIdsForCourse(c.courseId, c.course.examId);
      entitledCountByCourse.set(c.courseId, ids.length);
    }

    return ended.map((c) => {
      const entitledCount = entitledCountByCourse.get(c.courseId) ?? 0;
      const durations = c.attendees.map((a) => (a.lastSeenAt.getTime() - a.joinedAt.getTime()) / 60_000);
      const avgDurationMinutes = durations.length ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length) : null;
      return {
        id: c.id,
        titleHi: c.titleHi,
        titleEn: c.titleEn,
        startsAt: c.startsAt.toISOString(),
        attendeeCount: c.attendees.length,
        entitledCount,
        attendanceRatePercent: this.pct(c.attendees.length, entitledCount),
        avgDurationMinutes,
      };
    });
  }

  // ── Test Records — "all students' mock/test attempt records" ───────────
  // Org-scoped for Academic Head (forced to their own org, filters.orgId is
  // ignored for them), optionally org-filtered for Super Admin. Covers every
  // TestType, not just FULL_MOCK — an institute asked specifically about
  // mock tests, but the underlying Attempt data and this query are identical
  // for every type, so there's no reason to hard-code one kind.

  private attemptRecordsWhere(principal: Principal, filters: AttemptRecordFilters): Prisma.AttemptWhereInput {
    const orgId = principal.orgId ?? filters.orgId;
    // Merged into ONE `student` relation filter, never two separate spreads
    // of a `student` key — object-spreading two of those would silently let
    // the later one clobber the earlier (e.g. a name search erasing the org
    // scope entirely, leaking every institute's matching students).
    const studentWhere: Prisma.UserWhereInput = {
      ...(orgId ? { orgId } : {}),
      ...(filters.q
        ? {
            OR: [
              { displayName: { contains: filters.q, mode: 'insensitive' as const } },
              { studentProfile: { fullName: { contains: filters.q, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
    return {
      status: { in: [...SCORED_STATUSES] },
      ...(filters.studentId ? { studentId: filters.studentId } : {}),
      ...(Object.keys(studentWhere).length > 0 ? { student: studentWhere } : {}),
      ...(filters.testType ? { testVersion: { test: { type: filters.testType } } } : {}),
      ...(filters.from || filters.to
        ? {
            submittedAt: {
              ...(filters.from ? { gte: new Date(filters.from) } : {}),
              ...(filters.to ? { lte: new Date(filters.to) } : {}),
            },
          }
        : {}),
    };
  }

  private toAttemptRecordRow(a: {
    id: string;
    studentId: string;
    score: number | null;
    maxScore: number;
    submittedAt: Date | null;
    student: { displayName: string | null; studentProfile: { fullName: string | null } | null };
    testVersion: { id: string; passingScore: number | null; test: { titleEn: string; type: string } };
  }): AttemptRecordRow {
    return {
      attemptId: a.id,
      studentId: a.studentId,
      studentName: a.student.studentProfile?.fullName ?? a.student.displayName ?? '—',
      testVersionId: a.testVersion.id,
      testTitleEn: a.testVersion.test.titleEn,
      testType: a.testVersion.test.type as AttemptRecordRow['testType'],
      score: a.score ?? 0,
      maxScore: a.maxScore,
      scorePercent: a.score !== null ? this.pct(a.score, a.maxScore) : null,
      passed:
        a.testVersion.passingScore != null && a.maxScore > 0 && a.score !== null
          ? (a.score / a.maxScore) * 100 >= a.testVersion.passingScore
          : null,
      submittedAt: a.submittedAt?.toISOString() ?? null,
    };
  }

  async attemptRecords(principal: Principal, filters: AttemptRecordFilters): Promise<AttemptRecordsPage> {
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 25));
    const where = this.attemptRecordsWhere(principal, filters);
    const select = {
      id: true,
      studentId: true,
      score: true,
      maxScore: true,
      submittedAt: true,
      student: { select: { displayName: true, studentProfile: { select: { fullName: true } } } },
      testVersion: { select: { id: true, passingScore: true, test: { select: { titleEn: true, type: true } } } },
    } satisfies Prisma.AttemptSelect;

    const [rows, total] = await Promise.all([
      this.prisma.attempt.findMany({ where, orderBy: { submittedAt: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, select }),
      this.prisma.attempt.count({ where }),
    ]);

    return { items: rows.map((r) => this.toAttemptRecordRow(r)), total, page, pageSize };
  }

  /** Same filters as attemptRecords, unpaginated (capped at 5000 rows — an
   *  institute's full export, not a platform-wide dump) for CSV export. */
  async attemptRecordsCsv(principal: Principal, filters: AttemptRecordFilters): Promise<string> {
    const where = this.attemptRecordsWhere(principal, filters);
    const rows = await this.prisma.attempt.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      take: 5000,
      select: {
        id: true,
        studentId: true,
        score: true,
        maxScore: true,
        submittedAt: true,
        student: { select: { displayName: true, studentProfile: { select: { fullName: true } } } },
        testVersion: { select: { id: true, passingScore: true, test: { select: { titleEn: true, type: true } } } },
      },
    });
    const records = rows.map((r) => this.toAttemptRecordRow(r));
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = ['Student', 'Test', 'Type', 'Score', 'Max Score', 'Score %', 'Passed', 'Submitted At'];
    const lines = records.map((r) =>
      [
        escape(r.studentName),
        escape(r.testTitleEn),
        r.testType,
        r.score,
        r.maxScore,
        r.scorePercent ?? '',
        r.passed === null ? '' : r.passed ? 'Yes' : 'No',
        r.submittedAt ?? '',
      ].join(','),
    );
    return [header.join(','), ...lines].join('\n');
  }

  /** One test's full roster, with rank/percentile computed against ALL
   *  platform-wide attempts on this test version (not just the viewer's
   *  institute) — see TestRosterRow's doc comment for why that scope must
   *  match the student's own result page exactly. */
  async testRoster(principal: Principal, testVersionId: string): Promise<TestRosterRow[]> {
    const tv = await this.prisma.testVersion.findUnique({
      where: { id: testVersionId },
      select: { passingScore: true, test: { select: { orgId: true, titleEn: true, type: true } } },
    });
    if (!tv) throw AppError.notFound('Test not found.');
    if (principal.orgId && tv.test.orgId !== principal.orgId) {
      throw AppError.permissionDenied('This test is not in your institution.');
    }

    const peers = await this.prisma.attempt.findMany({
      where: { testVersionId, status: { in: [...SCORED_STATUSES] } },
      select: {
        id: true,
        studentId: true,
        score: true,
        maxScore: true,
        submittedAt: true,
        student: { select: { orgId: true, displayName: true, studentProfile: { select: { fullName: true } } } },
      },
    });

    const scores = peers.map((p) => p.score ?? 0);
    const totalAttempts = peers.length;
    const inScope = principal.orgId ? peers.filter((p) => p.student.orgId === principal.orgId) : peers;

    return inScope
      .map((p) => {
        const myScore = p.score ?? 0;
        const higher = scores.filter((s) => s > myScore).length;
        const lower = scores.filter((s) => s < myScore).length;
        const passed =
          tv.passingScore != null && p.maxScore > 0 ? (myScore / p.maxScore) * 100 >= tv.passingScore : null;
        return {
          attemptId: p.id,
          studentId: p.studentId,
          studentName: p.student.studentProfile?.fullName ?? p.student.displayName ?? '—',
          testVersionId,
          testTitleEn: tv.test.titleEn,
          testType: tv.test.type as TestRosterRow['testType'],
          score: myScore,
          maxScore: p.maxScore,
          scorePercent: this.pct(myScore, p.maxScore),
          passed,
          submittedAt: p.submittedAt?.toISOString() ?? null,
          rank: higher + 1,
          percentile: totalAttempts > 1 ? Math.round((lower / totalAttempts) * 100) : null,
          totalAttempts,
        };
      })
      .sort((a, b) => a.rank - b.rank);
  }
}
