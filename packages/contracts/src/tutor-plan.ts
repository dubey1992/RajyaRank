import { z } from 'zod';
import { localeSchema } from './common';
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
  /** OFFICIAL or AI (shared_ai_syllabus, no page to cite). */
  source: 'OFFICIAL' | 'AI';
  sourceTitle: string | null;
  sourceUrl: string | null;
  builtAt: string;
  checkedAt: string | null;
  topics: SyllabusTopic[];
}
export const checkSyllabusSchema = z.object({ checked: z.boolean() });
export type CheckSyllabus = z.infer<typeof checkSyllabusSchema>;

/** The "My exam" page (OL-09): any exam, whether or not RajyaRank has it. */
export interface MyExamView {
  /** Null when the student has no exam goal. Never a school class. */
  exam: { id: string | null; nameHi: string; nameEn: string } | null;
  /** The day the student gave. RajyaRank never fills it in. */
  examDate: string | null;
  minutesPerDay: number;
  /** A syllabus asked for in the last two days and not saved yet. */
  draftId: string | null;
  /** The student's own topics, for any subject. */
  topics: number;
  /** What RajyaRank has for this exam. */
  rajyarank: { syllabus: boolean; notices: number };
}
export const askSyllabusSchema = z.object({
  locale: localeSchema,
  /** The student has seen RajyaRank's or their institute's own and wants another. */
  fresh: z.boolean().optional(),
});
export type AskSyllabus = z.infer<typeof askSyllabusSchema>;

/** One exam students want that has no RajyaRank syllabus (OL-09). */
export interface AskedExam {
  /** As most students write it, or RajyaRank's own name for it. */
  name: string;
  /** Each student once, however many ways they asked. */
  students: number;
  /** Set when RajyaRank has the exam but no syllabus for it. */
  examId: string | null;
  /** A syllabus the tutor read on an official page, or wrote itself
   *  (shared_ai_syllabus), and kept. */
  kept: { sourceUrl: string | null; checked: boolean } | null;
}
export interface AskedExamsView {
  exams: AskedExam[];
  /** Exams left out of `exams` because the list is full. */
  more: number;
}
