import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can, isPaused } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { TabbedSections, type TabSection } from '@/components/TabbedSections';
import { BatchConsentPanel } from '@/components/BatchConsentPanel';
import { BatchMembersManager } from '@/components/BatchMembersManager';
import { BatchTimetableManager } from '@/components/BatchTimetableManager';
import { BatchAttendanceSummary } from '@/components/BatchAttendanceSummary';
import { BatchCoursesManager } from '@/components/BatchCoursesManager';
import { CopyJoinCodeButton } from '@/components/CopyJoinCodeButton';
import type { CatalogRef } from '@/components/AssignmentsEditor';
import type { BatchScheduleView, BatchView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

const STATUS_TONE: Record<BatchView['status'], string> = {
  DRAFT: 'bg-line text-muted',
  ADMISSIONS_OPEN: 'bg-teal-100 text-success',
  RUNNING: 'bg-navy-100 text-navy-900',
  COMPLETED: 'bg-orange-100 text-warning',
  ARCHIVED: 'bg-line text-muted',
};

export default async function BatchDetailPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'बैच विवरण' : 'Batch Detail';

  if (!can(me, 'batch.manage')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="batch.manage" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const batch = await apiFetchServer<BatchView & { schedules: BatchScheduleView[] }>(`/admin/batches/${params.id}`, cookie);
  if (!batch) notFound();
  const states = (await apiFetchServer<CatalogRef[]>('/states', cookie)) ?? [];
  const exams = (await apiFetchServer<CatalogRef[]>('/exams?school=1', cookie)) ?? [];

  const canRecordConsent = can(me, 'user.manage') && !!me.orgId && !isPaused(me, 'institute_parent_consent');
  const sections: TabSection[] = [
    { key: 'students', label: hi ? 'छात्र' : 'Students', content: <>{canRecordConsent ? <BatchConsentPanel batchId={batch.id} locale={locale} /> : null}<BatchMembersManager batchId={batch.id} locale={locale} states={states} exams={exams} /></> },
    { key: 'timetable', label: hi ? 'समय-सारणी' : 'Timetable', content: <BatchTimetableManager batchId={batch.id} courseId={batch.courseId} locale={locale} /> },
    { key: 'attendance', label: hi ? 'उपस्थिति' : 'Attendance', content: <BatchAttendanceSummary batchId={batch.id} locale={locale} /> },
    { key: 'courses', label: hi ? 'कोर्स' : 'Courses', content: <BatchCoursesManager batchId={batch.id} locale={locale} /> },
  ];

  return (
    <Shell me={me} locale={locale} title={hi ? batch.nameHi : batch.nameEn}>
      <div className="mb-5 rounded-lg border border-line bg-white p-4">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h1 className="text-lg font-black text-navy-950">{hi ? batch.nameHi : batch.nameEn}</h1>
          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold ${STATUS_TONE[batch.status]}`}>{batch.status}</span>
        </div>
        <div className="mb-3 text-sm text-muted">
          {batch.code} · {hi ? batch.courseTitleHi : batch.courseTitleEn}
          {batch.additionalCourses.length ? ` + ${batch.additionalCourses.map((c) => (hi ? c.courseTitleHi : c.courseTitleEn)).join(', ')}` : ''}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="font-bold text-ink">{hi ? `${batch.studentCount} छात्र` : `${batch.studentCount} student(s)`}</span>
          {batch.waitlistCount ? <span className="font-bold text-warning">{hi ? `${batch.waitlistCount} वेटलिस्ट` : `${batch.waitlistCount} waitlisted`}</span> : null}
          {batch.joinCode ? (
            <span className="flex items-center gap-2">
              <span className="text-muted">{hi ? 'जॉइन कोड:' : 'Join code:'}</span>
              <code className="rounded bg-surface-soft px-2 py-1 font-mono font-bold text-navy-900">{batch.joinCode}</code>
              <CopyJoinCodeButton value={batch.joinCode} locale={locale} />
            </span>
          ) : null}
        </div>
      </div>

      <TabbedSections sections={sections} />
    </Shell>
  );
}
