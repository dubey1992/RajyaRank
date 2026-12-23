import { z } from 'zod';
import { contentLanguageSchema } from './common';

/** Batches, timetables, roll call and attendance (Phase 1 of the
 *  Batch/Attendance/Teacher feature). `Batch` itself predates this file
 *  (course-scoped, same tenant model as Course/LiveClass); this file covers
 *  only what's new: the extended Batch fields, and BatchSchedule/
 *  BatchMembership/BatchSession/AttendanceRecord. */

export const batchModeSchema = z.enum(['OFFLINE', 'ONLINE', 'HYBRID']);
export type BatchModeValue = z.infer<typeof batchModeSchema>;

export const batchStatusSchema = z.enum(['DRAFT', 'ADMISSIONS_OPEN', 'RUNNING', 'COMPLETED', 'ARCHIVED']);
export type BatchStatusValue = z.infer<typeof batchStatusSchema>;

export const batchMembershipStatusSchema = z.enum(['ACTIVE', 'WAITLISTED', 'REMOVED']);
export type BatchMembershipStatusValue = z.infer<typeof batchMembershipStatusSchema>;

export const batchMembershipMethodSchema = z.enum(['MANUAL', 'CSV', 'CODE', 'SMART_RULE', 'MOVED']);
export type BatchMembershipMethodValue = z.infer<typeof batchMembershipMethodSchema>;

export const attendanceStatusSchema = z.enum(['PRESENT', 'ABSENT', 'LATE', 'LEAVE']);
export type AttendanceStatusValue = z.infer<typeof attendanceStatusSchema>;

export const attendanceSourceSchema = z.enum(['MANUAL', 'LIVE_CLASS', 'TEST']);
export type AttendanceSourceValue = z.infer<typeof attendanceSourceSchema>;

/** Always derived at read time from `cancelled` / now() vs `endsAt` / whether
 *  AttendanceRecords exist — never stored (see BatchSession's own schema
 *  comment). LOCKED means >24h past endsAt with no override applied yet;
 *  marking a LOCKED session still works but requires attendance.override. */
export type BatchSessionDerivedStatus = 'SCHEDULED' | 'NOT_MARKED' | 'LOCKED' | 'CANCELLED';

export interface BatchView {
  id: string;
  courseId: string;
  courseTitleHi: string;
  courseTitleEn: string;
  code: string;
  nameHi: string;
  nameEn: string;
  mode: BatchModeValue;
  capacity: number | null;
  language: z.infer<typeof contentLanguageSchema> | null;
  room: string | null;
  status: BatchStatusValue;
  joinCode: string | null;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  studentCount: number;
  waitlistCount: number;
  createdAt: string;
  // Fix-note item 9 — courses this batch covers in addition to its one
  // primary course above (e.g. a GS batch that also covers Maths). Every
  // scope/permission check still keys off courseId alone; this is additive.
  additionalCourses: { courseId: string; courseTitleHi: string; courseTitleEn: string }[];
}

export const addBatchCourseSchema = z.object({ courseId: z.string().uuid() });
export type AddBatchCourseInput = z.infer<typeof addBatchCourseSchema>;

export interface BatchScheduleView {
  id: string;
  batchId: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  subjectId: string | null;
  subjectNameHi: string | null;
  subjectNameEn: string | null;
  teacherId: string | null;
  teacherName: string | null;
  room: string | null;
}

/** Teacher's own weekly timetable row — AttendanceService#myTimetable. One
 *  row per recurring BatchSchedule slot, not per session instance. */
export interface TeacherTimetableRow {
  scheduleId: string;
  batchId: string;
  batchNameHi: string;
  batchNameEn: string;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  subjectNameHi: string | null;
  subjectNameEn: string | null;
  room: string | null;
}

/** Teacher's own "My batches" list — AttendanceService#myBatches.
 *  `attendancePercent` is null until the batch has at least one past,
 *  marked session. `lowAttendance` flags the <75% threshold the fix-note
 *  asked for; there is no `latestTestAveragePercent` field here — tests
 *  aren't batch-scoped yet (tracked separately), so that sort criterion
 *  isn't available until that ships. */
export interface TeacherBatchSummaryRow {
  batchId: string;
  batchNameHi: string;
  batchNameEn: string;
  studentCount: number;
  attendancePercent: number | null;
  lowAttendance: boolean;
}

/** Head-facing per-teacher activity summary — AttendanceService#
 *  teacherActivitySummary. Trailing-30-day window, same LATE-counts-as-
 *  present/LEAVE-excluded math as AttendanceReportRow. */
export interface TeacherActivitySummaryRow {
  teacherId: string;
  teacherName: string;
  classesHeld: number;
  classesNotMarked: number;
  avgAttendancePercent: number | null;
}

export interface BatchMembershipView {
  id: string;
  batchId: string;
  studentId: string;
  studentName: string;
  studentPhone: string | null;
  status: BatchMembershipStatusValue;
  method: BatchMembershipMethodValue;
  note: string | null;
  joinedAt: string;
}

export interface BatchSessionView {
  id: string;
  batchId: string;
  scheduleId: string | null;
  subjectId: string | null;
  subjectNameHi: string | null;
  subjectNameEn: string | null;
  teacherId: string | null;
  teacherName: string | null;
  startsAt: string;
  endsAt: string;
  cancelled: boolean;
  cancelReason: string | null;
  topicCoveredHi: string | null;
  topicCoveredEn: string | null;
  homeworkHi: string | null;
  homeworkEn: string | null;
  noteFileId: string | null;
  noteFileName: string | null;
  derivedStatus: BatchSessionDerivedStatus;
  attendanceSummary: { present: number; absent: number; late: number; leave: number; total: number };
}

/** Student-facing "Class notes" list row — AttendanceService#myClassNotes. */
export interface ClassNoteView {
  sessionId: string;
  batchId: string;
  startsAt: string;
  subjectNameHi: string | null;
  subjectNameEn: string | null;
  topicCoveredHi: string | null;
  topicCoveredEn: string | null;
  homeworkHi: string | null;
  homeworkEn: string | null;
  noteFileId: string | null;
  noteFileName: string | null;
}

export interface AttendanceRecordRow {
  studentId: string;
  studentName: string;
  status: AttendanceStatusValue | null;
  source: AttendanceSourceValue | null;
  note: string | null;
  markedBy: string | null;
  markedAt: string | null;
}

const scheduleEntrySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(0).max(1439),
    subjectId: z.string().optional(),
    teacherId: z.string().uuid().optional(),
    room: z.string().optional(),
  })
  .refine((v) => v.endMinute > v.startMinute, { message: 'endMinute must be after startMinute', path: ['endMinute'] });

// Named createBatchWizardSchema (not createBatchSchema) — course.ts already
// exports a minimal createBatchSchema/CreateBatch for a legacy, currently
// UI-unused CoursesController#addBatch endpoint (code/name/dates only, no
// mode/capacity/schedules/students). This one is the real Phase-1
// Create-Batch-wizard payload (basics + timetable + manual student add).
export const createBatchWizardSchema = z.object({
  courseId: z.string().uuid(),
  code: z.string().min(1),
  nameHi: z.string().min(1),
  nameEn: z.string().min(1),
  mode: batchModeSchema.default('OFFLINE'),
  capacity: z.number().int().positive().optional(),
  language: contentLanguageSchema.optional(),
  room: z.string().optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  // Server generates a short unique code when omitted — see
  // BatchesService#generateJoinCode.
  joinCode: z.string().min(4).optional(),
  schedules: z.array(scheduleEntrySchema).default([]),
  // Phase 1 manual-add only (id, phone or email) — the smart-rule engine half
  // of the prototype's CreateStudents wizard is Phase 2 (see plan correction #1).
  studentIdentifiers: z.array(z.string().min(1)).default([]),
});
export type CreateBatchWizardInput = z.infer<typeof createBatchWizardSchema>;

export const updateBatchSchema = z.object({
  nameHi: z.string().min(1).optional(),
  nameEn: z.string().min(1).optional(),
  mode: batchModeSchema.optional(),
  capacity: z.number().int().positive().nullable().optional(),
  language: contentLanguageSchema.nullable().optional(),
  room: z.string().nullable().optional(),
  status: batchStatusSchema.optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
});
export type UpdateBatchInput = z.infer<typeof updateBatchSchema>;

export const addScheduleSchema = scheduleEntrySchema;
export type AddScheduleInput = z.infer<typeof addScheduleSchema>;

export const updateScheduleSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6).optional(),
  startMinute: z.number().int().min(0).max(1439).optional(),
  endMinute: z.number().int().min(0).max(1439).optional(),
  subjectId: z.string().nullable().optional(),
  teacherId: z.string().uuid().nullable().optional(),
  room: z.string().nullable().optional(),
});
export type UpdateScheduleInput = z.infer<typeof updateScheduleSchema>;

export const clashCheckSchema = z.object({
  teacherId: z.string().uuid(),
  dayOfWeek: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(0).max(1439),
  excludeScheduleId: z.string().uuid().optional(),
});
export type ClashCheckInput = z.infer<typeof clashCheckSchema>;

export const addMembersSchema = z.object({
  identifiers: z.array(z.string().min(1)).min(1),
  method: batchMembershipMethodSchema.default('MANUAL'),
});
export type AddMembersInput = z.infer<typeof addMembersSchema>;

export const moveMemberSchema = z.object({ targetBatchId: z.string().uuid() });
export type MoveMemberInput = z.infer<typeof moveMemberSchema>;

export const joinByCodeSchema = z.object({ joinCode: z.string().min(1) });
export type JoinByCodeInput = z.infer<typeof joinByCodeSchema>;

export const markAttendanceSchema = z.object({
  records: z
    .array(z.object({ studentId: z.string().uuid(), status: attendanceStatusSchema, note: z.string().optional() }))
    .min(1),
  // Required by the service (not here) only when the session is actually
  // locked (>24h past endsAt) — see AttendanceService#mark.
  overrideReason: z.string().min(1).optional(),
});
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;

// Empty string clears a field (the UI prefills the form with whatever's
// already saved, so submitting the whole form each time — not a per-field
// patch — matches how markAttendanceSchema's roster save already works).
export const addClassNoteSchema = z.object({
  topicCoveredHi: z.string().trim().max(500).optional(),
  topicCoveredEn: z.string().trim().max(500).optional(),
  homeworkHi: z.string().trim().max(1000).optional(),
  homeworkEn: z.string().trim().max(1000).optional(),
  // Omitted leaves whatever file is already attached untouched — there's no
  // "remove file" affordance yet, only "attach/replace".
  noteFileId: z.string().uuid().optional(),
});
export type AddClassNoteInput = z.infer<typeof addClassNoteSchema>;

// Head-direct session control (fix-note item 10) — distinct from the
// automatic cancel that TeacherLeaveRequest.approve() performs when a leave
// is approved without a substitute; this is a Head choosing to cancel/move a
// session for any other reason (venue clash, exam holiday, etc).
export const cancelSessionSchema = z.object({ reason: z.string().trim().min(1).max(500) });
export type CancelSessionInput = z.infer<typeof cancelSessionSchema>;

export const rescheduleSessionSchema = z.object({
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
});
export type RescheduleSessionInput = z.infer<typeof rescheduleSessionSchema>;

export interface AddMembersResponse {
  added: BatchMembershipView[];
  unresolvedIdentifiers: string[];
}

// ── Smart-batch rule engine (Phase 2) ────────────────────────────────

export const batchMatchFieldSchema = z.enum(['stateId', 'targetExamId', 'qualification']);
export type BatchMatchFieldValue = z.infer<typeof batchMatchFieldSchema>;

export const batchMatchConditionSchema = z.object({
  field: batchMatchFieldSchema,
  value: z.string().min(1),
});
export type BatchMatchCondition = z.infer<typeof batchMatchConditionSchema>;

export const batchMatchRuleSchema = z.object({
  conditions: z.array(batchMatchConditionSchema).min(1).max(5),
});
export type BatchMatchRuleInput = z.infer<typeof batchMatchRuleSchema>;

export const applyMatchRuleSchema = batchMatchRuleSchema.extend({
  mode: z.enum(['AUTO', 'SUGGEST']),
  // Required in SUGGEST mode — the client's picked subset. Always
  // re-intersected server-side against a fresh match query (see
  // BatchesService#applyMatchRule), so a stale/tampered list can't add a
  // non-matching student.
  selectedStudentIds: z.array(z.string().uuid()).optional(),
});
export type ApplyMatchRuleInput = z.infer<typeof applyMatchRuleSchema>;

export const createMatchRuleTemplateSchema = z.object({
  nameHi: z.string().min(1),
  nameEn: z.string().min(1),
  conditions: z.array(batchMatchConditionSchema).min(1).max(5),
});
export type CreateMatchRuleTemplateInput = z.infer<typeof createMatchRuleTemplateSchema>;

export interface BatchMatchPreviewView {
  matchCount: number;
  // Capped at 200 — doubles as the Suggest-mode pick list. matchCount can
  // exceed this array's length for very broad rules.
  students: { id: string; name: string }[];
}

export interface BatchMatchRuleTemplateView {
  id: string;
  nameHi: string;
  nameEn: string;
  conditions: BatchMatchCondition[];
  createdAt: string;
}

// ── Teacher leave/swap requests (Phase 2) ────────────────────────────

export const teacherLeaveRequestStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']);
export type TeacherLeaveRequestStatusValue = z.infer<typeof teacherLeaveRequestStatusSchema>;

export const createLeaveRequestSchema = z.object({
  sessionIds: z.array(z.string().uuid()).min(1).max(10),
  reason: z.string().min(1).max(500),
});
export type CreateLeaveRequestInput = z.infer<typeof createLeaveRequestSchema>;

// Approve only — omitting substituteTeacherId means "approve as a plain
// cancellation" (no swap). Reject takes no body.
export const reviewLeaveRequestSchema = z.object({
  substituteTeacherId: z.string().uuid().optional(),
});
export type ReviewLeaveRequestInput = z.infer<typeof reviewLeaveRequestSchema>;

export interface TeacherLeaveRequestView {
  id: string;
  teacherId: string;
  teacherName: string;
  sessionId: string;
  batchId: string;
  batchNameHi: string;
  batchNameEn: string;
  subjectNameHi: string | null;
  subjectNameEn: string | null;
  startsAt: string;
  endsAt: string;
  reason: string;
  status: TeacherLeaveRequestStatusValue;
  substituteTeacherId: string | null;
  substituteTeacherName: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}
