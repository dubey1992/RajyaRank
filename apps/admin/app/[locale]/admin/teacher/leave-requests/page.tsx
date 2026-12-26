import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { RequestLeaveForm } from '@/components/RequestLeaveForm';
import { MyLeaveRequestsList } from '@/components/MyLeaveRequestsList';
import type { AttendanceTodayRow, TeacherLeaveRequestView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Teacher's own leave/swap request screen (Phase 2, part 4) — gated on
 *  attendance.view, matching the backend's own gate, same convention as
 *  teacher/today/page.tsx. */
export default async function TeacherLeaveRequestsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('अवकाश अनुरोध', 'Leave Requests');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const [upcoming, requests] = await Promise.all([
    apiFetchServer<AttendanceTodayRow[]>('/teacher/upcoming', cookie),
    apiFetchServer<TeacherLeaveRequestView[]>('/teacher/leave-requests', cookie),
  ]);

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="grid gap-4">
        <div className="rounded-lg border border-line bg-white p-4">
          <h3 className="mb-3 text-sm font-extrabold text-navy-900">{L('अवकाश का अनुरोध करें', 'Request leave')}</h3>
          <RequestLeaveForm sessions={upcoming ?? []} locale={locale} />
        </div>

        <div>
          <h3 className="mb-3 text-sm font-extrabold text-navy-900">{L('मेरे अनुरोध', 'My requests')}</h3>
          <MyLeaveRequestsList requests={requests ?? []} locale={locale} />
        </div>
      </div>
    </Shell>
  );
}
