import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import type { TeacherBatchSummaryRow } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Teacher's own "My batches" list (fix-note item 7b) — sorted so batches
 *  under the 75% attendance threshold surface first. Same gate as
 *  teacher/today/page.tsx. */
export default async function TeacherBatchesPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('मेरे बैच', 'My batches');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const batches = (await apiFetchServer<TeacherBatchSummaryRow[]>('/teacher/batches', cookie)) ?? [];

  return (
    <Shell me={me} locale={locale} title={title}>
      {batches.length === 0 ? (
        <p className="text-sm text-muted">{L('आपको अभी कोई बैच नहीं सौंपा गया है।', "You haven't been assigned any batches yet.")}</p>
      ) : (
        <div className="grid gap-3">
          {batches.map((b) => (
            <div key={b.batchId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-white p-4">
              <div>
                <div className="font-extrabold text-ink">{hi ? b.batchNameHi : b.batchNameEn}</div>
                <div className="text-xs text-muted">{L(`${b.studentCount} छात्र`, `${b.studentCount} student(s)`)}</div>
              </div>
              {b.attendancePercent === null ? (
                <span className="rounded-full bg-surface-soft px-3 py-1 text-xs font-bold text-muted">{L('अभी कोई डेटा नहीं', 'No data yet')}</span>
              ) : (
                <span className={`rounded-full px-3 py-1 text-xs font-extrabold tabular-nums ${b.lowAttendance ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success'}`}>
                  {L('उपस्थिति', 'Attendance')} {b.attendancePercent}%
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}
