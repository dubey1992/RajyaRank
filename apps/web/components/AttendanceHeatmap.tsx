'use client';
import type { StudentAttendanceDay } from '@rajyarank/contracts';

type CellStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE' | 'UPCOMING' | 'UNMARKED' | 'CANCELLED' | 'EMPTY';

const CELL_CLASS: Record<CellStatus, string> = {
  PRESENT: 'bg-success',
  ABSENT: 'bg-danger',
  LATE: 'bg-warning',
  LEAVE: 'bg-teal-500',
  UPCOMING: 'border border-dashed border-line bg-white',
  UNMARKED: 'bg-line',
  CANCELLED: 'bg-surface-soft',
  EMPTY: 'bg-surface-soft',
};

const LABEL: Record<CellStatus, { hi: string; en: string }> = {
  PRESENT: { hi: 'उपस्थित', en: 'Present' },
  ABSENT: { hi: 'अनुपस्थित', en: 'Absent' },
  LATE: { hi: 'देर से', en: 'Late' },
  LEAVE: { hi: 'अवकाश', en: 'Leave' },
  UPCOMING: { hi: 'आगामी', en: 'Upcoming' },
  UNMARKED: { hi: 'अंकित नहीं', en: 'Not marked' },
  CANCELLED: { hi: 'रद्द', en: 'Cancelled' },
  EMPTY: { hi: 'कोई कक्षा नहीं', en: 'No class' },
};

/** Collapses a session's own status onto one of the handful of colors the
 *  heatmap actually distinguishes — mirrors admin's AttendanceStatusPill
 *  convention (semantic color, derived status wins over a raw AttendanceRecord
 *  when there's no record yet). */
function cellStatusFor(day: StudentAttendanceDay | undefined): CellStatus {
  if (!day) return 'EMPTY';
  if (day.derivedStatus === 'CANCELLED') return 'CANCELLED';
  if (day.derivedStatus === 'SCHEDULED') return 'UPCOMING';
  if (day.status) return day.status;
  return 'UNMARKED';
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function startOfWeekMonday(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  const dow = out.getDay();
  out.setDate(out.getDate() + ((dow === 0 ? -6 : 1) - dow));
  return out;
}

function LegendSwatch({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className={`inline-block h-[11px] w-[11px] rounded-[3px] ${cls}`} aria-hidden />
      {label}
    </span>
  );
}

/** GitHub-contribution-style grid: one column per week (oldest → newest,
 *  left → right), one row per weekday (Mon → Sun). A student's batch usually
 *  meets on only some weekdays, so an empty cell ("no class") is expected and
 *  not styled as a miss. If a batch somehow has two sessions on one calendar
 *  day, the later one in the list wins — an edge case the schedule UI doesn't
 *  otherwise produce. */
export function AttendanceHeatmap({ days, locale }: { days: StudentAttendanceDay[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);

  if (days.length === 0) {
    return <p className="text-sm text-muted">{L('अभी कोई सत्र निर्धारित नहीं है।', 'No sessions scheduled yet.')}</p>;
  }

  const byDay = new Map<string, StudentAttendanceDay>();
  for (const d of days) byDay.set(dateKey(new Date(d.startsAt)), d);

  const timestamps = days.map((d) => new Date(d.startsAt).getTime());
  const earliest = startOfWeekMonday(new Date(Math.min(...timestamps)));
  const latest = new Date(Math.max(...timestamps));

  const weeks: Date[][] = [];
  const cursor = new Date(earliest);
  while (cursor <= latest) {
    const week: Date[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(new Date(cursor));
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }

  const weekdayLabels = hi ? ['सोम', '', 'बुध', '', 'शुक्र', '', 'रवि'] : ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

  return (
    <div>
      <div className="flex gap-[3px] overflow-x-auto pb-2">
        <div className="mr-1 flex flex-col gap-[3px] text-[8px] font-bold text-muted">
          {weekdayLabels.map((lbl, i) => (
            <div key={i} className="flex h-[13px] items-center">{lbl}</div>
          ))}
        </div>
        {weeks.map((week, wi) => (
          <div key={wi} className="flex flex-col gap-[3px]">
            {week.map((date, di) => {
              const cell = cellStatusFor(byDay.get(dateKey(date)));
              const dateLabel = date.toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
              return (
                <div
                  key={di}
                  title={`${dateLabel} — ${hi ? LABEL[cell].hi : LABEL[cell].en}`}
                  className={`h-[13px] w-[13px] rounded-[3px] ${CELL_CLASS[cell]}`}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[9.5px] text-muted">
        <LegendSwatch cls="bg-success" label={L('उपस्थित', 'Present')} />
        <LegendSwatch cls="bg-warning" label={L('देर से', 'Late')} />
        <LegendSwatch cls="bg-danger" label={L('अनुपस्थित', 'Absent')} />
        <LegendSwatch cls="bg-teal-500" label={L('अवकाश', 'Leave')} />
        <LegendSwatch cls="bg-line" label={L('अंकित नहीं', 'Not marked')} />
        <LegendSwatch cls="border border-dashed border-line bg-white" label={L('आगामी', 'Upcoming')} />
      </div>
    </div>
  );
}
