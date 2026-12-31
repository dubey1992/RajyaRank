import type { SyllabusExamRow } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

/** Fewer topics than this is a start on a syllabus, not one to send people to
 *  from a search (IX-03). */
export const MIN_SYLLABUS_TOPICS = 10;

/** One exam in `/syllabus-exam-ids?dates=1`. An older API sends no `topics`,
 *  and one before `dates` sends plain ids. */
export type SyllabusRow = Omit<SyllabusExamRow, 'topics'> & Partial<Pick<SyllabusExamRow, 'topics'>>;

export const SYLLABUS_ROWS = '/syllabus-exam-ids?dates=1';

/** The languages in which an exam's syllabus page is worth finding in search.
 *  The sitemap and the page both ask here, so they can't disagree. When the
 *  API didn't answer or didn't say how many topics there are, both languages
 *  stay as they were: only a real, short answer takes a page out. */
export function syllabusLanguages(rows: (string | SyllabusRow)[] | null, examId: string): Locale[] {
  if (rows === null) return ['hi', 'en'];
  const row = rows.find((r) => (typeof r === 'string' ? r : r.id) === examId);
  if (!row) return [];
  if (typeof row === 'string' || !row.topics) return ['hi', 'en'];
  const { topics } = row;
  return (['hi', 'en'] as const).filter((l) => topics[l] >= MIN_SYLLABUS_TOPICS);
}
