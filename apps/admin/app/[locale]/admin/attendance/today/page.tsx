import Link from 'next/link';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { AttendanceStatusPill } from '@/components/AttendanceStatusPill';
import type { AttendanceTodayRow } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Cross-batch "today" roll-call overview — every session starting today,
 *  across every batch the caller's scope allows (see AttendanceService#today).
 *  Optional ?batchId= (from BatchDetail's Attendance tab) narrows the list
 *  client-side-free, via a plain server-side filter on the already-fetched
 *  rows — no separate endpoint needed. */
export default async function AttendanceTodayPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ batchId?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('आज की उपस्थिति', "Today's Attendance");

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const allRows = (await apiFetchServer<AttendanceTodayRow[]>('/admin/attendance/today', cookie)) ?? [];
  const rows = searchParams.batchId ? allRows.filter((r) => r.batchId === searchParams.batchId) : allRows;

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="grid gap-4">
        {searchParams.batchId ? (
          <p className="text-sm text-muted">
            {L('केवल एक बैच के सत्र दिखाए जा रहे हैं — ', 'Showing sessions for one batch only — ')}
            <Link href="/admin/attendance/today" className="font-bold text-navy-900 underline">{L('सभी देखें', 'view all')}</Link>
          </p>
        ) : null}

        {rows.length === 0 ? (
          <p className="text-sm text-muted">{L('आज के लिए कोई सत्र निर्धारित नहीं है।', 'No sessions scheduled for today.')}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line bg-white">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-surface-soft text-left text-xs font-extrabold uppercase text-muted">
                <tr>
                  <th className="px-3 py-2">{L('बैच', 'Batch')}</th>
                  <th className="px-3 py-2">{L('विषय', 'Subject')}</th>
                  <th className="px-3 py-2">{L('शिक्षक', 'Teacher')}</th>
                  <th className="px-3 py-2">{L('समय', 'Time')}</th>
                  <th className="px-3 py-2">{L('स्थिति', 'Status')}</th>
                  <th className="px-3 py-2">{L('उपस्थिति', 'Attendance')}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.sessionId}>
                    <td className="px-3 py-2 font-bold text-ink">{hi ? r.batchNameHi : r.batchNameEn}</td>
                    <td className="px-3 py-2 text-ink">{(hi ? r.subjectNameHi : r.subjectNameEn) ?? '—'}</td>
                    <td className="px-3 py-2 text-ink">{r.teacherName ?? '—'}</td>
                    <td className="px-3 py-2 tabular-nums text-ink">
                      {new Date(r.startsAt).toLocaleTimeString(hi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })}
                      {' – '}
                      {new Date(r.endsAt).toLocaleTimeString(hi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-3 py-2"><AttendanceStatusPill status={r.derivedStatus} locale={locale} /></td>
                    <td className="px-3 py-2 text-xs tabular-nums text-muted">
                      {r.attendanceSummary.total === 0
                        ? '—'
                        : `${r.attendanceSummary.present}/${r.attendanceSummary.total} ${L('उपस्थित', 'present')}`}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {r.derivedStatus !== 'CANCELLED' ? (
                        <Link href={`/admin/attendance/sessions/${r.sessionId}`} className="text-xs font-extrabold text-navy-900 underline">
                          {L('उपस्थिति लें', 'Mark attendance')}
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Shell>
  );
}
