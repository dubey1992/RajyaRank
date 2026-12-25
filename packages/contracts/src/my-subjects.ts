import { z } from 'zod';

/** Where a topic came from. RAJYARANK is for lists the app itself builds, and
 *  AI_DRAFT for a syllabus the tutor drafted (OL-12). */
export const TOPIC_SOURCES = ['TYPED', 'VOICE', 'PHOTO', 'RAJYARANK', 'AI_DRAFT'] as const;
export const topicSourceSchema = z.enum(TOPIC_SOURCES);
export type TopicSource = z.infer<typeof topicSourceSchema>;

/** Only stops runaway lists. A whole school year is about 200 topics. */
export const MAX_OWN_TOPICS = 1000;
export const MAX_TOPICS_PER_SAVE = 200;
export const MAX_SYLLABUS_PHOTO_BYTES = 5 * 1024 * 1024;

const label = z.string().trim().max(100).nullish();

export const topicToSaveSchema = z.object({
  subject: label,
  chapter: label,
  name: z.string().trim().min(1).max(200),
  /** How long to study it. 30 when missing. */
  minutes: z.number().int().min(5).max(240).optional(),
});

export const addMyTopicsSchema = z.object({
  source: topicSourceSchema.default('TYPED'),
  topics: z
    .array(topicToSaveSchema)
    .min(1)
    .max(MAX_TOPICS_PER_SAVE),
});
export type AddMyTopics = z.infer<typeof addMyTopicsSchema>;

/** The RajyaRank topic with the same name in the student's class or exam. */
export interface TopicMatch {
  topicId: string;
  nameHi: string;
  nameEn: string;
  /** Its first published lesson, if any. */
  lessonId: string | null;
}

export interface MyTopicView {
  id: string;
  name: string;
  subject: string | null;
  chapter: string | null;
  source: TopicSource;
  done: boolean;
  match: TopicMatch | null;
}

export interface MySubjectsView {
  classLevel: string | null;
  board: string | null;
  topics: MyTopicView[];
}

export interface AddMyTopicsResult extends MySubjectsView {
  added: number;
  /** Left out because the student already has them. */
  skipped: number;
}

/** What the tutor read in a photo. Nothing is saved until the student says so. */
export interface SyllabusSuggestion {
  subject: string | null;
  chapter: string | null;
  name: string;
  alreadyAdded: boolean;
  match: TopicMatch | null;
}
export interface SyllabusPhotoView {
  suggestions: SyllabusSuggestion[];
}
