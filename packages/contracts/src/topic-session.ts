import { z } from 'zod';

/** How a topic is taught at this class (OL-05; SS-04 builds on it). early:
 *  Nursery to Class 2, buttons and very few words. simple: Class 3 to 5. */
export type AgeMode = 'early' | 'simple' | 'standard';
export function ageMode(classLevel: string | null | undefined): AgeMode {
  if (!classLevel || classLevel === 'COLLEGE') return 'standard';
  const n = Number(classLevel) || 0; // Nursery, LKG and UKG
  return n <= 2 ? 'early' : n <= 5 ? 'simple' : 'standard';
}

const localeSchema = z.enum(['hi', 'en']);
/** One of the student's own topics, or a RajyaRank topic from their plan. */
export const openTopicSessionSchema = z
  .object({ customTopicId: z.guid().optional(), topicId: z.string().min(1).max(64).optional(), locale: localeSchema })
  .refine((d) => !d.customTopicId !== !d.topicId, 'Send customTopicId or topicId.');
export type OpenTopicSession = z.infer<typeof openTopicSessionSchema>;

/** lesson: Learn and Examples. questions: Practice and Check. check: two new
 *  Check questions, after a wrong answer or for a re-test. */
export const topicSessionWriteSchema = z.object({ part: z.enum(['lesson', 'questions', 'check']), locale: localeSchema });
export type TopicSessionWrite = z.infer<typeof topicSessionWriteSchema>;

export const topicSessionAnswersSchema = z.object({
  part: z.enum(['practice', 'check']),
  locale: localeSchema,
  /** The key chosen for each question. */
  answers: z.record(z.string().max(64), z.string().max(4)).refine((a) => Object.keys(a).length <= 10, 'Too many answers.'),
});
export type TopicSessionAnswers = z.infer<typeof topicSessionAnswersSchema>;

export interface TopicSessionQuestion {
  id: string;
  text: string;
  options: { key: string; text: string }[];
  /** Only after the student has answered. */
  result: { given: string | null; correctKey: string; correct: boolean; explanation: string | null } | null;
  /** False when the second-pass answer check didn't actually run for this
   *  question (checker down, or its reply unusable) — shown so the student
   *  can tell the difference, rather than assume every question was
   *  confirmed right (FX-03). */
  checked: boolean;
}

export interface TopicSessionView {
  id: string;
  title: string;
  subject: string | null;
  mode: AgeMode;
  /** RajyaRank's (or the institute's) lesson on this topic, if they can open one. */
  lesson: { id: string; title: string; summary: string | null } | null;
  teaching: { explanation: string; examples: { question: string; steps: string; answer: string }[]; fromLesson: boolean } | null;
  /** The quiz is also in the student's own practice tests. */
  practice: { quizId: string; questions: TopicSessionQuestion[] } | null;
  check: { questions: TopicSessionQuestion[]; passed: boolean | null } | null;
  /** Set once the student has passed the check. */
  doneAt: string | null;
  /** When the topic comes back for a re-test, and whether that is now. */
  retestAt: string | null;
  retestDue: boolean;
}

/** The official topic a shared row belongs to, for display — bilingual, with
 *  its subject and (school-track only) class level, when available. Null
 *  only if the topic itself could not be looked up; the viewer falls back to
 *  the raw topicId in that case. */
export interface SharedTopicRef {
  nameHi: string;
  nameEn: string;
  subjectHi: string | null;
  subjectEn: string | null;
  classLevel: number | null;
}

/** Learn/Examples content kept for other students on the same official topic
 *  and (optional) lesson — OL shared-content reuse, on the Super Admin page. */
export interface SharedTopicLessonView {
  id: string;
  topicId: string;
  topic: SharedTopicRef | null;
  locale: 'hi' | 'en';
  ageMode: AgeMode;
  level: string;
  timesUsed: number;
  createdAt: string;
  content: { explanation: string; examples: { question: string; steps: string; answer: string }[] };
}

/** A checked Practice or Check question set kept for other students — same
 *  reuse as SharedTopicLessonView, on the Super Admin page. */
export interface SharedTopicQuestionSetView {
  id: string;
  topicId: string;
  topic: SharedTopicRef | null;
  locale: 'hi' | 'en';
  ageMode: AgeMode;
  level: string;
  kind: 'practice' | 'check';
  timesUsed: number;
  createdAt: string;
  questions: { id: string; text: string; options: { key: string; text: string }[]; correctKey: string; explanation: string | null }[];
}
