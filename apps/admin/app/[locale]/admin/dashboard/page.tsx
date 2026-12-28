import Link from 'next/link';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { showsMergedContent, showsMergedStudents, showsMergedTests } from '@/lib/nav';
import { AnalyticsCards, type Overview } from '@/components/AnalyticsCards';
import { RevenueDashboard, type RevenueOverview } from '@/components/RevenueDashboard';
import { InstitutionOverviewCards } from '@/components/InstitutionOverviewCards';
import { ContentPipelineCards, type ContentPipelineOverview } from '@/components/ContentPipelineCards';
import { ReviewOverviewCards, type ReviewOverview } from '@/components/ReviewOverviewCards';
import { PerformanceDashboard } from '@/components/PerformanceDashboard';
import { PerformanceMetricsCards } from '@/components/PerformanceMetricsCards';
import { GettingStartedChecklist } from '@/components/GettingStartedChecklist';
import { can, isPaused } from '@/lib/permissions';
import type {
  OrganizationView,
  SettlementSummaryView,
  InstitutionEarningsView,
  InstitutionOverview,
  PerformanceOverview,
  PerformanceTrendPoint,
  SubjectPerformanceRow,
  InstitutionLeaderboardRow,
  StudentLeaderboardRow,
  TestListItem,
  ClientPerformanceOverview,
} from '@rajyarank/contracts';

function rupees(minor: number) {
  return `₹${(minor / 100).toLocaleString('en-IN')}`;
}

export const dynamic = 'force-dynamic';

export default async function AdminDashboard(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const cookie = (await cookies()).toString();
  const isSuper = me.roleKeys.includes('SUPER_ADMIN');
  // Org-scoped, permission-driven (not a role-name literal) — matches each
  // endpoint's own gate exactly, so a Permission Matrix edit is reflected here
  // too: /admin/staff + institution-overview require user.manage. Institution
  // earnings (isOrgAcademicHead, below) is the one exception — deliberately
  // role-checked, since course.manage is too broad for it.
  const isOrgUserManager = can(me, 'user.manage') && !!me.orgId;
  const isOrgCourseManager = can(me, 'course.manage') && !!me.orgId;
  const showsInstitutionSection = isOrgUserManager || isOrgCourseManager;
  // Institution earnings specifically is role-checked, not permission-checked
  // — course.manage alone is too broad (Content Admin holds it too, for
  // unrelated course-management reasons, and has no business seeing
  // institution payment data). Matches the `roles` restriction on
  // SettlementsAcademicController's earnings route. Deliberately a narrower
  // flag than isOrgCourseManager/showsInstitutionSection above, which still
  // correctly cover the rest of the institution snapshot (student/course
  // counts) for Content Admin.
  const isOrgAcademicHead = me.roleKeys.includes('ACADEMIC_HEAD') && !!me.orgId;
  // content.edit_all is held by both ACADEMIC_HEAD and CONTENT_ADMIN — the
  // endpoint itself scopes to the actor's org when present, platform-wide
  // otherwise, so one flag correctly serves both roles.
  const showsContentPipeline = can(me, 'content.edit_all');
  const isReviewer = can(me, 'content.review');
  // Super Admin (no orgId) gets the institution leaderboard; Academic Head
  // (has orgId) gets the student leaderboard instead — same orgId-branch the
  // backend itself enforces (institutionLeaderboard 403s if orgId is set,
  // studentLeaderboard 403s if it's absent), so this mirrors it rather than
  // guessing which one would succeed.
  const showsReports = can(me, 'reports.view');
  // OL-10 part 4: same audience as the platform metrics card below, and off
  // by default behind its own switch until there's real traffic to show.
  const showsClientPerformance = can(me, 'audit.view') && !isPaused(me, 'perf_metrics');

  const [orgs, overview, revenueOverview, institution, contentPipeline, reviewOverview, financeSummary, institutionEarnings, perfOverview, perfTrend, perfBySubject, institutionLeaderboard, studentLeaderboard, ownTests, clientPerformance] = await Promise.all([
    isSuper ? apiFetchServer<OrganizationView[]>('/admin/organizations', cookie) : Promise.resolve(null),
    can(me, 'audit.view') ? apiFetchServer<Overview>('/admin/analytics/overview', cookie) : Promise.resolve(null),
    can(me, 'payment.manage') ? apiFetchServer<RevenueOverview>('/admin/analytics/revenue-overview', cookie) : Promise.resolve(null),
    isOrgUserManager ? apiFetchServer<InstitutionOverview>('/admin/analytics/institution-overview', cookie) : Promise.resolve(null),
    showsContentPipeline ? apiFetchServer<ContentPipelineOverview>('/admin/analytics/content-pipeline', cookie) : Promise.resolve(null),
    isReviewer ? apiFetchServer<ReviewOverview>('/admin/analytics/review-overview', cookie) : Promise.resolve(null),
    can(me, 'org.manage') ? apiFetchServer<SettlementSummaryView>('/admin/settlements/summary', cookie) : Promise.resolve(null),
    isOrgAcademicHead ? apiFetchServer<InstitutionEarningsView>('/academic/settlements/earnings', cookie) : Promise.resolve(null),
    showsReports ? apiFetchServer<PerformanceOverview>('/admin/analytics/performance-overview', cookie) : Promise.resolve(null),
    showsReports ? apiFetchServer<PerformanceTrendPoint[]>('/admin/analytics/performance-trend', cookie) : Promise.resolve(null),
    showsReports ? apiFetchServer<SubjectPerformanceRow[]>('/admin/analytics/performance-by-subject', cookie) : Promise.resolve(null),
    showsReports && isSuper ? apiFetchServer<InstitutionLeaderboardRow[]>('/admin/analytics/institution-leaderboard', cookie) : Promise.resolve(null),
    showsReports && !isSuper ? apiFetchServer<StudentLeaderboardRow[]>('/admin/analytics/student-leaderboard', cookie) : Promise.resolve(null),
    // Getting-started checklist's "first test published" step — same
    // endpoint Manage Tests/Mock Tests already call, filtered client-side
    // for PUBLISHED since the route has no status query param.
    isOrgAcademicHead ? apiFetchServer<TestListItem[]>('/staff/tests', cookie) : Promise.resolve(null),
    showsClientPerformance ? apiFetchServer<ClientPerformanceOverview>('/admin/analytics/client-performance', cookie) : Promise.resolve(null),
  ]);

  // Getting-started checklist inputs. The first four reuse the
  // institution-overview aggregate already fetched above for the snapshot
  // cards — no extra calls. Scoped to the Academic Head specifically: they
  // own the full org setup (course, staff, students), unlike a Content Admin
  // who joins an org that's already live.
  const hasPublishedTest = (ownTests ?? []).some((t) => t.currentVersion?.status === 'PUBLISHED');
  const studentsHref = showsMergedStudents(me) ? '/admin/manage-students' : '/admin/students';
  const testsHref = showsMergedTests(me) ? '/admin/manage-tests' : can(me, 'test.create') ? '/admin/mock-tests' : '/admin/question-bank';

  const quickLinks: { href: string; label: string; show: boolean }[] = [
    { href: '/admin/staff', label: hi ? 'स्टाफ़' : 'Staff', show: can(me, 'user.manage') },
    { href: '/admin/courses', label: hi ? 'कोर्स' : 'Courses', show: can(me, 'course.manage') },
    { href: showsMergedContent(me) ? '/admin/manage-content' : '/admin/content', label: hi ? 'कंटेंट' : 'Content', show: can(me, 'content.edit_all') || can(me, 'content.review') },
    { href: '/admin/question-bank', label: hi ? 'प्रश्न बैंक' : 'Question Bank', show: can(me, 'question.create') },
    // Support Agent + Super Admin only — matches Shell.tsx's nav gate and
    // support/page.tsx's own access check, not the broader support.manage
    // permission (still held by Academic Head for Customer Lookup/Ratings).
    { href: '/admin/support', label: hi ? 'सहायता' : 'Support', show: me.roleKeys.includes('SUPPORT_AGENT') || isSuper },
  ];

  return (
    <Shell me={me} locale={locale} title={hi ? 'प्रशासन' : 'Administration'}>
      {/* Super Admin: institutions directory summary */}
      {isSuper ? (
        <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-5">
          <div>
            <div className="text-xs font-extrabold uppercase text-muted">{hi ? 'संस्थान' : 'Institutions'}</div>
            <div className="text-2xl font-black text-navy-900">{orgs?.length ?? 0}</div>
          </div>
          <Link href={`/${locale}/admin/organizations`} className="rounded-md bg-orange-500 px-4 py-2 text-sm font-extrabold text-white hover:bg-orange-600">
            {hi ? 'संस्थान प्रबंधित करें' : 'Manage institutions'}
          </Link>
        </section>
      ) : null}

      {/* Super Admin: combined revenue dashboard (student + institution direct sales) */}
      {revenueOverview ? <RevenueDashboard data={revenueOverview} locale={locale} /> : null}

      {/* Super Admin: platform finance summary (institution subscriptions + marketplace commission) */}
      {financeSummary ? (
        <section className="mb-6 rounded-lg border border-line bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-black text-navy-900">{hi ? 'मंच वित्त' : 'Platform Finance'}</h2>
            <div className="flex gap-2">
              <Link href={`/${locale}/admin/billing/plans?tab=billing`} className="rounded-md border border-line px-3 py-1.5 text-xs font-extrabold text-navy-900 hover:bg-surface-soft">{hi ? 'बिलिंग' : 'Billing'}</Link>
              <Link href={`/${locale}/admin/organizations?tab=settlements`} className="rounded-md border border-line px-3 py-1.5 text-xs font-extrabold text-navy-900 hover:bg-surface-soft">{hi ? 'निपटान' : 'Settlements'}</Link>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-md border border-line bg-surface-soft p-3">
              <div className="text-xs font-extrabold uppercase text-muted">{hi ? 'मंच राजस्व' : 'Platform revenue'}</div>
              <div className="mt-1 text-xl font-black text-navy-950">{rupees(financeSummary.platformRevenueMinor)}</div>
            </div>
            <div className="rounded-md border border-line bg-surface-soft p-3">
              <div className="text-xs font-extrabold uppercase text-muted">{hi ? 'संस्थान देय' : 'Institution payable'}</div>
              <div className="mt-1 text-xl font-black text-navy-950">{rupees(financeSummary.institutionPayableMinor)}</div>
            </div>
            <div className="rounded-md border border-line bg-surface-soft p-3">
              <div className="text-xs font-extrabold uppercase text-muted">{hi ? 'रिज़र्व होल्ड' : 'Reserve held'}</div>
              <div className="mt-1 text-xl font-black text-navy-950">{rupees(financeSummary.reserveHeldMinor)}</div>
            </div>
          </div>
        </section>
      ) : null}

      {isOrgAcademicHead ? (
        <GettingStartedChecklist
          hasCourse={(institution?.courses ?? 0) > 0}
          hasLesson={(institution?.lessonsPublished ?? 0) > 0}
          hasStaff={(institution?.staff ?? 0) > 1}
          hasStudent={(institution?.students ?? 0) > 0}
          hasPublishedTest={hasPublishedTest}
          studentsHref={studentsHref}
          testsHref={testsHref}
          locale={hi ? 'hi' : 'en'}
        />
      ) : null}

      {/* Institution snapshot + quick links, for any org-scoped user/course manager */}
      {showsInstitutionSection ? (
        <section className="mb-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-black text-navy-900">{hi ? 'आपका संस्थान' : 'Your institution'}</h2>
            {isOrgUserManager ? (
              <Link href={`/${locale}/admin/at-risk-students`} className="text-xs font-black text-orange-600">
                {hi ? 'जोखिम में छात्र देखें →' : 'View at-risk students →'}
              </Link>
            ) : null}
          </div>
          {institution ? <InstitutionOverviewCards data={institution} locale={locale} /> : null}
          {institutionEarnings ? (
            <div className="mb-4 rounded-lg border border-line bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-navy-900">{hi ? 'संस्थान कमाई' : 'Institution earnings'}</h3>
                <Link href={`/${locale}/admin/earnings`} className="rounded-md border border-line px-3 py-1.5 text-xs font-extrabold text-navy-900 hover:bg-surface-soft">{hi ? 'विवरण देखें' : 'View details'}</Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-md border border-line bg-surface-soft p-3">
                  <div className="text-xs font-extrabold uppercase text-muted">{hi ? 'कुल बिक्री' : 'Gross sales'}</div>
                  <div className="mt-1 text-xl font-black text-navy-950">{rupees(institutionEarnings.internalGrossMinor + institutionEarnings.externalGrossMinor)}</div>
                </div>
                <div className="rounded-md border border-line bg-surface-soft p-3">
                  <div className="text-xs font-extrabold uppercase text-muted">{hi ? 'उपलब्ध भुगतान' : 'Available payout'}</div>
                  <div className="mt-1 text-xl font-black text-navy-950">{rupees(institutionEarnings.payableMinor)}</div>
                </div>
                <div className="rounded-md border border-line bg-surface-soft p-3">
                  <div className="text-xs font-extrabold uppercase text-muted">{hi ? 'भुगतान स्थिति' : 'Payout status'}</div>
                  <div className="mt-1 text-sm font-extrabold text-navy-950">
                    {institutionEarnings.linkedAccount?.payoutsEnabled
                      ? (hi ? 'सक्षम' : 'Enabled')
                      : (hi ? 'लंबित KYC' : 'KYC pending')}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-3">
            {quickLinks.filter((q) => q.show).map((q) => (
              <Link key={q.href} href={`/${locale}${q.href}`} className="rounded-md border border-line bg-white px-3 py-3 text-center text-sm font-extrabold text-navy-900 hover:border-orange-500 hover:bg-surface-soft">
                {q.label}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* Performance reports: Super Admin platform-wide, Academic Head their own org */}
      {perfOverview && perfTrend && perfBySubject ? (
        <PerformanceDashboard
          locale={locale}
          overview={perfOverview}
          trend={perfTrend}
          subjects={perfBySubject}
          institutionLeaderboard={institutionLeaderboard}
          studentLeaderboard={studentLeaderboard}
        />
      ) : null}

      {/* Content Admin (and Academic Head): production pipeline */}
      {contentPipeline ? <ContentPipelineCards data={contentPipeline} locale={locale} /> : null}

      {/* Academic Reviewer: review queue snapshot */}
      {reviewOverview ? <ReviewOverviewCards data={reviewOverview} locale={locale} /> : null}

      {/* Platform metrics (Super Admin) */}
      {overview ? <AnalyticsCards data={overview} locale={locale} /> : null}

      {/* App performance: sign-up time, tutor's first reply, errors per screen (OL-10 part 4) */}
      {clientPerformance ? <PerformanceMetricsCards data={clientPerformance} locale={locale} /> : null}
    </Shell>
  );
}
