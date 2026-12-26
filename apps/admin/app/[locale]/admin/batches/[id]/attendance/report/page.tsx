import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { AttendanceReportChart } from '@/components/AttendanceReportChart';
import { ExportCsvButton } from '@/components/ExportCsvButton';
import type { AttendanceReportRow } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Basic per-batch attendance % report (Phase 1). Deliberately NOT linked to
 *  the Intervention Radar or given a "Message" action — that extension is
 *  explicitly Phase 2 per the plan; this page is report-only. */
export default async function AttendanceReportPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('उपस्थिति रिपोर्ट', 'Attendance Report');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const rows = (await apiFetchServer<AttendanceReportRow[]>(`/admin/attendance/batches/${params.id}/report`, cookie)) ?? [];
  const under75 = rows.filter((r) => r.totalSessions > 0 && r.percentPresent < 75).sort((a, b) => a.percentPresent - b.percentPresent);

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="grid gap-4">
        <div className="flex justify-end">
          <ExportCsvButton
            path={`/admin/attendance/batches/${params.id}/report/export`}
            filename="attendance-report.csv"
            label={L('CSV निर्यात करें', 'Export CSV')}
          />
        </div>

        <AttendanceReportChart rows={rows} locale={locale} />

        <div className="rounded-lg border border-line bg-white p-4">
          <h3 className="mb-3 text-sm font-extrabold text-navy-900">{L('75% से कम उपस्थिति', 'Under 75% attendance')}</h3>
          {under75.length === 0 ? (
            <p className="text-sm text-muted">{L('कोई छात्र 75% से कम उपस्थिति में नहीं है।', 'No student is under 75% attendance.')}</p>
          ) : (
            <ul className="grid gap-2">
              {under75.map((r) => (
                <li key={r.studentId} className="flex items-center justify-between rounded-md border border-line px-3 py-2 text-sm">
                  <span className="font-bold text-ink">{r.studentName}</span>
                  <span className="font-extrabold text-danger">
                    {r.percentPresent}% ({r.presentCount}/{r.totalSessions})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Shell>
  );
}
