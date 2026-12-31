import { z } from 'zod';
import { CLASS_LEVELS } from './student-start';

export const currentAffairScopeSchema = z.enum(['NATIONAL', 'BIHAR', 'JHARKHAND']);
export type CurrentAffairScope = z.infer<typeof currentAffairScopeSchema>;

/** AU-08: one multiple-choice question on a current-affairs item, testing
 *  only that item — never general knowledge. 4 options, one right index,
 *  everything bilingual since the student may read either language. */
export const currentAffairQuizQuestionSchema = z.object({
  questionHi: z.string().min(1),
  questionEn: z.string().min(1),
  options: z.array(z.object({ hi: z.string().min(1), en: z.string().min(1) })).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanationHi: z.string().min(1),
  explanationEn: z.string().min(1),
});
export type CurrentAffairQuizQuestion = z.infer<typeof currentAffairQuizQuestionSchema>;
export const currentAffairQuizSchema = z.array(currentAffairQuizQuestionSchema).length(5);

/** Current Affairs is a flat, single-row-per-item content type (no versions,
 *  no course/topic hierarchy) — deliberately a right-sized subset of the
 *  shared ContentStatus lesson enum (DRAFT/SUBMITTED/CORRECTION_REQUIRED/
 *  PUBLISHED/UNPUBLISHED/ARCHIVED), not the full lesson state machine. */
export interface CurrentAffairView {
  id: string;
  dateFor: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string;
  bodyEn: string;
  category: string;
  scope: CurrentAffairScope;
  source: string | null;
  status: string;
  publishedAt: string | null;
  correctionReason: string | null;
  createdBy: string | null;
  orgName: string | null;
  /** AU-08: true when "Generate today's draft" wrote this row instead of a
   *  maker typing it by hand — still goes through the same review. */
  draftedByAi: boolean;
  /** AU-08's 5-question quiz on this item. Null for every row with no quiz
   *  (everything written before AU-08, and any hand-written item). */
  quiz: CurrentAffairQuizQuestion[] | null;
  /** Null on both: suits every student, same as before this field existed. */
  minClassLevel: string | null;
  maxClassLevel: string | null;
  createdAt: string;
  updatedAt: string;
}

export const upsertCurrentAffairSchema = z
  .object({
    dateFor: z.string().min(1), // YYYY-MM-DD, parsed server-side
    titleHi: z.string().min(1).max(200),
    titleEn: z.string().min(1).max(200),
    bodyHi: z.string().min(1),
    bodyEn: z.string().min(1),
    category: z.string().min(1).max(60),
    scope: currentAffairScopeSchema.default('NATIONAL'),
    source: z.string().max(300).optional(),
    minClassLevel: z.enum(CLASS_LEVELS).nullable().optional(),
    maxClassLevel: z.enum(CLASS_LEVELS).nullable().optional(),
  })
  .refine((d) => !d.minClassLevel || !d.maxClassLevel || CLASS_LEVELS.indexOf(d.minClassLevel) <= CLASS_LEVELS.indexOf(d.maxClassLevel), {
    message: 'Minimum class must come before the maximum class.',
    path: ['maxClassLevel'],
  });
export type UpsertCurrentAffair = z.infer<typeof upsertCurrentAffairSchema>;
