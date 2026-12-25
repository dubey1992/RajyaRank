/** Lays out a study plan up to a date (OL-12): every subject a little at a
 *  time, one test a week, then revision until the last day. It only does sums,
 *  so a preview and the saved plan always agree, and it costs nothing. */

export interface PlanUnit {
  kind: 'CUSTOM' | 'LESSON' | 'WEAK_TOPIC_DRILL';
  subject: string;
  minutes: number;
  customTopicId?: string;
  lessonId?: string;
  topicId?: string;
}
export interface PlanTest { testId: string; minutes: number }
export interface PlanSlot extends Omit<PlanUnit, 'kind'> {
  kind: PlanUnit['kind'] | 'TEST';
  /** 0 is today. */
  day: number;
  sequence: number;
  testId?: string;
  revision: boolean;
}

const MIN_REVISION_MINUTES = 10;
/** The same topic isn't revised more often than this. */
const REVISION_GAP_DAYS = 7;

/** Keeps each subject's own order, and moves all subjects forward together. */
export function interleave<T extends { subject: string }>(units: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const u of units) {
    const key = u.subject.toLowerCase().trim();
    groups.set(key, [...(groups.get(key) ?? []), u]);
  }
  return [...groups.values()]
    .flatMap((g) => g.map((unit, i) => ({ unit, at: (i + 0.5) / g.length })))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.unit);
}

export function layOutPlan(input: { learn: PlanUnit[]; revise: PlanUnit[]; tests: PlanTest[]; days: number; minutesPerDay: number }): { slots: PlanSlot[]; placed: number } {
  const { days, minutesPerDay } = input;
  const slots: PlanSlot[] = [];
  const tests = [...input.tests];
  let day = 0;
  let used = 0;
  let sequence = 0;

  const add = (slot: Omit<PlanSlot, 'day' | 'sequence'>) => {
    slots.push({ ...slot, day, sequence: sequence++ });
    used += slot.minutes;
  };
  const nextDay = () => {
    day += 1;
    used = 0;
    sequence = 0;
    const test = day < days && day % 7 === 6 ? tests.shift() : undefined;
    if (test) add({ kind: 'TEST', subject: '', minutes: Math.min(test.minutes, minutesPerDay), testId: test.testId, revision: false });
  };
  /** False once the last day is full. */
  const place = (unit: PlanUnit, revision: boolean): boolean => {
    // One item longer than the day still gets a day of its own.
    while (used > 0 && used + unit.minutes > minutesPerDay) nextDay();
    if (day >= days) return false;
    add({ ...unit, revision });
    return true;
  };

  let placed = 0;
  for (const unit of interleave(input.learn)) {
    if (!place(unit, false)) break;
    placed += 1;
  }

  const again = input.revise.map((u) => ({ ...u, minutes: Math.max(MIN_REVISION_MINUTES, Math.round(u.minutes / 2)) }));
  let start = placed ? day + 1 : day;
  while (again.length && placed === input.learn.length && start < days) {
    while (day < start) nextDay();
    for (const unit of again) if (!place(unit, true)) break;
    start = Math.max(day + 1, start + REVISION_GAP_DAYS);
  }
  while (tests.length && day < days) nextDay();
  return { slots, placed };
}
