import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { LeaveRequestReviewTable } from '@/components/LeaveRequestReviewTable';
import type { StaffListItem, TeacherLeaveRequestView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Academic Head/Content Admin review queue for teacher leave/swap requests
 *  (Phase 2, part 4) — gated on batch.manage, matching the backend's own
 *  gate (GET /admin/leave-requests). */
export default async function AdminLeaveRequestsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'अवकाश व स्वैप अनुरोध' : 'Leave & Swap Requests';
  const me = await getMeOrRedirect(locale);

  if (!can(me, 'batch.manage')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="batch.manage" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const [requests, staff] = await Promise.all([
    apiFetchServer<TeacherLeaveRequestView[]>('/admin/leave-requests?status=PENDING', cookie),
    apiFetchServer<StaffListItem[]>('/admin/staff', cookie),
  ]);
  const teachers = (staff ?? []).filter((s) => s.roleKeys.includes('TEACHER'));

  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 text-sm text-muted">
        {hi ? 'शिक्षकों के अवकाश अनुरोधों की समीक्षा करें और ज़रूरत पड़ने पर विकल्प शिक्षक नियुक्त करें।' : "Review teachers' leave requests and assign a substitute if needed."}
      </p>
      <LeaveRequestReviewTable requests={requests ?? []} teachers={teachers} locale={locale} />
    </Shell>
  );
}
