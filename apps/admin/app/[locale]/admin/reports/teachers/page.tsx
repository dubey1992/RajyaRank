import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import type { TeacherActivitySummaryRow } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

/** Head-facing per-teacher activity summary (fix-note item 7c) — trailing
 *  30 days. Org-scoped (the backend throws for a caller with no orgId, e.g.
 *  Super Admin), so the nav entry itself is hidden unless `me.orgId` is set
 *  — see lib/nav.tsx. */
export default async function TeacherActivityReportPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('शिक्षक गतिविधि', 'Teacher Activity');

  if (!can(me, 'reports.view') || !me.orgId) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="reports.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const rows = (await apiFetchServer<TeacherActivitySummaryRow[]>('/admin/attendance/teachers/summary', cookie)) ?? [];

  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-2xl text-sm text-muted">
        {L(
          'पिछले 30 दिनों में हर शिक्षक की कक्षाएँ, छूटी हुई उपस्थिति और औसत उपस्थिति — जिन्हें ध्यान देने की ज़रूरत है वे सबसे ऊपर।',
          'Every teacher\u2019s classes, unmarked attendance, and average attendance over the last 30 days — those needing attention surface first.',
        )}
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{L('पिछले 30 दिनों में कोई कक्षा दर्ज नहीं हुई।', 'No classes in the last 30 days.')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line bg-surface-soft text-left text-xs font-extrabold uppercase tracking-wide text-muted">
                <th className="px-4 py-3">{L('शिक्षक', 'Teacher')}</th>
                <th className="px-4 py-3 text-right">{L('कक्षाएँ हुईं', 'Classes held')}</th>
                <th className="px-4 py-3 text-right">{L('दर्ज नहीं हुईं', 'Not marked')}</th>
                <th className="px-4 py-3 text-right">{L('औसत उपस्थिति', 'Avg attendance')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.teacherId} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-extrabold text-ink">{r.teacherName}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.classesHeld}</td>
                  <td className={`px-4 py-3 text-right font-extrabold tabular-nums ${r.classesNotMarked > 0 ? 'text-danger' : 'text-muted'}`}>{r.classesNotMarked}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.avgAttendancePercent === null ? '—' : `${r.avgAttendancePercent}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
