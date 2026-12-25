import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { MarkAttendanceForm } from '@/components/MarkAttendanceForm';
import { SessionControlPanel } from '@/components/SessionControlPanel';
import type { AttendanceRecordRow, BatchSessionView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** The roll-call / MarkAttendance screen. Built as a responsive admin-web
 *  page, usable comfortably at phone width — per the user's own Phase-0
 *  decision, this is deliberately NOT a native Flutter screen. A teacher
 *  marking roll call from their phone in a classroom is the primary user. */
export default async function MarkAttendancePage(props: { params: Promise<{ locale: string; sessionId: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('उपस्थिति लें', 'Mark Attendance');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const detail = await apiFetchServer<{ session: BatchSessionView; roster: AttendanceRecordRow[] }>(`/admin/attendance/sessions/${params.sessionId}`, cookie);

  if (!detail) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <p className="text-sm text-muted">{L('सत्र नहीं मिला।', 'Session not found.')}</p>
      </Shell>
    );
  }

  return (
    <Shell me={me} locale={locale} title={title}>
      {can(me, 'attendance.override') ? (
        <div className="mx-auto max-w-md">
          <SessionControlPanel locale={locale} session={detail.session} />
        </div>
      ) : null}
      <MarkAttendanceForm
        locale={locale}
        session={detail.session}
        roster={detail.roster}
        canMark={can(me, 'attendance.mark')}
        canOverride={can(me, 'attendance.override')}
      />
    </Shell>
  );
}
