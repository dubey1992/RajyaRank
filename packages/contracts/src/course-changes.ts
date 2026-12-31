import { z } from 'zod';

/** The course wording an institute may suggest new text for. Approving copies
 *  these onto the course. Anything else (a chapter, a price) goes in the note. */
export const COURSE_CHANGE_FIELDS = ['titleHi', 'titleEn', 'descHi', 'descEn', 'coursePromiseHi', 'coursePromiseEn'] as const;
export type CourseChangeField = (typeof COURSE_CHANGE_FIELDS)[number];
export type CourseChanges = Partial<Record<CourseChangeField, string>>;

/** How many suggestions one institute can have waiting on one course. */
export const COURSE_CHANGES_WAITING_MAX = 5;

const title = z.string().trim().min(2).max(200).optional();
const long = z.string().trim().min(1).max(4000).optional();
export const suggestCourseChangeSchema = z
  .object({
    changes: z.object({ titleHi: title, titleEn: title, descHi: long, descEn: long, coursePromiseHi: long, coursePromiseEn: long }).strict().default({}),
    note: z.string().trim().max(2000).default(''),
  })
  .refine((v) => v.note.length > 0 || Object.values(v.changes).some((x) => x !== undefined), { message: 'Change some text or write a note.', path: ['note'] });
export type SuggestCourseChange = z.infer<typeof suggestCourseChangeSchema>;

export const answerCourseChangeSchema = z.object({ reply: z.string().trim().max(1000).default('') });
export type AnswerCourseChange = z.infer<typeof answerCourseChangeSchema>;

export const COURSE_CHANGE_STATUSES = ['PENDING', 'APPROVED', 'DECLINED'] as const;
export type CourseChangeStatus = (typeof COURSE_CHANGE_STATUSES)[number];

export const courseChangesQuerySchema = z.object({ courseId: z.string().max(60).optional(), status: z.enum(COURSE_CHANGE_STATUSES).optional() });
export type CourseChangesQuery = z.infer<typeof courseChangesQuerySchema>;

export interface CourseChangeView {
  id: string;
  course: { id: string; code: string; titleHi: string; titleEn: string };
  /** The course's text now, for every field the suggestion changes. */
  current: Partial<Record<CourseChangeField, string | null>>;
  changes: CourseChanges;
  note: string;
  status: CourseChangeStatus;
  instituteName: string;
  requestedByName: string;
  createdAt: string;
  reviewedAt: string | null;
  reply: string | null;
}
