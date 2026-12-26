import Link from 'next/link';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { AttendanceStatusPill } from '@/components/AttendanceStatusPill';
import { ExportCsvButton } from '@/components/ExportCsvButton';
import type { BatchSessionView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

function startOfWeek(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function toParam(d: Date) {
  return d.toISOString().slice(0, 10);
}
function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

/** Weekly attendance grid for one batch. Each cell links out to the session's
 *  MarkAttendance page rather than inline-editing — that page already owns
 *  the locked/override rule, so this avoids duplicating that logic in two
 *  places (simplest correct option). */
export default async function AttendanceRegisterPage(props: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ weekStart?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('उपस्थिति रजिस्टर', 'Attendance Register');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const weekStart = searchParams.weekStart ? startOfWeek(new Date(searchParams.weekStart)) : startOfWeek(new Date());
  const prevWeek = toParam(addDays(weekStart, -7));
  const nextWeek = toParam(addDays(weekStart, 7));

  const cookie = (await cookies()).toString();
  const sessions = (await apiFetchServer<BatchSessionView[]>(`/admin/attendance/batches/${params.id}/register?weekStart=${toParam(weekStart)}`, cookie)) ?? [];

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const sessionsByDay = days.map((d) => sessions.filter((s) => new Date(s.startsAt).toDateString() === d.toDateString()));

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="grid gap-4">
        <div className="flex items-center justify-between">
          <Link href={`?weekStart=${prevWeek}`} className="text-sm font-bold text-navy-900 underline">
            {L('← पिछला सप्ताह', '← Previous week')}
          </Link>
          <span className="text-sm font-extrabold text-ink">
            {weekStart.toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { dateStyle: 'medium' })} – {addDays(weekStart, 6).toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { dateStyle: 'medium' })}
          </span>
          <Link href={`?weekStart=${nextWeek}`} className="text-sm font-bold text-navy-900 underline">
            {L('अगला सप्ताह →', 'Next week →')}
          </Link>
        </div>

        <div className="flex justify-end">
          <ExportCsvButton
            path={`/admin/attendance/batches/${params.id}/register/export?weekStart=${toParam(weekStart)}`}
            filename={`register-${toParam(weekStart)}.csv`}
            label={L('CSV निर्यात करें', 'Export CSV')}
          />
        </div>

        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full min-w-[840px] text-sm">
            <thead className="bg-surface-soft text-left text-xs font-extrabold uppercase text-muted">
              <tr>
                {days.map((d) => (
                  <th key={d.toISOString()} className="px-3 py-2">
                    {d.toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="align-top">
                {sessionsByDay.map((daySessions, i) => (
                  <td key={i} className="border-t border-line px-2 py-2">
                    {daySessions.length === 0 ? (
                      <span className="text-xs text-muted">—</span>
                    ) : (
                      <ul className="grid gap-1.5">
                        {daySessions.map((s) => (
                          <li key={s.id}>
                            <Link href={`/admin/attendance/sessions/${s.id}`} className="block rounded-md border border-line p-2 hover:bg-surface-soft">
                              <div className="text-xs font-bold text-ink">{(hi ? s.subjectNameHi : s.subjectNameEn) ?? '—'}</div>
                              <div className="text-[11px] tabular-nums text-muted">
                                {new Date(s.startsAt).toLocaleTimeString(hi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' })}
                              </div>
                              <div className="mt-1"><AttendanceStatusPill status={s.derivedStatus} locale={locale} /></div>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </Shell>
  );
}
