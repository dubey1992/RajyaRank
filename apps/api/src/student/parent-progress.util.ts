import type { Prisma } from '@prisma/client';
import type { ParentSees } from '@rajyarank/contracts';

/** What decides how much a parent sees. */
export const PROGRESS_SELECT = {
  classLevel: true,
  targetExam: { select: { courses: { where: { classLevel: { not: null } }, take: 1, select: { classLevel: true } } } },
} satisfies Prisma.StudentProfileSelect;

type ProgressProfile = Prisma.StudentProfileGetPayload<{ select: typeof PROGRESS_SELECT }>;

/** Students who joined before OL-02 have only a course, not a class of their own. */
export function classOf(p: ProgressProfile): string | null {
  const course = p.targetExam?.courses[0]?.classLevel;
  return p.classLevel ?? (course ? String(course) : null);
}

const WITH_CHATS = ['NURSERY', 'LKG', 'UKG', '1', '2', '3', '4', '5'];
/** The owner's rule: the chats up to Class 5. An unknown class counts as older. */
export function parentSees(p: ProgressProfile): ParentSees {
  return WITH_CHATS.includes(classOf(p) ?? '') ? 'CHATS' : 'PROGRESS';
}

const MINUTE = 60_000;
/** Two things done within this time count as studying in between. */
const GAP = 10 * MINUTE;
/** A test left open overnight isn't a night of study. */
const LONGEST = 3 * 60 * MINUTE;
export type Span = [start: Date, end: Date];

/** RajyaRank has no study clock, so time is worked out from when things were
 *  asked, opened and submitted. It is an estimate, and shown as one. */
export function activeMinutes(spans: Span[], from: Date): number {
  const sorted = spans
    .map(([start, end]) => [Math.max(start.getTime(), from.getTime()), Math.min(end.getTime(), start.getTime() + LONGEST)] as const)
    .filter(([start, end]) => end >= start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let open: { start: number; end: number } | null = null;
  const close = () => { if (open) total += Math.max(MINUTE, open.end - open.start); };
  for (const [start, end] of sorted) {
    if (open && start - open.end <= GAP) open.end = Math.max(open.end, end);
    else {
      close();
      open = { start, end };
    }
  }
  close();
  return Math.round(total / MINUTE);
}
