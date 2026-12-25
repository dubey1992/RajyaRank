import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';

type Viewer = Pick<Principal, 'suspendedOrgId'>;

/** Leaves out the courses of the student's own suspended institute. Empty for
 *  everyone else. orgId is checked for null too: SQL drops nulls from "not". */
export function visibleCourse(p: Viewer): Prisma.CourseWhereInput {
  return p.suspendedOrgId ? { OR: [{ orgId: null }, { orgId: { not: p.suspendedOrgId } }] } : {};
}

/** The same rule, for lessons. */
export function visibleLesson(p: Viewer): Prisma.LessonWhereInput {
  return p.suspendedOrgId ? { topic: { chapter: { subject: { course: visibleCourse(p) } } } } : {};
}
