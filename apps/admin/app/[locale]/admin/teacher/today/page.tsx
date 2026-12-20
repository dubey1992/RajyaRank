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

/** Teacher's own "Today" home page (TeacherHome.dc.html). Gated on
 *  attendance.view, matching the backend's own gate (GET /teacher/today) —
 *  not role-gated, so any role holding that permission can see it.
 *  "Go live" ships visibly present but disabled per plan correction #3 — the
 *  live-class linkage that would activate it is explicitly Phase 2. */
export default async function TeacherTodayPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('आज', 'Today');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = cookies().toString();
  const sessions = (await apiFetchServer<AttendanceTodayRow[]>('/teacher/today', cookie)) ?? [];
  const myBatches = Array.from(new Map(sessions.map((s) => [s.batchId, hi ? s.batchNameHi : s.batchNameEn])).entries());

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="grid gap-4">
        <div className="rounded-lg border border-line bg-white p-4">
          <h3 className="mb-2 text-sm font-extrabold text-navy-900">{L('मेरे बैच (आज)', 'My batches (today)')}</h3>
          {myBatches.length === 0 ? (
            <p className="text-sm text-muted">{L('आज आपका कोई सत्र निर्धारित नहीं है।', 'You have no sessions scheduled today.')}</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {myBatches.map(([id, name]) => (
                <li key={id} className="rounded-full bg-surface-soft px-3 py-1 text-xs font-bold text-ink">{name}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid gap-3">
          {sessions.map((s) => (
            <div key={s.sessionId} className="rounded-lg border border-line bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-extrabold text-ink">{hi ? s.batchNameHi : s.batchNameEn}</div>
                  <div className="text-sm text-muted">{(hi ? s.subjectNameHi : s.subjectNameEn) ?? '—'}</div>
                  <div className="mt-1 text-xs tabular-nums text-muted">
                    {new Date(s.startsAt).toLocaleTimeString(hi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })}
                    {' – '}
                    {new Date(s.endsAt).toLocaleTimeString(hi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
                <AttendanceStatusPill status={s.derivedStatus} locale={locale} />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {s.derivedStatus !== 'CANCELLED' ? (
                  <Link href={`/admin/attendance/sessions/${s.sessionId}`} className="rounded-md bg-navy-950 px-3 py-1.5 text-xs font-extrabold text-white">
                    {L('रोल कॉल लें', 'Take roll call')}
                  </Link>
                ) : null}
                <button
                  type="button"
                  disabled
                  title={L('लाइव क्लास एकीकरण के साथ जल्द आ रहा है', 'Coming soon with live-class integration')}
                  className="cursor-not-allowed rounded-md border border-line px-3 py-1.5 text-xs font-extrabold text-muted opacity-60"
                >
                  {L('गो लाइव', 'Go live')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}
