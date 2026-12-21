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
