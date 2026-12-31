import { studentAgeGroup, type StudentAgeGroup } from '@rajyarank/contracts';
import { classOf } from '../student/parent-progress.util';

type Profile = Parameters<typeof classOf>[0] & { targetExamId: string | null; customExamName: string | null };

/** The age group of a saved profile. A school class's own course is stored as
 *  a target exam: it says the class, and isn't a government exam. */
export function ageGroupOf(p: Profile): StudentAgeGroup {
  return studentAgeGroup({
    classLevel: classOf(p),
    targetExamId: p.targetExam?.courses.length ? null : p.targetExamId,
    customExamName: p.customExamName,
  });
}
