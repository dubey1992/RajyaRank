import { z } from 'zod';
import { CLASS_LEVELS } from './student-start';
import { contentStatusSchema, type ContentStatus } from './content';
import type { PlanStudentRow } from './student-plan-admin';
import { TEST_TYPES, type TestTypeValue } from './reports';

// ── Super Admin: every institute's students and tests (view only) ──────

export const OVERSIGHT_PAGE = 50;
/** The institute filter's value for students with no institute, and for
 *  RajyaRank's own tests. */
export const NO_INSTITUTE = 'NONE';
export const ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED', 'INVITED', 'PENDING_SETUP'] as const;
export type AccountStatusValue = (typeof ACCOUNT_STATUSES)[number];

// Not .uuid(): seeded rows have readable ids.
const id = z.string().min(1).max(80);
const page = z.coerce.number().int().min(1).max(100_000).default(1);
export const oversightPageSchema = z.object({ page });
export type OversightPageQuery = z.infer<typeof oversightPageSchema>;

export const oversightStudentsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  org: id.optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
  /** "class:7", "exam:<id>", or "exam:OTHER" for an exam the student typed. */
  study: z.string().max(90).refine((v) => (v.startsWith('class:') ? (CLASS_LEVELS as readonly string[]).includes(v.slice(6)) : /^exam:./.test(v))).optional(),
  /** A plan's code, PRO (older Plus and Pro), FREE (on free days), ENDED
   *  (free days or plan over) or INSTITUTE. */
  plan: z.string().regex(/^[A-Z_]{1,30}$/).optional(),
  page,
});
export type OversightStudentsQuery = z.infer<typeof oversightStudentsQuerySchema>;

export const oversightTestsQuerySchema = z.object({
  org: id.optional(),
  status: contentStatusSchema.optional(),
  type: z.enum(TEST_TYPES).optional(),
  page,
});
export type OversightTestsQuery = z.infer<typeof oversightTestsQuerySchema>;

export interface OversightInstitute { id: string; name: string; code: string; suspended: boolean; isDemo: boolean }
export interface OversightChoices {
  institutes: OversightInstitute[];
  /** Exams at least one student is studying for. */
  exams: { id: string; nameHi: string; nameEn: string; instituteName: string | null }[];
  plans: { code: string; nameHi: string; nameEn: string }[];
}

/** `total` leaves out the demo institutes; `demo` is how many more rows
 *  belong to them. The pages hold both. */
export interface OversightPage<Row> { rows: Row[]; page: number; total: number; demo: number }

export interface OversightStudentRow {
  id: string;
  name: string | null;
  /** Partly hidden here; shown in full on the student's page. */
  email: string | null;
  phone: string | null;
  institute: OversightInstitute | null;
  /** Both null when not known. From the student's batch if they never said. */
  classLevel: string | null;
  exam: { nameHi: string; nameEn: string } | null;
  status: AccountStatusValue;
  joinedAt: string;
  lastActiveAt: string | null;
}

export interface OversightAttempt { id: string; score: number; maxScore: number; submittedAt: string | null }
export interface OversightStudentDetail extends OversightStudentRow {
  profile: { stateHi: string | null; stateEn: string | null; board: string | null; collegeCourse: string | null; qualification: string | null; /** Null when they never gave a birth date. */ isMinor: boolean | null; language: string };
  courses: { id: string; titleHi: string; titleEn: string; active: boolean; startsAt: string; endsAt: string | null }[];
  batches: { id: string; nameHi: string; nameEn: string; courseHi: string; courseEn: string; status: 'ACTIVE' | 'WAITLISTED' | 'REMOVED'; joinedAt: string }[];
  attendance: {
    counts: Record<AttendanceMark, number>;
    /** The latest classes, newest first. */
    recent: { id: string; status: AttendanceMark; startsAt: string; batchHi: string; batchEn: string }[];
  };
  tests: { rows: (OversightAttempt & { testId: string; titleHi: string; titleEn: string; type: TestTypeValue })[]; page: number; total: number };
  /** For a student without an institute: as on the Student plans page. */
  plan: Pick<PlanStudentRow, 'plan' | 'status' | 'endsAt' | 'autopay'> | null;
  /** For a student with an institute who also holds a plan of their own. */
  ownPlan: { nameHi: string; nameEn: string; endsAt: string } | null;
}
export type AttendanceMark = 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE';

export interface OversightTestRow {
  id: string;
  titleHi: string;
  titleEn: string;
  type: TestTypeValue;
  /** Null for RajyaRank's own tests. */
  institute: OversightInstitute | null;
  questions: number;
  status: ContentStatus | null;
  /** Finished attempts. Demo students count only in a demo institute's test. */
  attempts: number;
  /** Percent of full marks; null when nobody has finished it. */
  averagePercent: number | null;
  createdAt: string;
  publishedAt: string | null;
}

export interface OversightTestDetail extends OversightTestRow {
  examHi: string;
  examEn: string;
  durationMinutes: number | null;
  sections: {
    id: string; nameHi: string; nameEn: string;
    questions: {
      id: string; type: string; textHi: string | null; textEn: string | null; marks: number; negativeMarks: number;
      options: { key: string; hi?: string; en?: string }[];
      /** Option keys, TRUE or FALSE, { value, tolerance } or { left, right } pairs. */
      correctAnswer: unknown;
      explanationHi: string | null; explanationEn: string | null;
    }[];
  }[];
  /** `studentId` is null when the student's account was deleted. */
  results: { rows: (OversightAttempt & { studentId: string | null; studentName: string | null; institute: OversightInstitute | null })[]; page: number; total: number };
}
