import { z } from 'zod';

/** A stored asset over this is refused for automatic reading with a clear
 *  message instead of an opaque API error — comfortably under Claude's own
 *  per-request document ceiling (AU-05). */
export const MAX_PAPER_READ_BYTES = 30 * 1024 * 1024;

/** A scanned PDF over this many pages is refused for automatic reading, with
 *  a clear message, before it's ever sent to the model — the slow part of a
 *  long scan is the read itself, not just its byte size (AU-05 fix). A real
 *  prelims paper rarely runs past 40 pages even scanned at low density. */
export const MAX_PAPER_PAGES = 40;

/** One multiple-choice option exactly as printed: its own label (1/2/3/4,
 *  A/B/C/D, क/ख/ग/घ, ...) kept separate from its text, so the answer sheet
 *  can show the paper's own labels and the student's answer is compared in
 *  the same labels (AU-05 fix) — never a label this product re-numbers. */
export const studentPaperOptionSchema = z.object({
  label: z.string().trim().min(1).max(5),
  text: z.string().trim().max(300),
});
export type StudentPaperOption = z.infer<typeof studentPaperOptionSchema>;

/** One question as the tutor's own paper reader (AU-05) extracted it, kept
 *  by its own printed number — not a sequential box index — whenever the
 *  reader found any, regardless of whether a key was also found: a key that
 *  only covers some questions still needs these for the rest (AU-05 fix). */
export const studentPaperQuestionSchema = z.object({
  number: z.string().trim().min(1).max(10),
  text: z.string().trim().min(1).max(2000),
  options: z.array(studentPaperOptionSchema).max(8).optional(),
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
  /** Passed through, possibly edited by the student, from readStudentPaper's
   *  own response (AU-05) — kept whenever the reader found any questions,
   *  even alongside an answer key that only covers some of them, so the rest
   *  can still be marked by the tutor itself without the file being read
   *  again (AU-05 fix: previously discarded whenever any key was present). */
  questions: z.array(studentPaperQuestionSchema).max(500).optional(),
});
export type CreateStudentPaper = z.infer<typeof createStudentPaperSchema>;

/** What reading an uploaded paper (AU-05) gives back — a suggestion the
 *  student reviews (and can correct) before calling create(), never saved
 *  by itself. */
export interface StudentPaperReadResult {
  title: string | null;
  year: number | null;
  /** Pre-formatted for the same answerKeyText field create() already takes
   *  ("1:A, 2:B, ..."); empty when the page showed no key, or showed one for
   *  only some questions (both the key and `questions` are then non-empty). */
  answerKeyText: string;
  questionCount: number | null;
  /** Present whenever the reader found any questions — kept even alongside
   *  a partial key (AU-05 fix), so the student can review and correct them,
   *  and so the rest can still be marked by the tutor at submit time. */
  questions: StudentPaperQuestion[];
  /** How many questions the reader found but left out because they looked
   *  like they contained a phone, roll or Aadhaar number — 0 when none were
   *  (AU-05 fix: previously silent). */
  droppedForPrivacy: number;
}

/** A read that was started and carries on by itself. One that failed answers
 *  with the error itself. */
export interface StudentPaperReadStatus {
  status: 'READING' | 'READY';
  result: StudentPaperReadResult | null;
}

export const submitStudentPaperAttemptSchema = z.object({
  /** { [questionNumber]: "A" } — same key format as the parsed answer key. */
  answers: z.record(z.string(), z.string()),
});
export type SubmitStudentPaperAttempt = z.infer<typeof submitStudentPaperAttemptSchema>;

/** What starting a timed-practice attempt gives back (AU-05 fix). `questions`
 *  is present, with the paper's own printed numbers and options, exactly
 *  when the reader extracted them — the answer sheet renders real boxes and
 *  shows real option labels for those. Null means a hand-typed paper with
 *  only a question count: the answer sheet falls back to sequential 1..n
 *  boxes, as it always has. */
export interface StartStudentPaperAttempt {
  attemptId: string;
  assetId: string;
  questionCount: number;
  questions: StudentPaperQuestion[] | null;
}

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

/** One question's outcome in an AI-involved attempt (AU-05 fix): a key that
 *  only covers some questions can mix 'correct'/'incorrect' (from the key or
 *  the tutor's own check) with 'not_marked' (neither could judge it) in the
 *  same attempt — never guessed, and 'not_marked' never counted in
 *  score/maxScore. */
export interface StudentPaperMarkNote {
  number: string;
  status: 'correct' | 'incorrect' | 'not_marked';
}

export interface StudentPaperAttemptResult {
  id: string;
  paperId: string;
  /** Null when nothing at all could be scored — no answer key, and the
   *  tutor couldn't mark any question either — "submitted for manual
   *  review", not "scored zero". The UI must tell these apart. maxScore
   *  only ever counts questions that were actually judged (by the key or
   *  the tutor), never the paper's full question count (AU-05 fix). */
  score: number | null;
  maxScore: number | null;
  submittedAt: string;
  /** True when at least one question in `score` came from the tutor marking
   *  it itself (AU-05) rather than a straight answer-key comparison. */
  aiMarked: boolean;
  /** One entry per question in the paper's own numbering — present whenever
   *  any question was AI-marked or left unmarked, not only for a pure
   *  key-scored attempt. */
  markNotes?: StudentPaperMarkNote[];
}
