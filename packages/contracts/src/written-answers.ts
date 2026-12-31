import { z } from 'zod';

/** A stored asset over this is refused for automatic marking, same ceiling
 *  as MAX_PAPER_READ_BYTES in student-papers.ts (AU-06). */
export const MAX_WRITTEN_ANSWER_READ_BYTES = 30 * 1024 * 1024;

/** The only photo types a written answer accepts — the server checks this
 *  itself now, not only the page (AU-06 fix: a PDF sent as "the photo"
 *  previously reached the model as if it were an image). */
export const WRITTEN_ANSWER_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** The student types or photographs a short/long answer, for a question on
 *  a paper already in "My papers" (AU-06). Exactly one of answerText /
 *  answerImageAssetId is given — never both, never neither. A second photo
 *  (answerImageAssetId2) is for a long answer that doesn't fit in one shot —
 *  never given without the first (AU-06 fix). */
export const markWrittenAnswerSchema = z
  .object({
    questionNumber: z.string().trim().min(1).max(10),
    questionText: z.string().trim().min(1).max(2000),
    /** The marks the question is out of, if the student knows it. When
     *  given, this is always the maximum the tutor marks out of — the
     *  model's own guess at it is capped to this, never the other way
     *  round (AU-06 fix). */
    maxMarks: z.number().int().min(1).max(100).optional(),
    answerText: z.string().trim().min(1).max(8000).optional(),
    answerImageAssetId: z.guid().optional(),
    answerImageAssetId2: z.guid().optional(),
  })
  .refine((v) => !!v.answerText !== !!v.answerImageAssetId, { message: 'Give either a typed answer or a photographed one, not both or neither.' })
  .refine((v) => !v.answerImageAssetId2 || !!v.answerImageAssetId, { message: 'A second photo needs a first one.' });
export type MarkWrittenAnswer = z.infer<typeof markWrittenAnswerSchema>;

export interface StudentWrittenAnswerView {
  id: string;
  paperId: string;
  questionNumber: string;
  questionText: string;
  answerText: string | null;
  answerImageAssetId: string | null;
  answerImageAssetId2: string | null;
  /** A short-lived signed URL for each photo, so the list can show the
   *  student's own answer back to them (AU-06 fix point 9) — null exactly
   *  when there is no photo in that slot. */
  answerImageUrl: string | null;
  answerImageUrl2: string | null;
  /** Null exactly when marking didn't happen (AI off, the checker couldn't
   *  be reached/parsed, or it timed out) — shown as "not marked yet", never
   *  as a zero (AU-06, same fail-open discipline as answer-check.service.ts). */
  marksAwarded: number | null;
  maxMarks: number | null;
  feedback: string | null;
  markedByAi: boolean;
  /** True exactly when a marking attempt was tried and failed (AI off
   *  aside) — the UI shows "Try marking again" only then, not for a
   *  never-attempted or already-marked row (AU-06 fix). */
  markingFailed: boolean;
  createdAt: string;
}
