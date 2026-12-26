import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { TestRecordsManager } from '@/components/TestRecordsManager';

export const dynamic = 'force-dynamic';

/** Every test attempt by every student in scope — org-scoped for Academic
 *  Head, platform-wide for Super Admin — across all test types, filterable,
 *  paginated, and exportable as CSV. The real "see all my students' mock
 *  test records" view an institute asked for; the per-student report page
 *  links in here (pre-filtered by studentId) for that student's full
 *  history instead of duplicating a second paginated table there. */
export default async function TestRecordsPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ studentId?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'टेस्ट रिकॉर्ड' : 'Test Records';

  if (!can(me, 'reports.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="reports.view" />
      </Shell>
    );
  }

  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {hi
          ? 'आपके छात्रों द्वारा दिए गए हर टेस्ट का रिकॉर्ड — क्विज़, सेक्शनल, मॉक टेस्ट सहित सभी प्रकार।'
          : 'Every test attempt by your students — quizzes, sectionals, mock tests, and every other type.'}
      </p>
      <TestRecordsManager locale={locale === 'hi' ? 'hi' : 'en'} initialStudentId={searchParams.studentId} />
    </Shell>
  );
}
