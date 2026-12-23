import { z } from 'zod';

/** Official exam-body notice → human-reviewed → publish updates the Exam
 *  calendar + tags affected Concepts with a syllabus version + notifies
 *  students targeting that exam (Phase 4, Notification-to-Action pipeline).
 *  Deliberately a flat, single-row content type — the same right-sized
 *  ContentStatus subset Current Affairs uses (DRAFT/SUBMITTED/
 *  CORRECTION_REQUIRED/PUBLISHED/UNPUBLISHED/ARCHIVED), not the full
 *  versioned lesson state machine. No AI/extraction-confidence concept —
 *  every field here is human-entered. */
export const upsertOfficialNoticeSchema = z.object({
  examId: z.string().uuid(),
  noticeNumber: z.string().min(1).max(100),
  publishedDate: z.string().min(1), // YYYY-MM-DD, parsed server-side
  sourceUrl: z.string().url().max(500).optional(),
  sourceAssetId: z.string().uuid().optional(),
  titleHi: z.string().min(1).max(200),
  titleEn: z.string().min(1).max(200),
  bodyHi: z.string().min(1),
  bodyEn: z.string().min(1),
  proposedApplicationDeadline: z.string().optional(),
  proposedExamDate: z.string().optional(),
  affectedConceptIds: z.array(z.string().uuid()).default([]),
  syllabusVersionTag: z.string().max(60).optional(),
  // "Am I eligible?" job check (Phase 10) — empty array / missing range means
  // "not restricted by this criterion", not "nobody qualifies".
  minAge: z.number().int().min(0).max(120).optional(),
  maxAge: z.number().int().min(0).max(120).optional(),
  eligibleQualifications: z.array(z.string().max(30)).default([]),
  eligibleCategories: z.array(z.string().max(30)).default([]),
});
export type UpsertOfficialNotice = z.infer<typeof upsertOfficialNoticeSchema>;

export interface OfficialNoticeView {
  id: string;
  examId: string;
  examNameHi: string;
  examNameEn: string;
  noticeNumber: string;
  publishedDate: string;
  sourceUrl: string | null;
  sourceAssetId: string | null;
  titleHi: string;
  titleEn: string;
  bodyHi: string;
  bodyEn: string;
  proposedApplicationDeadline: string | null;
  proposedExamDate: string | null;
  affectedConceptIds: string[];
  syllabusVersionTag: string | null;
  minAge: number | null;
  maxAge: number | null;
  eligibleQualifications: string[];
  eligibleCategories: string[];
  status: string;
  publishedAt: string | null;
  correctionReason: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Per-criterion verdict for the rule-based "Am I eligible?" check —
 *  UNKNOWN (not a guessed MATCH/MISMATCH) when the student's own profile is
 *  missing the fact needed to decide; NOT_APPLICABLE when the notice itself
 *  doesn't restrict on that criterion. Never produced by a model. */
export type EligibilityVerdict = 'MATCH' | 'MISMATCH' | 'UNKNOWN' | 'NOT_APPLICABLE';

export interface EligibilityCheckResult {
  overall: 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'UNKNOWN';
  age: { verdict: EligibilityVerdict; minAge: number | null; maxAge: number | null; studentAge: number | null };
  qualification: { verdict: EligibilityVerdict; eligible: string[]; studentQualification: string | null };
  category: { verdict: EligibilityVerdict; eligible: string[]; studentCategory: string | null };
}
