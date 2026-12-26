import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import type { TeacherTimetableRow } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

const DAY_NAMES: Array<{ hi: string; en: string }> = [
  { hi: 'रविवार', en: 'Sunday' },
  { hi: 'सोमवार', en: 'Monday' },
  { hi: 'मंगलवार', en: 'Tuesday' },
  { hi: 'बुधवार', en: 'Wednesday' },
  { hi: 'गुरुवार', en: 'Thursday' },
  { hi: 'शुक्रवार', en: 'Friday' },
  { hi: 'शनिवार', en: 'Saturday' },
];

function formatMinute(minute: number, hi: boolean): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.toLocaleTimeString(hi ? 'hi-IN' : 'en-IN', { hour: '2-digit', minute: '2-digit' });
}

/** Teacher's own weekly timetable (fix-note item 7a) — recurring
 *  BatchSchedule slots grouped by day, not session instances. Same gate as
 *  teacher/today/page.tsx. */
export default async function TeacherTimetablePage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('मेरी समय-सारणी', 'My timetable');

  if (!can(me, 'attendance.view')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="attendance.view" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const rows = (await apiFetchServer<TeacherTimetableRow[]>('/teacher/timetable', cookie)) ?? [];
  const byDay = new Map<number, TeacherTimetableRow[]>();
  for (const r of rows) byDay.set(r.dayOfWeek, [...(byDay.get(r.dayOfWeek) ?? []), r]);

  return (
    <Shell me={me} locale={locale} title={title}>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">{L('आपकी कोई साप्ताहिक समय-सारणी निर्धारित नहीं है।', 'You have no weekly timetable slots set up.')}</p>
      ) : (
        <div className="grid gap-4">
          {DAY_NAMES.map((day, dayOfWeek) => {
            const slots = byDay.get(dayOfWeek);
            if (!slots?.length) return null;
            return (
              <div key={dayOfWeek} className="rounded-lg border border-line bg-white p-4">
                <h3 className="mb-3 text-sm font-extrabold text-navy-900">{hi ? day.hi : day.en}</h3>
                <div className="grid gap-2">
                  {slots.map((s) => (
                    <div key={s.scheduleId} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-soft px-3 py-2">
                      <div>
                        <div className="text-sm font-extrabold text-ink">{hi ? s.batchNameHi : s.batchNameEn}</div>
                        <div className="text-xs text-muted">{(hi ? s.subjectNameHi : s.subjectNameEn) ?? '—'}{s.room ? ` · ${s.room}` : ''}</div>
                      </div>
                      <div className="text-xs font-bold tabular-nums text-navy-900">
                        {formatMinute(s.startMinute, hi)} – {formatMinute(s.endMinute, hi)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Shell>
  );
}
