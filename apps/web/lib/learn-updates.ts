import { studentMenuShows } from '@rajyarank/contracts';
import { hostnameOf } from './url';
import type { LearnUpdatesData } from '@/components/LearnUpdates';

export interface CurrentAffairItem { dateFor: string }
export interface ExamNoticeItem { id: string; titleHi: string; titleEn: string; sourceUrl: string | null; checkedAt: string | null }

/** Builds the Learn board's Updates card from real data: today's current
 *  affairs batch (items sharing the most recent `dateFor`) and the
 *  student's own latest exam notice, already sorted newest-first by the
 *  API. Shared by /my-subjects and the phone /learn tab (RV-04). Leaves out
 *  whichever of the two isn't in this student's menu (RV-09). */
export function learnUpdatesOf(affairs: CurrentAffairItem[], notices: ExamNoticeItem[], visibleKeys?: readonly string[]): LearnUpdatesData {
  const latestAffair = affairs[0];
  const sameDayCount = latestAffair ? affairs.filter((a) => a.dateFor.slice(0, 10) === latestAffair.dateFor.slice(0, 10)).length : 0;
  const n = notices[0];
  return {
    affairs: latestAffair && studentMenuShows(visibleKeys, 'current-affairs') ? { dateFor: latestAffair.dateFor, count: sameDayCount } : null,
    notice: n && studentMenuShows(visibleKeys, 'exam-notices') ? { id: n.id, titleHi: n.titleHi, titleEn: n.titleEn, sourceHost: hostnameOf(n.sourceUrl), checkedAt: n.checkedAt } : null,
  };
}
