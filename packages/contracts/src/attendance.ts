import type { AttendanceStatusValue, BatchSessionDerivedStatus } from './batches';

/** Cross-batch "today" view (AttendanceToday screen) and the per-batch
 *  attendance % report (AttendanceReport screen, basic version — the
 *  "Low attendance -> Intervention Radar" linkage is explicitly Phase 2,
 *  not built here). */

export interface AttendanceTodayRow {
  sessionId: string;
  batchId: string;
  batchNameHi: string;
  batchNameEn: string;
  subjectNameHi: string | null;
  subjectNameEn: string | null;
  teacherName: string | null;
  startsAt: string;
  endsAt: string;
  derivedStatus: BatchSessionDerivedStatus;
  attendanceSummary: { present: number; absent: number; late: number; leave: number; total: number };
  // Phase 2: set once a teacher has gone live on this session (Teacher
  // Today's "Go live" button) — null means no linked live class yet.
  liveClassId: string | null;
  liveClassPhase: 'LIVE_NOW' | 'ENDED' | null;
  // GET /teacher/today only: who "Go live" is for unless the teacher chooses.
  // Null for RajyaRank's own batch, which has no institute to keep it to.
  goLiveAudience?: 'INSTITUTE' | 'PUBLIC' | null;
}

export interface AttendanceReportRow {
  studentId: string;
  studentName: string;
  presentCount: number;
  totalSessions: number;
  percentPresent: number;
}

/** "My batch" student screen — a trailing window of this student's own
 *  sessions (history + the ~14-day-ahead rolling-generated upcoming ones),
 *  for a calendar/heatmap view. `status: null` means the session hasn't
 *  happened yet, or has happened but isn't marked yet. */
export interface StudentAttendanceDay {
  sessionId: string;
  startsAt: string;
  status: AttendanceStatusValue | null;
  derivedStatus: BatchSessionDerivedStatus;
}

export interface StudentBatchAttendanceView {
  batchId: string;
  presentCount: number;
  totalSessions: number;
  percentPresent: number;
  days: StudentAttendanceDay[];
}

/** Teacher's batch screen — AT-06's "weekly teacher summary" default: topics
 *  the batch's tutor turns touched most, and each student's own concepts
 *  below 70% mastery. Built entirely from structured tool-call outputs and
 *  StudentConceptMastery — never from AgentChatMessage.bodyText, per the
 *  backlog's own "not the chat text" default. */
export interface BatchTutorInsightsView {
  batchId: string;
  windowDays: number;
  topicsAskedMost: { title: string; count: number }[];
  weakConceptsByStudent: {
    studentId: string;
    studentName: string;
    concepts: { conceptId: string; nameHi: string; nameEn: string; masteryPercent: number }[];
  }[];
}
