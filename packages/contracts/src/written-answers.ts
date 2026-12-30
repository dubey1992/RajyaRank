import { z } from 'zod';

/** A stored asset over this is refused for automatic marking, same ceiling
 *  as MAX_PAPER_READ_BYTES in student-papers.ts (AU-06). */
export const MAX_WRITTEN_ANSWER_READ_BYTES = 30 * 1024 * 1024;

/** The student types or photographs a short/long answer, for a question on
 *  a paper already in "My papers" (AU-06). Exactly one of answerText /
 *  answerImageAssetId is given — never both, never neither. */
export const markWrittenAnswerSchema = z
  .object({
    questionNumber: z.string().trim().min(1).max(10),
    questionText: z.string().trim().min(1).max(2000),
    /** The marks the question is out of, if the student knows it — shown
     *  back as "out of N"; left null when not given. */
    maxMarks: z.number().int().min(1).max(100).optional(),
    answerText: z.string().trim().min(1).max(8000).optional(),
    answerImageAssetId: z.guid().optional(),
  })
  .refine((v) => !!v.answerText !== !!v.answerImageAssetId, { message: 'Give either a typed answer or a photographed one, not both or neither.' });
export type MarkWrittenAnswer = z.infer<typeof markWrittenAnswerSchema>;

export interface StudentWrittenAnswerView {
  id: string;
  paperId: string;
  questionNumber: string;
  questionText: string;
  answerText: string | null;
  answerImageAssetId: string | null;
  /** Null exactly when marking didn't happen (AI off, or the checker
   *  couldn't be reached/parsed) — shown as "not marked yet", never as a
   *  zero (AU-06, same fail-open discipline as answer-check.service.ts). */
  marksAwarded: number | null;
  maxMarks: number | null;
  feedback: string | null;
  markedByAi: boolean;
  createdAt: string;
}
