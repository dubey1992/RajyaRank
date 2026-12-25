import { z } from 'zod';
import { MAX_TOPICS_PER_SAVE, topicToSaveSchema } from './my-subjects';

/** Syllabuses and study plans made by the tutor (OL-12). */

/** Shown under a tutor reply. Each waits for the student's own button press:
 *  nothing is saved or replaced by the chat itself. */
export type TutorCard =
  | { type: 'syllabus'; draftId: string }
  | { type: 'plan'; until: string; minutesPerDay: number };

/** OFFICIAL: read on an official site. AI: the model's own knowledge.
 *  RAJYARANK and INSTITUTE: already on RajyaRank, not made by AI. */
export type SyllabusSource = 'OFFICIAL' | 'AI' | 'RAJYARANK' | 'INSTITUTE';

export interface SyllabusTopic {
  subject: string;
  chapter: string | null;
  name: string;
  minutes: number;
}

export interface SyllabusDraftView {
  id: string;
  title: string;
  status: 'BUILDING' | 'READY' | 'FAILED' | 'SAVED';
  /** unknown: no such exam or class was recognised. busy: try again. */
  failReason: 'unknown' | 'busy' | null;
  source: SyllabusSource | null;
  /** The institute's name, or the official page's title. */
  sourceName: string | null;
  sourceUrl: string | null;
  /** When the source was read. */
  readAt: string | null;
  /** When RajyaRank staff checked it, if they have. */
  checkedAt: string | null;
  topics: (SyllabusTopic & { alreadyAdded: boolean })[];
}

export const saveSyllabusDraftSchema = z.object({ topics: z.array(topicToSaveSchema).min(1).max(MAX_TOPICS_PER_SAVE) });
export type SaveSyllabusDraft = z.infer<typeof saveSyllabusDraftSchema>;

export const MIN_PLAN_MINUTES = 15;
export const MAX_PLAN_MINUTES = 720;
/** A goal further away is planned one year at a time. */
export const MAX_PLAN_DAYS = 366;

const daysFromNow = (date: string) => (new Date(date).getTime() - Date.now()) / 86_400_000;
export const builtPlanSchema = z.object({
  /** The plan's last day. */
  until: z
    .string()
    .date()
    .refine((d) => daysFromNow(d) > 0 && daysFromNow(d) <= MAX_PLAN_DAYS, 'Choose a day within the next year.'),
  minutesPerDay: z.number().int().min(MIN_PLAN_MINUTES).max(MAX_PLAN_MINUTES),
});
export type BuiltPlan = z.infer<typeof builtPlanSchema>;

export interface BuiltPlanWeek {
  from: string;
  /** Subjects in the order they appear, for a one-line summary. */
  subjects: string[];
  topics: number;
  revisions: number;
  tests: number;
}

/** What the plan would be. Reading it changes nothing. */
export interface BuiltPlanPreview extends BuiltPlan {
  /** Topics and lessons still to learn. 0 means there is nothing to plan yet. */
  toLearn: number;
  /** How many of them don't fit before the last day. */
  leftOut: number;
  /** Minutes a day that would fit everything. */
  neededMinutesPerDay: number;
  /** The day the last topic is first studied; revision follows. */
  learntBy: string | null;
  weeks: BuiltPlanWeek[];
}

/** A shared syllabus kept for other students, on the staff page. */
export interface SyllabusLibraryView {
  id: string;
  title: string;
  locale: 'hi' | 'en';
  sourceTitle: string;
  sourceUrl: string;
  builtAt: string;
  checkedAt: string | null;
  topics: SyllabusTopic[];
}
export const checkSyllabusSchema = z.object({ checked: z.boolean() });
export type CheckSyllabus = z.infer<typeof checkSyllabusSchema>;
