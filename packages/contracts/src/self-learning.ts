import { z } from 'zod';

/** A school-track onboarding, deliberately separate from `onboardingSchema`
 *  (student.ts) rather than an extension of it — that schema requires
 *  `qualification` (10TH/12TH/...), which has no meaning for a Class 3-8
 *  self-learner, and assumes an adult picking their own stateId/targetDate.
 *  dateOfBirth drives isMinor server-side (never trust a client-sent flag
 *  for something that gates DPDP consent + ad/tracking behaviour). */
export const selfLearningOnboardingSchema = z.object({
  dateOfBirth: z.string().date(),
  // The target school Exam row (e.g. "CBSE Class 7") — a catalog pick only,
  // no free-text option: unlike job-exam onboarding there's no equivalent of
  // "an exam not yet in our catalog" for a fixed K-12 curriculum.
  targetExamId: z.string().uuid(),
  locale: z.enum(['hi', 'en']).optional(),
});
export type SelfLearningOnboarding = z.infer<typeof selfLearningOnboardingSchema>;

/** One school-track Exam the "What do you want to learn?" class picker can
 *  offer — classLevel comes from the Exam's own Course(s), not stored on
 *  Exam itself (see Course.classLevel's doc comment in schema.prisma). */
export interface SelfLearningExamOption {
  examId: string;
  classLevel: number;
  nameHi: string;
  nameEn: string;
  /** True once every topic in this class has at least 2 published placement
   *  questions and the class has at least 20 in total (SL-02) — the start
   *  screen's class picker only lets a student choose a ready class. */
  ready: boolean;
}

export interface SelfLearningTopicReadiness {
  id: string;
  nameHi: string;
  nameEn: string;
  publishedCount: number;
}

/** Super Admin / Content Admin view of how close each school class is to
 *  having real placement content (SL-02) — same readiness rule as
 *  SelfLearningExamOption.ready, broken down per topic. */
export interface SelfLearningReadinessView {
  examId: string;
  classLevel: number;
  nameHi: string;
  nameEn: string;
  totalPublished: number;
  ready: boolean;
  topics: SelfLearningTopicReadiness[];
}

export interface SelfLearningGoalsView {
  learningGoal: 'SELF_LEARNING' | null;
  isMinor: boolean;
  dateOfBirth: string | null;
  targetExamId: string | null;
  targetExamNameHi: string | null;
  targetExamNameEn: string | null;
  classLevel: number | null;
}

export interface PlacementQuestionView {
  questionVersionId: string;
  type: string;
  textHi: string | null;
  textEn: string | null;
  options: unknown;
}

export interface PlacementStartResponse {
  placementAttemptId: string;
  expiresAt: string;
  questions: PlacementQuestionView[];
}

export const placementAnswerSchema = z.object({
  questionVersionId: z.string().uuid(),
  response: z.unknown(),
});

export const submitPlacementSchema = z.object({
  answers: z.array(placementAnswerSchema).min(1).max(40),
});
export type SubmitPlacement = z.infer<typeof submitPlacementSchema>;

export interface LearningPathTopicView {
  topicId: string;
  sequence: number;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  nameHi: string;
  nameEn: string;
  classLevel: number | null;
  strand: string | null;
}

export interface PlacementResultView {
  placementAttemptId: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'EVALUATED';
  startingClassLevel: number | null;
  path: LearningPathTopicView[];
}
