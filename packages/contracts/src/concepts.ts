import { z } from 'zod';
import type { SyllabusTopic } from './tutor-plan';

export interface ConceptView {
  id: string;
  examId: string;
  parentConceptId: string | null;
  code: string;
  nameHi: string;
  nameEn: string;
  syllabusVersion: string | null;
  sequence: number;
  lessonCount: number;
  questionCount: number;
}

export const upsertConceptSchema = z.object({
  examId: z.guid(),
  parentConceptId: z.guid().optional(),
  code: z.string().min(1).max(60),
  nameHi: z.string().min(1).max(200),
  nameEn: z.string().min(1).max(200),
  syllabusVersion: z.string().max(60).optional(),
  sequence: z.number().int().min(0).default(0),
});
export type UpsertConcept = z.infer<typeof upsertConceptSchema>;

/** Readiness score breakdown — the five weighted dimensions shown verbatim in
 *  the student-facing explainer modal, each 0-100. */
export interface ReadinessBreakdown {
  conceptMastery: number;
  syllabusCoverage: number;
  revisionRetention: number;
  testEfficiency: number;
  consistency: number;
}

export type ReadinessView =
  | { available: true; score: number; breakdown: ReadinessBreakdown }
  | { available: false; reason: 'ONBOARDING_INCOMPLETE' | 'NO_CONCEPTS_AUTHORED' };

export interface ConceptLessonLink {
  lessonId: string;
  titleHi: string;
  titleEn: string;
}

export interface ConceptQuestionLink {
  questionId: string;
  textHi: string | null;
  textEn: string | null;
}

/** Typeahead search results for the Concept Graph's Link-lesson/Link-question
 *  pickers — lesson/question ids are raw UUIDs never otherwise surfaced in the
 *  admin UI, so staff search by title/text instead of needing to already know one. */
export interface ConceptLessonSearchResult {
  id: string;
  titleHi: string;
  titleEn: string;
  courseTitleHi: string;
  courseTitleEn: string;
}

export interface ConceptQuestionSearchResult {
  id: string;
  textHi: string | null;
  textEn: string | null;
}

/** Public, unauthenticated syllabus view (AT-01) — every published lesson
 *  linked to a concept is listed (no entitlement check here: the lesson page
 *  itself enforces access when a visitor actually opens one), never a
 *  question's text, and never anything about any one student. */
export interface PublicSyllabusLesson {
  lessonId: string;
  titleHi: string;
  titleEn: string;
}

export interface PublicSyllabusNode {
  id: string;
  code: string;
  nameHi: string;
  nameEn: string;
  syllabusVersion: string | null;
  lessons: PublicSyllabusLesson[];
  children: PublicSyllabusNode[];
}

/** A kept AI-drafted syllabus RajyaRank staff have marked "Checked by
 *  RajyaRank" (OL-12's syllabus library) — shown on the public syllabus
 *  page only when RajyaRank has no concepts of its own for the exam. */
export interface PublicCheckedSyllabus {
  title: string;
  locale: 'hi' | 'en';
  /** OFFICIAL or AI (shared_ai_syllabus, no page to cite). */
  source: 'OFFICIAL' | 'AI';
  sourceTitle: string | null;
  sourceUrl: string | null;
  builtAt: string;
  checkedAt: string;
  topics: SyllabusTopic[];
}

export interface PublicSyllabusView {
  examId: string;
  syllabusAvailable: boolean;
  latestSyllabusVersion: string | null;
  /** Most recent Concept.updatedAt across the tree, ISO string — the one
   *  real "last updated" date this data actually carries. */
  lastUpdatedAt: string | null;
  totalConcepts: number;
  concepts: PublicSyllabusNode[];
  /** Set only when syllabusAvailable is false and a checked AI draft exists
   *  for this exam (OL-12 follow-up) — null otherwise, absent when the
   *  tutor_syllabus feature is off. */
  checkedAiDraft?: PublicCheckedSyllabus | null;
}

/** One exam in `GET /syllabus-exam-ids?dates=1`, for the sitemap: how many
 *  topics its public syllabus page shows in each language. */
export interface SyllabusExamRow {
  id: string;
  updatedAt: string | null;
  topics: { hi: number; en: number };
}

/** Admin "syllabus coverage" view (AT-01 item 8) — per exam, how much of the
 *  concept graph still has no linked lesson, so Content Admin/Academic Head
 *  can see authoring gaps without opening every exam's Concept Graph by hand. */
export interface ExamSyllabusCoverage {
  examId: string;
  nameHi: string;
  nameEn: string;
  conceptCount: number;
  conceptsWithNoLessonCount: number;
}
