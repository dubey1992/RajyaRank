import { z } from 'zod';

/** A stored asset over this is refused for automatic reading with a clear
 *  message instead of an opaque API error — comfortably under Claude's own
 *  per-request document ceiling (AU-05). */
export const MAX_PAPER_READ_BYTES = 30 * 1024 * 1024;

/** One question as the tutor's own paper reader (AU-05) extracted it — kept
 *  only when the paper showed no answer key, so a later attempt can still be
 *  marked without re-reading the file. */
export const studentPaperQuestionSchema = z.object({
  number: z.string().trim().min(1).max(10),
  text: z.string().trim().min(1).max(2000),
  options: z.array(z.string().trim().max(300)).max(8).optional(),
});
export type StudentPaperQuestion = z.infer<typeof studentPaperQuestionSchema>;

/** Student-uploaded previous-year paper. assetId is an already-uploaded
 *  MediaAsset id via the student upload-intent/complete flow (mirrors the
 *  staff flow in asset.ts exactly, same contracts reused). answerKey is
 *  optional and entirely student-typed — a paper with none just never
 *  auto-scores, which is correct, not a missing feature. */
export const createStudentPaperSchema = z.object({
  title: z.string().trim().min(1).max(200),
  assetId: z.guid(),
  examId: z.guid().optional(),
  year: z.number().int().min(1990).max(2100).optional(),
  /** So the timed-practice answer sheet knows how many slots to render even
   *  before/without an answer key — derived from the key's length server-side
   *  if left unset but a key is given. */
  questionCount: z.number().int().min(1).max(500).optional(),
  /** "1:A, 2:C, 3:B" — lenient free-text the student types, parsed into
   *  { [questionNumber]: key }. Parsing happens server-side (not trusted
   *  client JSON) so a malformed paste can't corrupt the stored shape. */
  answerKeyText: z.string().trim().max(5000).optional(),
  /** Passed through unedited from readStudentPaper's own response (AU-05),
   *  when the paper had no answer key — lets a later attempt be marked by
   *  the tutor itself without the file being read again. */
  questions: z.array(studentPaperQuestionSchema).max(500).optional(),
});
export type CreateStudentPaper = z.infer<typeof createStudentPaperSchema>;

/** What reading an uploaded paper (AU-05) gives back — a suggestion the
 *  student reviews before calling create(), never saved by itself. */
export interface StudentPaperReadResult {
  title: string | null;
  year: number | null;
  /** Pre-formatted for the same answerKeyText field create() already takes
   *  ("1:A, 2:B, ..."); empty when the page showed no key. */
  answerKeyText: string;
  questionCount: number | null;
  /** Empty whenever answerKeyText is non-empty — nothing left to mark later. */
  questions: StudentPaperQuestion[];
}

export const submitStudentPaperAttemptSchema = z.object({
  /** { [questionNumber]: "A" } — same key format as the parsed answer key. */
  answers: z.record(z.string(), z.string()),
});
export type SubmitStudentPaperAttempt = z.infer<typeof submitStudentPaperAttemptSchema>;

export interface StudentPaperView {
  id: string;
  title: string;
  year: number | null;
  questionCount: number | null;
  hasAnswerKey: boolean;
  /** True when the tutor's own paper reader (AU-05) extracted questions and
   *  found no answer key — an objective DB fact, independent of whether
   *  ai_paper_reading is paused right now. Combine with the student's own
   *  known/paused features (from /auth/me) to decide what to say about
   *  automatic marking; the server doesn't repeat that check per paper. */
  hasQuestions: boolean;
  assetId: string;
  bestScore: number | null; // percent, null if never submitted or no answer key
  createdAt: string;
}

export interface StudentPaperAttemptResult {
  id: string;
  paperId: string;
  /** Null when the paper has no answer key and wasn't AI-marked either —
   *  "submitted for manual review", not "scored zero". The UI must tell
   *  these apart. */
  score: number | null;
  maxScore: number | null;
  submittedAt: string;
  /** True when `score` came from the tutor marking each answer itself
   *  (AU-05) rather than a straight answer-key comparison — shown as
   *  "Marked by RajyaRank AI Tutor", never as an official mark. */
  aiMarked: boolean;
  /** One entry per question the tutor marked, in order — present only when
   *  aiMarked is true. */
  markNotes?: { number: string; ok: boolean }[];
}
