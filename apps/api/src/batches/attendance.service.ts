import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { defaultLiveClassAudience } from '@rajyarank/contracts';
import type {
  AddClassNoteInput,
  AttendanceRecordRow,
  AttendanceReportRow,
  AttendanceStatusValue,
  AttendanceTodayRow,
  BatchSessionView,
  BatchTutorInsightsView,
  CancelSessionInput,
  ClassNoteView,
  MarkAttendanceInput,
  RescheduleSessionInput,
  StudentBatchAttendanceView,
  TeacherActivitySummaryRow,
  TeacherBatchSummaryRow,
  TeacherTimetableRow,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizationService } from '../authz/authorization.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { notOtherInstitutes, ownInstituteOnly } from '../common/org-scope';
import { NotificationService } from '../notifications/notification.service';
import { announcementEmail } from '../notifications/email-templates/engagement';
import { S3Service } from '../s3/s3.service';
import { BatchesService, sessionDerivedStatus } from './batches.service';

/** Trailing window for the student "My batch" heatmap — comfortably covers
 *  the worker's 14-day-ahead rolling session generation plus a full term's
 *  worth of history for the grid. */
const STUDENT_ATTENDANCE_WINDOW_DAYS = 98;

/** AT-06 — trailing window for the teacher's weekly tutor-insights summary. */
const TUTOR_INSIGHTS_WINDOW_DAYS = 7;

/** AT-06 — a concept counts as weak once mastery drops below this, same
 *  threshold get_exam_syllabus's own masteryByConcept math uses. */
const WEAK_CONCEPT_THRESHOLD_PERCENT = 70;

/** Same phase math as LiveClassesService#phaseOf, duplicated rather than
 *  imported — small and local, same reasoning the worker sweeps use for not
 *  sharing logic across module boundaries. UPCOMING never applies here: a
 *  go-live's startsAt is always the session's own startsAt, which is never
 *  in the future by the time Teacher Today renders it. */
function liveClassFields(lc: { id: string; startsAt: Date; durationMinutes: number; status: string } | null): { liveClassId: string | null; liveClassPhase: 'LIVE_NOW' | 'ENDED' | null } {
  if (!lc || lc.status === 'CANCELLED') return { liveClassId: null, liveClassPhase: null };
  const endsAt = lc.startsAt.getTime() + lc.durationMinutes * 60_000;
  return { liveClassId: lc.id, liveClassPhase: Date.now() < endsAt ? 'LIVE_NOW' : 'ENDED' };
}

/**
 * Roll call / attendance — reads and writes AttendanceRecord against a
 * BatchSession. Reuses BatchesService's scope-check + session view mapping
 * rather than duplicating them (both live in BatchesModule).
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly batches: BatchesService,
    private readonly notifications: NotificationService,
    private readonly s3: S3Service,
  ) {}

  private async loadSessionForStaff(sessionId: string) {
    const session = await this.prisma.batchSession.findFirst({ where: { id: sessionId }, include: { batch: true } });
    if (!session) throw AppError.notFound('Session not found.');
    return session;
  }

  async today(principal: Principal): Promise<AttendanceTodayRow[]> {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);

    const sessions = await this.prisma.batchSession.findMany({
      where: { startsAt: { gte: start, lt: end }, batch: ownInstituteOnly(principal) },
      orderBy: { startsAt: 'asc' },
      include: {
        batch: { select: { id: true, nameHi: true, nameEn: true, courseId: true, course: { select: { orgId: true, stateId: true, examId: true } } } },
        subject: { select: { nameHi: true, nameEn: true } },
        teacher: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
        liveClass: { select: { id: true, startsAt: true, durationMinutes: true, status: true } },
      },
    });

    const allowedCourseIds = new Set<string>();
    const checked = new Map<string, boolean>();
    for (const s of sessions) {
      if (checked.has(s.batch.courseId)) continue;
      const scope = { orgId: s.batch.course.orgId ?? undefined, stateId: s.batch.course.stateId, examId: s.batch.course.examId, courseId: s.batch.courseId };
      const decision = this.authz.check(principal, 'attendance.view', { type: 'batch', scope });
      checked.set(s.batch.courseId, decision.allow);
      if (decision.allow) allowedCourseIds.add(s.batch.courseId);
    }

    const visible = sessions.filter((s) => allowedCourseIds.has(s.batch.courseId));
    const rows: AttendanceTodayRow[] = [];
    for (const s of visible) {
      const [attendanceCounts, activeTotal] = await Promise.all([
        this.prisma.attendanceRecord.groupBy({ by: ['status'], where: { sessionId: s.id }, _count: true }),
        this.prisma.batchMembership.count({ where: { batchId: s.batchId, status: 'ACTIVE' } }),
      ]);
      const summary = { present: 0, absent: 0, late: 0, leave: 0, total: activeTotal };
      for (const c of attendanceCounts) {
        if (c.status === 'PRESENT') summary.present = c._count;
        else if (c.status === 'ABSENT') summary.absent = c._count;
        else if (c.status === 'LATE') summary.late = c._count;
        else if (c.status === 'LEAVE') summary.leave = c._count;
      }
      rows.push({
        sessionId: s.id,
        batchId: s.batchId,
        batchNameHi: s.batch.nameHi,
        batchNameEn: s.batch.nameEn,
        subjectNameHi: s.subject?.nameHi ?? null,
        subjectNameEn: s.subject?.nameEn ?? null,
        teacherName: s.teacher ? (s.teacher.staffProfile?.fullName ?? s.teacher.displayName ?? null) : null,
        startsAt: s.startsAt.toISOString(),
        endsAt: s.endsAt.toISOString(),
        derivedStatus: sessionDerivedStatus(s.cancelled, s.endsAt),
        attendanceSummary: summary,
        ...liveClassFields(s.liveClass),
      });
    }
    return rows;
  }

  /** This teacher's own sessions today — no scope check needed, it's always
   *  their own data (TeacherHome / Teacher.dc.html "Today" screen). */
  async myToday(principal: Principal): Promise<AttendanceTodayRow[]> {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const sessions = await this.prisma.batchSession.findMany({
      where: { teacherId: principal.userId, startsAt: { gte: start, lt: end } },
      orderBy: { startsAt: 'asc' },
      include: {
        batch: { select: { nameHi: true, nameEn: true, orgId: true, course: { select: { orgId: true } } } },
        subject: { select: { nameHi: true, nameEn: true } },
        teacher: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
        liveClass: { select: { id: true, startsAt: true, durationMinutes: true, status: true } },
      },
    });
    const rows: AttendanceTodayRow[] = [];
    for (const s of sessions) {
      const [attendanceCounts, activeTotal] = await Promise.all([
        this.prisma.attendanceRecord.groupBy({ by: ['status'], where: { sessionId: s.id }, _count: true }),
        this.prisma.batchMembership.count({ where: { batchId: s.batchId, status: 'ACTIVE' } }),
      ]);
      const summary = { present: 0, absent: 0, late: 0, leave: 0, total: activeTotal };
      for (const c of attendanceCounts) {
        if (c.status === 'PRESENT') summary.present = c._count;
        else if (c.status === 'ABSENT') summary.absent = c._count;
        else if (c.status === 'LATE') summary.late = c._count;
        else if (c.status === 'LEAVE') summary.leave = c._count;
      }
      rows.push({
        sessionId: s.id,
        batchId: s.batchId,
        batchNameHi: s.batch.nameHi,
        batchNameEn: s.batch.nameEn,
        subjectNameHi: s.subject?.nameHi ?? null,
        subjectNameEn: s.subject?.nameEn ?? null,
        teacherName: s.teacher ? (s.teacher.staffProfile?.fullName ?? s.teacher.displayName ?? null) : null,
        startsAt: s.startsAt.toISOString(),
        endsAt: s.endsAt.toISOString(),
        derivedStatus: sessionDerivedStatus(s.cancelled, s.endsAt),
        attendanceSummary: summary,
        ...liveClassFields(s.liveClass),
        goLiveAudience: (s.batch.orgId ?? principal.orgId) ? defaultLiveClassAudience(!s.batch.course.orgId) : null,
      });
    }
    return rows;
  }

  /** This teacher's own upcoming sessions over the next 14 days — the pick
   *  list for "request leave" (teacher/leave-requests). Same row shape/
   *  mapping as myToday() above (deliberately duplicated, not refactored —
   *  matches that pre-existing duplication rather than touching working
   *  code for an unrelated reason). Excludes sessions already cancelled and
   *  sessions that already have a PENDING/APPROVED leave request, so a
   *  teacher can't pick the same session twice. */
  async myUpcoming(principal: Principal): Promise<AttendanceTodayRow[]> {
    const start = new Date();
    const end = new Date(start);
    end.setDate(end.getDate() + 14);
    const requested = await this.prisma.teacherLeaveRequest.findMany({
      where: { teacherId: principal.userId, status: { in: ['PENDING', 'APPROVED'] } },
      select: { sessionId: true },
    });
    const excludeSessionIds = requested.map((r) => r.sessionId);
    const sessions = await this.prisma.batchSession.findMany({
      where: {
        teacherId: principal.userId,
        startsAt: { gte: start, lt: end },
        cancelled: false,
        id: excludeSessionIds.length ? { notIn: excludeSessionIds } : undefined,
      },
      orderBy: { startsAt: 'asc' },
      include: {
        batch: { select: { nameHi: true, nameEn: true } },
        subject: { select: { nameHi: true, nameEn: true } },
        teacher: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
        liveClass: { select: { id: true, startsAt: true, durationMinutes: true, status: true } },
      },
    });
    const rows: AttendanceTodayRow[] = [];
    for (const s of sessions) {
      const [attendanceCounts, activeTotal] = await Promise.all([
        this.prisma.attendanceRecord.groupBy({ by: ['status'], where: { sessionId: s.id }, _count: true }),
        this.prisma.batchMembership.count({ where: { batchId: s.batchId, status: 'ACTIVE' } }),
      ]);
      const summary = { present: 0, absent: 0, late: 0, leave: 0, total: activeTotal };
      for (const c of attendanceCounts) {
        if (c.status === 'PRESENT') summary.present = c._count;
        else if (c.status === 'ABSENT') summary.absent = c._count;
        else if (c.status === 'LATE') summary.late = c._count;
        else if (c.status === 'LEAVE') summary.leave = c._count;
      }
      rows.push({
        sessionId: s.id,
        batchId: s.batchId,
        batchNameHi: s.batch.nameHi,
        batchNameEn: s.batch.nameEn,
        subjectNameHi: s.subject?.nameHi ?? null,
        subjectNameEn: s.subject?.nameEn ?? null,
        teacherName: s.teacher ? (s.teacher.staffProfile?.fullName ?? s.teacher.displayName ?? null) : null,
        startsAt: s.startsAt.toISOString(),
        endsAt: s.endsAt.toISOString(),
        derivedStatus: sessionDerivedStatus(s.cancelled, s.endsAt),
        attendanceSummary: summary,
        ...liveClassFields(s.liveClass),
      });
    }
    return rows;
  }

  /** Teacher's own weekly timetable (fix-note item 7a) — recurring
   *  BatchSchedule slots, not session instances. Always the caller's own
   *  data, same "no scope check beyond the permission" reasoning as
   *  myToday/myUpcoming above. */
  async myTimetable(principal: Principal): Promise<TeacherTimetableRow[]> {
    const schedules = await this.prisma.batchSchedule.findMany({
      where: { teacherId: principal.userId, deletedAt: null, batch: { deletedAt: null, status: { not: 'ARCHIVED' } } },
      orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
      include: { batch: { select: { nameHi: true, nameEn: true } }, subject: { select: { nameHi: true, nameEn: true } } },
    });
    return schedules.map((s) => ({
      scheduleId: s.id,
      batchId: s.batchId,
      batchNameHi: s.batch.nameHi,
      batchNameEn: s.batch.nameEn,
      dayOfWeek: s.dayOfWeek,
      startMinute: s.startMinute,
      endMinute: s.endMinute,
      subjectNameHi: s.subject?.nameHi ?? null,
      subjectNameEn: s.subject?.nameEn ?? null,
      room: s.room,
    }));
  }

  /** Teacher's own "My batches" list (fix-note item 7b) — every batch this
   *  teacher has a session or schedule slot in, with that batch's overall
   *  attendance % (same LATE-counts-as-present/LEAVE-excluded math as
   *  report() above, just aggregated across the whole batch instead of per
   *  student). Sorted so batches under the 75% threshold surface first —
   *  there's no `latestTestAveragePercent` sort key yet since tests aren't
   *  batch-scoped (see TeacherBatchSummaryRow's own comment). */
  async myBatches(principal: Principal): Promise<TeacherBatchSummaryRow[]> {
    const [sessionBatches, scheduleBatches] = await Promise.all([
      this.prisma.batchSession.findMany({ where: { teacherId: principal.userId }, distinct: ['batchId'], select: { batchId: true } }),
      this.prisma.batchSchedule.findMany({ where: { teacherId: principal.userId, deletedAt: null }, distinct: ['batchId'], select: { batchId: true } }),
    ]);
    const batchIds = [...new Set([...sessionBatches.map((s) => s.batchId), ...scheduleBatches.map((s) => s.batchId)])];
    if (!batchIds.length) return [];

    const [batchRows, membershipCounts, pastSessions] = await Promise.all([
      this.prisma.batch.findMany({ where: { id: { in: batchIds }, deletedAt: null }, select: { id: true, nameHi: true, nameEn: true } }),
      this.prisma.batchMembership.groupBy({ by: ['batchId'], where: { batchId: { in: batchIds }, status: 'ACTIVE' }, _count: true }),
      this.prisma.batchSession.findMany({ where: { batchId: { in: batchIds }, cancelled: false, endsAt: { lt: new Date() } }, select: { id: true, batchId: true } }),
    ]);

    const studentCountByBatch = new Map(membershipCounts.map((c) => [c.batchId, c._count]));
    const sessionIdsByBatch = new Map<string, string[]>();
    for (const s of pastSessions) sessionIdsByBatch.set(s.batchId, [...(sessionIdsByBatch.get(s.batchId) ?? []), s.id]);

    const allSessionIds = pastSessions.map((s) => s.id);
    const records = allSessionIds.length
      ? await this.prisma.attendanceRecord.findMany({ where: { sessionId: { in: allSessionIds } }, select: { sessionId: true, status: true } })
      : [];
    const bySession = new Map<string, { presentOrLate: number; leave: number; total: number }>();
    for (const r of records) {
      const entry = bySession.get(r.sessionId) ?? { presentOrLate: 0, leave: 0, total: 0 };
      entry.total += 1;
      if (r.status === 'PRESENT' || r.status === 'LATE') entry.presentOrLate += 1;
      else if (r.status === 'LEAVE') entry.leave += 1;
      bySession.set(r.sessionId, entry);
    }

    const rows: TeacherBatchSummaryRow[] = batchRows.map((b) => {
      let presentOrLateSum = 0;
      let totalSum = 0;
      for (const sessionId of sessionIdsByBatch.get(b.id) ?? []) {
        const entry = bySession.get(sessionId);
        if (!entry) continue;
        presentOrLateSum += entry.presentOrLate;
        totalSum += entry.total - entry.leave;
      }
      const attendancePercent = totalSum > 0 ? Math.round((presentOrLateSum / totalSum) * 100) : null;
      return {
        batchId: b.id,
        batchNameHi: b.nameHi,
        batchNameEn: b.nameEn,
        studentCount: studentCountByBatch.get(b.id) ?? 0,
        attendancePercent,
        lowAttendance: attendancePercent !== null && attendancePercent < 75,
      };
    });

    return rows.sort((a, b) => {
      if (a.lowAttendance !== b.lowAttendance) return a.lowAttendance ? -1 : 1;
      if (a.attendancePercent === b.attendancePercent) return a.batchNameEn.localeCompare(b.batchNameEn);
      if (a.attendancePercent === null) return 1;
      if (b.attendancePercent === null) return -1;
      return a.attendancePercent - b.attendancePercent;
    });
  }

  /** Head-facing per-teacher activity summary (fix-note item 7c) — trailing
   *  30 days, org-scoped like AnalyticsService#institutionOverview. Only
   *  counts sessions that have actually ended, so "classes held" never
   *  includes a class still scheduled later today. */
  async teacherActivitySummary(principal: Principal): Promise<TeacherActivitySummaryRow[]> {
    const orgId = principal.orgId;
    if (!orgId) throw AppError.permissionDenied('This view is only available to institution staff.');

    const windowStart = new Date();
    windowStart.setDate(windowStart.getDate() - 30);

    const sessions = await this.prisma.batchSession.findMany({
      where: { teacherId: { not: null }, cancelled: false, startsAt: { gte: windowStart }, endsAt: { lt: new Date() }, batch: { orgId } },
      select: { id: true, teacherId: true },
    });
    if (!sessions.length) return [];

    const teacherIds = [...new Set(sessions.map((s) => s.teacherId!))];
    const sessionIdsByTeacher = new Map<string, string[]>();
    for (const s of sessions) sessionIdsByTeacher.set(s.teacherId!, [...(sessionIdsByTeacher.get(s.teacherId!) ?? []), s.id]);

    const [teachers, attendanceCounts] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: teacherIds } }, select: { id: true, displayName: true, staffProfile: { select: { fullName: true } } } }),
      this.prisma.attendanceRecord.groupBy({ by: ['sessionId', 'status'], where: { sessionId: { in: sessions.map((s) => s.id) } }, _count: true }),
    ]);
    const nameById = new Map(teachers.map((t) => [t.id, t.staffProfile?.fullName ?? t.displayName ?? '—']));

    const bySession = new Map<string, { presentOrLate: number; leave: number; total: number }>();
    for (const c of attendanceCounts) {
      const entry = bySession.get(c.sessionId) ?? { presentOrLate: 0, leave: 0, total: 0 };
      entry.total += c._count;
      if (c.status === 'PRESENT' || c.status === 'LATE') entry.presentOrLate += c._count;
      else if (c.status === 'LEAVE') entry.leave += c._count;
      bySession.set(c.sessionId, entry);
    }

    const rows: TeacherActivitySummaryRow[] = teacherIds.map((teacherId) => {
      const sessionIds = sessionIdsByTeacher.get(teacherId)!;
      let markedSessions = 0;
      let presentOrLateSum = 0;
      let totalSum = 0;
      for (const sessionId of sessionIds) {
        const entry = bySession.get(sessionId);
        if (!entry || entry.total === 0) continue;
        markedSessions++;
        presentOrLateSum += entry.presentOrLate;
        totalSum += entry.total - entry.leave;
      }
      return {
        teacherId,
        teacherName: nameById.get(teacherId) ?? '—',
        classesHeld: sessionIds.length,
        classesNotMarked: sessionIds.length - markedSessions,
        avgAttendancePercent: totalSum > 0 ? Math.round((presentOrLateSum / totalSum) * 100) : null,
      };
    });

    return rows.sort((a, b) => b.classesNotMarked - a.classesNotMarked || a.teacherName.localeCompare(b.teacherName));
  }

  async sessionDetail(principal: Principal, sessionId: string): Promise<{ session: BatchSessionView; roster: AttendanceRecordRow[] }> {
    const session = await this.loadSessionForStaff(sessionId);
    await this.batches.assertBatch(principal, session.batch, 'attendance.view', session.teacherId);
    const full = await this.prisma.batchSession.findUniqueOrThrow({ where: { id: sessionId }, include: BatchesService.SESSION_INCLUDE });
    const sessionView = await this.batches.toSessionView(full);

    const members = await this.prisma.batchMembership.findMany({
      where: { batchId: session.batchId, status: 'ACTIVE' },
      include: { student: { select: { displayName: true, studentProfile: { select: { fullName: true } } } } },
    });
    const records = await this.prisma.attendanceRecord.findMany({ where: { sessionId } });
    // AttendanceRecord.markedBy is a plain id column, not a Prisma relation
    // (see schema) — resolve the marker's display name with a separate lookup.
    const markerIds = [...new Set(records.map((r) => r.markedBy).filter((id): id is string => !!id))];
    const markers = markerIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: markerIds } }, select: { id: true, displayName: true, staffProfile: { select: { fullName: true } } } })
      : [];
    const markerNameById = new Map(markers.map((u) => [u.id, u.staffProfile?.fullName ?? u.displayName ?? null]));

    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    const roster: AttendanceRecordRow[] = members.map((m) => {
      const record = byStudent.get(m.studentId);
      return {
        studentId: m.studentId,
        studentName: m.student.studentProfile?.fullName ?? m.student.displayName ?? '—',
        status: (record?.status as AttendanceRecordRow['status']) ?? null,
        source: (record?.source as AttendanceRecordRow['source']) ?? null,
        note: record?.note ?? null,
        markedBy: record?.markedBy ? (markerNameById.get(record.markedBy) ?? null) : null,
        markedAt: record?.markedAt.toISOString() ?? null,
      };
    });
    return { session: sessionView, roster };
  }

  /** Thin pass-throughs (fix-note item 10) — the real logic lives on
   *  BatchesService, which this module already injects; these just give the
   *  controller a single AttendanceService dependency to match every other
   *  session route here. */
  cancelSession(principal: Principal, sessionId: string, dto: CancelSessionInput): Promise<BatchSessionView> {
    return this.batches.cancelSession(principal, sessionId, dto);
  }

  rescheduleSession(principal: Principal, sessionId: string, dto: RescheduleSessionInput): Promise<BatchSessionView> {
    return this.batches.rescheduleSession(principal, sessionId, dto);
  }

  async mark(principal: Principal, sessionId: string, dto: MarkAttendanceInput): Promise<{ session: BatchSessionView }> {
    const session = await this.loadSessionForStaff(sessionId);
    await this.batches.assertBatch(principal, session.batch, 'attendance.mark', session.teacherId);

    const locked = !session.cancelled && Date.now() > session.endsAt.getTime() + 24 * 3600_000;
    if (locked) {
      const decision = this.authz.check(principal, 'attendance.override', { type: 'batch', scope: await this.batches.courseScope(session.batch.courseId) });
      if (!decision.allow) throw AppError.permissionDenied('This session is locked (more than 24h past its end) — you need the attendance override permission to edit it.');
      if (!dto.overrideReason?.trim()) throw AppError.permissionDenied('A reason is required to override a locked attendance session.');
    }

    const existing = await this.prisma.attendanceRecord.findMany({ where: { sessionId, studentId: { in: dto.records.map((r) => r.studentId) } } });
    const before = Object.fromEntries(existing.map((e) => [e.studentId, e.status]));
    // Only this batch's students, including one who has since left it.
    const members = await this.prisma.batchMembership.findMany({ where: { batchId: session.batchId, studentId: { in: dto.records.map((r) => r.studentId) } }, select: { studentId: true } });
    const known = new Set([...members, ...existing].map((r) => r.studentId));
    if (dto.records.some((r) => !known.has(r.studentId))) throw AppError.notFound('Student not found in this batch.');

    for (const r of dto.records) {
      await this.prisma.attendanceRecord.upsert({
        where: { sessionId_studentId: { sessionId, studentId: r.studentId } },
        update: { status: r.status, note: r.note, markedBy: principal.userId, markedAt: new Date(), source: 'MANUAL' },
        create: { sessionId, studentId: r.studentId, status: r.status, note: r.note, markedBy: principal.userId, source: 'MANUAL' },
      });
    }
    const after = Object.fromEntries(dto.records.map((r) => [r.studentId, r.status]));

    // Only notify on a transition into ABSENT — re-saving an unchanged roster
    // (or correcting an already-absent student to a different status) must
    // not re-fire the alert.
    const newlyAbsentStudentIds = dto.records.filter((r) => r.status === 'ABSENT' && before[r.studentId] !== 'ABSENT').map((r) => r.studentId);
    if (newlyAbsentStudentIds.length) {
      const dateLabel = session.startsAt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
      const titleHi = 'उपस्थिति: आप अनुपस्थित दर्ज किए गए';
      const titleEn = 'Attendance: you were marked absent';
      const bodyHi = `${session.batch.nameHi} की ${dateLabel} की कक्षा में आपको अनुपस्थित दर्ज किया गया है।`;
      const bodyEn = `You were marked absent for your ${session.batch.nameEn} class on ${dateLabel}.`;
      await Promise.all(
        newlyAbsentStudentIds.map((studentId) =>
          this.notifications.emit({
            userId: studentId,
            category: 'ATTENDANCE_ABSENT',
            titleHi,
            titleEn,
            bodyHi,
            bodyEn,
            email: (locale) => announcementEmail(locale, titleHi, titleEn, bodyHi, bodyEn),
          }),
        ),
      );
    }

    await this.audit.record({
      actorUserId: principal.userId,
      action: locked ? 'attendance.mark_override' : 'attendance.mark',
      targetType: 'BatchSession',
      targetId: sessionId,
      result: 'SUCCESS',
      before,
      after: { ...after, overridden: locked, overrideReason: locked ? dto.overrideReason : undefined },
    });

    const full = await this.prisma.batchSession.findUniqueOrThrow({ where: { id: sessionId }, include: BatchesService.SESSION_INCLUDE });
    return { session: await this.batches.toSessionView(full) };
  }

  /** Teacher's "Add class note" action — same scope/permission as mark()
   *  since it's the same session, gated by attendance.mark rather than a
   *  separate permission. Submitting the whole form each time (not a
   *  per-field patch) mirrors mark()'s own roster-replace semantics; an
   *  omitted noteFileId leaves whatever file is already attached untouched
   *  (there's no "remove file" affordance yet). */
  async addNote(principal: Principal, sessionId: string, dto: AddClassNoteInput): Promise<{ session: BatchSessionView }> {
    const session = await this.loadSessionForStaff(sessionId);
    await this.batches.assertBatch(principal, session.batch, 'attendance.mark', session.teacherId);

    if (dto.noteFileId) {
      const asset = await this.prisma.mediaAsset.findUnique({ where: { id: dto.noteFileId } });
      if (!asset || asset.status !== 'READY') throw AppError.conflict('Attached file not found or not ready.');
      const owner = await this.prisma.user.findUnique({ where: { id: asset.ownerUserId }, select: { orgId: true } });
      notOtherInstitutes(principal, owner?.orgId, 'File');
    }

    const before = {
      topicCoveredHi: session.topicCoveredHi,
      topicCoveredEn: session.topicCoveredEn,
      homeworkHi: session.homeworkHi,
      homeworkEn: session.homeworkEn,
      noteFileId: session.noteFileId,
    };
    const updated = await this.prisma.batchSession.update({
      where: { id: sessionId },
      data: {
        topicCoveredHi: dto.topicCoveredHi || null,
        topicCoveredEn: dto.topicCoveredEn || null,
        homeworkHi: dto.homeworkHi || null,
        homeworkEn: dto.homeworkEn || null,
        ...(dto.noteFileId ? { noteFileId: dto.noteFileId } : {}),
      },
      include: BatchesService.SESSION_INCLUDE,
    });

    await this.audit.record({
      actorUserId: principal.userId,
      action: 'batch_session.note_saved',
      targetType: 'BatchSession',
      targetId: sessionId,
      result: 'SUCCESS',
      before,
      after: {
        topicCoveredHi: updated.topicCoveredHi,
        topicCoveredEn: updated.topicCoveredEn,
        homeworkHi: updated.homeworkHi,
        homeworkEn: updated.homeworkEn,
        noteFileId: updated.noteFileId,
      },
    });

    return { session: await this.batches.toSessionView(updated) };
  }

  async register(principal: Principal, batchId: string, weekStart: string): Promise<BatchSessionView[]> {
    const batch = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw AppError.notFound('Batch not found.');
    await this.batches.assertBatch(principal, batch, 'attendance.view');

    const start = new Date(weekStart);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    const sessions = await this.prisma.batchSession.findMany({
      where: { batchId, startsAt: { gte: start, lt: end } },
      orderBy: { startsAt: 'asc' },
      include: BatchesService.SESSION_INCLUDE,
    });
    return Promise.all(sessions.map((s) => this.batches.toSessionView(s)));
  }

  /** Basic report only — percentPresent per student across all non-cancelled
   *  past sessions for this batch. LATE counts as present; a session the
   *  student was on approved LEAVE for is dropped from that student's own
   *  denominator entirely (it was never a chance to be absent), so the
   *  denominator is per-student, not a single batch-wide total. Deliberately
   *  NOT linked to the Intervention Radar (that extension is explicitly
   *  Phase 2 per the plan). */
  async report(principal: Principal, batchId: string): Promise<AttendanceReportRow[]> {
    const batch = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw AppError.notFound('Batch not found.');
    await this.batches.assertBatch(principal, batch, 'attendance.view');

    const pastSessions = await this.prisma.batchSession.findMany({ where: { batchId, cancelled: false, endsAt: { lt: new Date() } }, select: { id: true } });
    const sessionCount = pastSessions.length;
    const sessionIds = pastSessions.map((s) => s.id);

    const members = await this.prisma.batchMembership.findMany({
      where: { batchId, status: 'ACTIVE' },
      include: { student: { select: { displayName: true, studentProfile: { select: { fullName: true } } } } },
    });
    if (!sessionCount) {
      return members.map((m) => ({ studentId: m.studentId, studentName: m.student.studentProfile?.fullName ?? m.student.displayName ?? '—', presentCount: 0, totalSessions: 0, percentPresent: 0 }));
    }
    const records = await this.prisma.attendanceRecord.findMany({
      where: { sessionId: { in: sessionIds } },
      select: { studentId: true, status: true },
    });
    const byStudent = new Map<string, { presentOrLate: number; leave: number }>();
    for (const r of records) {
      const entry = byStudent.get(r.studentId) ?? { presentOrLate: 0, leave: 0 };
      if (r.status === 'PRESENT' || r.status === 'LATE') entry.presentOrLate += 1;
      else if (r.status === 'LEAVE') entry.leave += 1;
      byStudent.set(r.studentId, entry);
    }
    return members.map((m) => {
      const entry = byStudent.get(m.studentId) ?? { presentOrLate: 0, leave: 0 };
      const totalSessions = sessionCount - entry.leave;
      return {
        studentId: m.studentId,
        studentName: m.student.studentProfile?.fullName ?? m.student.displayName ?? '—',
        presentCount: entry.presentOrLate,
        totalSessions,
        percentPresent: totalSessions > 0 ? Math.round((entry.presentOrLate / totalSessions) * 100) : 0,
      };
    });
  }

  /** CSV export of the Attendance Register for one week (fix-note item 8).
   *  The register page itself is session-level (one row per session), but an
   *  institute's actual paper register is per-student-per-day — so this
   *  export builds that grid instead of just re-serializing the page's own
   *  rows. Cancelled sessions are dropped as columns, same exclusion
   *  report() uses for its denominator. */
  async registerCsv(principal: Principal, batchId: string, weekStart: string): Promise<string> {
    const batch = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw AppError.notFound('Batch not found.');
    await this.batches.assertBatch(principal, batch, 'attendance.view');

    const start = new Date(weekStart);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    const sessions = await this.prisma.batchSession.findMany({
      where: { batchId, startsAt: { gte: start, lt: end }, cancelled: false },
      orderBy: { startsAt: 'asc' },
      select: { id: true, startsAt: true, subject: { select: { nameEn: true } } },
    });
    const members = await this.prisma.batchMembership.findMany({
      where: { batchId, status: 'ACTIVE' },
      include: { student: { select: { displayName: true, studentProfile: { select: { fullName: true } } } } },
    });
    const records = await this.prisma.attendanceRecord.findMany({
      where: { sessionId: { in: sessions.map((s) => s.id) } },
      select: { sessionId: true, studentId: true, status: true },
    });
    const byKey = new Map<string, AttendanceStatusValue>();
    for (const r of records) byKey.set(`${r.sessionId}:${r.studentId}`, r.status as AttendanceStatusValue);
    const statusCode: Record<AttendanceStatusValue, string> = { PRESENT: 'P', ABSENT: 'A', LATE: 'L', LEAVE: 'Lv' };

    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = [
      'Student',
      ...sessions.map((s) => `${s.startsAt.toISOString().slice(0, 10)}${s.subject?.nameEn ? ` (${s.subject.nameEn})` : ''}`),
    ];
    const lines = members.map((m) => {
      const name = m.student.studentProfile?.fullName ?? m.student.displayName ?? '—';
      const cells = sessions.map((s) => {
        const status = byKey.get(`${s.id}:${m.studentId}`);
        return status ? statusCode[status] : '—';
      });
      return [escape(name), ...cells].join(',');
    });
    return [header.map(escape).join(','), ...lines].join('\n');
  }

  /** CSV export of the attendance Report (fix-note item 8). Note: the
   *  fix-note calls this a "monthly report," but report() has always been
   *  all-time, not month-scoped — this export mirrors report()'s actual
   *  (all-time) data rather than introducing month-filtering, which would be
   *  a separate, unrequested scope change. */
  async reportCsv(principal: Principal, batchId: string): Promise<string> {
    const rows = await this.report(principal, batchId);
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = ['Student', 'Present', 'Total Sessions', 'Percent Present'];
    const lines = rows.map((r) => [escape(r.studentName), r.presentCount, r.totalSessions, r.percentPresent].join(','));
    return [header.join(','), ...lines].join('\n');
  }

  /** AT-06 — the teacher's batch screen's weekly "what did the tutor see"
   *  summary. Deliberately built only from structured, already-logged data
   *  (AgentToolCall.outputJson's lesson titles, StudentConceptMastery's own
   *  counters) — never AgentChatMessage.bodyText — so a teacher never reads
   *  a student's actual tutor conversation, matching the backlog's own
   *  "not the chat text" default for this summary. */
  async batchTutorInsights(principal: Principal, batchId: string): Promise<BatchTutorInsightsView> {
    const batch = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null } });
    if (!batch) throw AppError.notFound('Batch not found.');
    await this.batches.assertBatch(principal, batch, 'attendance.view');

    const members = await this.prisma.batchMembership.findMany({
      where: { batchId, status: 'ACTIVE' },
      include: { student: { select: { displayName: true, studentProfile: { select: { fullName: true } } } } },
    });
    const studentIds = members.map((m) => m.studentId);
    if (!studentIds.length) return { batchId, windowDays: TUTOR_INSIGHTS_WINDOW_DAYS, topicsAskedMost: [], weakConceptsByStudent: [] };

    const windowStart = new Date();
    windowStart.setDate(windowStart.getDate() - TUTOR_INSIGHTS_WINDOW_DAYS);

    // "Topics asked about most" — the lesson titles search_content matched
    // for these students' own tutor chats this week. Reads only the tool
    // call's structured outputJson (title/summary/lessonId), never the
    // student's own message that triggered it.
    const chats = await this.prisma.agentChat.findMany({ where: { userId: { in: studentIds }, kind: 'STUDENT_TUTOR' }, select: { id: true } });
    const chatIds = chats.map((c) => c.id);
    const calls = chatIds.length
      ? await this.prisma.agentToolCall.findMany({
          where: { chatId: { in: chatIds }, toolName: 'search_content', allowed: true, createdAt: { gte: windowStart } },
          select: { outputJson: true },
        })
      : [];
    const titleCounts = new Map<string, number>();
    for (const call of calls) {
      const rows = Array.isArray(call.outputJson) ? (call.outputJson as { title?: unknown }[]) : [];
      for (const r of rows) {
        if (typeof r.title !== 'string' || !r.title) continue;
        titleCounts.set(r.title, (titleCounts.get(r.title) ?? 0) + 1);
      }
    }
    const topicsAskedMost = [...titleCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([title, count]) => ({ title, count }));

    // "Concepts below 70% mastery, by student" — same correctCount/
    // attemptsCount math get_exam_syllabus's masteryByConcept already uses.
    const masteries = await this.prisma.studentConceptMastery.findMany({
      where: { studentId: { in: studentIds }, attemptsCount: { gt: 0 } },
      include: { concept: { select: { nameHi: true, nameEn: true } } },
    });
    const weakByStudent = new Map<string, { conceptId: string; nameHi: string; nameEn: string; masteryPercent: number }[]>();
    for (const m of masteries) {
      const masteryPercent = Math.round((m.correctCount / m.attemptsCount) * 100);
      if (masteryPercent >= WEAK_CONCEPT_THRESHOLD_PERCENT) continue;
      const list = weakByStudent.get(m.studentId) ?? [];
      list.push({ conceptId: m.conceptId, nameHi: m.concept.nameHi, nameEn: m.concept.nameEn, masteryPercent });
      weakByStudent.set(m.studentId, list);
    }

    const weakConceptsByStudent = members
      .map((m) => ({
        studentId: m.studentId,
        studentName: m.student.studentProfile?.fullName ?? m.student.displayName ?? '—',
        concepts: (weakByStudent.get(m.studentId) ?? []).sort((a, b) => a.masteryPercent - b.masteryPercent),
      }))
      .filter((s) => s.concepts.length > 0);

    return { batchId, windowDays: TUTOR_INSIGHTS_WINDOW_DAYS, topicsAskedMost, weakConceptsByStudent };
  }

  // ── Student-facing ───────────────────────────────────────────────────

  /** "My batch" screen's heatmap — this student's own status per session
   *  over a trailing window, plus their overall percentPresent. Gated by
   *  real membership (not just "is a student") so one student can't read
   *  another's batch by guessing a batchId. */
  async myAttendance(principal: Principal, batchId: string): Promise<StudentBatchAttendanceView> {
    const studentId = await this.batches.assertMyBatch(principal, batchId);

    const windowStart = new Date();
    windowStart.setDate(windowStart.getDate() - STUDENT_ATTENDANCE_WINDOW_DAYS);
    windowStart.setHours(0, 0, 0, 0);

    const sessions = await this.prisma.batchSession.findMany({
      where: { batchId, startsAt: { gte: windowStart } },
      orderBy: { startsAt: 'asc' },
      select: { id: true, startsAt: true, endsAt: true, cancelled: true },
    });

    const records = await this.prisma.attendanceRecord.findMany({
      where: { studentId, sessionId: { in: sessions.map((s) => s.id) } },
      select: { sessionId: true, status: true },
    });
    const statusBySession = new Map(records.map((r) => [r.sessionId, r.status as AttendanceStatusValue]));

    const days = sessions.map((s) => ({
      sessionId: s.id,
      startsAt: s.startsAt.toISOString(),
      status: statusBySession.get(s.id) ?? null,
      derivedStatus: sessionDerivedStatus(s.cancelled, s.endsAt),
    }));

    // LATE counts as present; a session this student was on approved LEAVE
    // for is dropped from the denominator entirely (see report() above).
    const past = sessions.filter((s) => !s.cancelled && s.endsAt.getTime() < Date.now());
    const leaveCount = past.filter((s) => statusBySession.get(s.id) === 'LEAVE').length;
    const totalSessions = past.length - leaveCount;
    const presentCount = past.filter((s) => {
      const status = statusBySession.get(s.id);
      return status === 'PRESENT' || status === 'LATE';
    }).length;

    return {
      batchId,
      presentCount,
      totalSessions,
      percentPresent: totalSessions > 0 ? Math.round((presentCount / totalSessions) * 100) : 0,
      days,
    };
  }

  /** "Class notes" list — past sessions for this batch that actually have a
   *  topic/homework/file note, most recent first. Same real-membership gate
   *  as myAttendance() so a student can't read another batch's notes by
   *  guessing a batchId. */
  async myClassNotes(principal: Principal, batchId: string): Promise<ClassNoteView[]> {
    await this.batches.assertMyBatch(principal, batchId);

    const sessions = await this.prisma.batchSession.findMany({
      where: {
        batchId,
        cancelled: false,
        endsAt: { lt: new Date() },
        OR: [{ topicCoveredHi: { not: null } }, { topicCoveredEn: { not: null } }, { homeworkHi: { not: null } }, { homeworkEn: { not: null } }, { noteFileId: { not: null } }],
      },
      orderBy: { startsAt: 'desc' },
      take: 30,
      include: { subject: { select: { nameHi: true, nameEn: true } } },
    });

    const assetIds = [...new Set(sessions.map((s) => s.noteFileId).filter((id): id is string => !!id))];
    const assets = assetIds.length ? await this.prisma.mediaAsset.findMany({ where: { id: { in: assetIds } }, select: { id: true, storageKey: true } }) : [];
    const fileNameById = new Map(assets.map((a) => [a.id, a.storageKey ? decodeURIComponent(a.storageKey.split('/').pop()!) : null]));

    return sessions.map((s) => ({
      sessionId: s.id,
      batchId: s.batchId,
      startsAt: s.startsAt.toISOString(),
      subjectNameHi: s.subject?.nameHi ?? null,
      subjectNameEn: s.subject?.nameEn ?? null,
      topicCoveredHi: s.topicCoveredHi,
      topicCoveredEn: s.topicCoveredEn,
      homeworkHi: s.homeworkHi,
      homeworkEn: s.homeworkEn,
      noteFileId: s.noteFileId,
      noteFileName: s.noteFileId ? (fileNameById.get(s.noteFileId) ?? null) : null,
    }));
  }

  /** Presigned download for a class note's attached file — gated by the same
   *  real-membership check as myClassNotes(), not just "is a student." */
  async downloadClassNoteFile(principal: Principal, batchId: string, sessionId: string): Promise<{ url: string; expiresInSeconds: number }> {
    await this.batches.assertMyBatch(principal, batchId);

    const session = await this.prisma.batchSession.findFirst({ where: { id: sessionId, batchId } });
    if (!session || !session.noteFileId) throw AppError.notFound('No file attached to this class.');
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: session.noteFileId } });
    if (!asset) throw AppError.notFound('File not found.');

    const expiresInSeconds = 300;
    const url = await this.s3.presignAsset(asset, expiresInSeconds);
    return { url, expiresInSeconds };
  }
}
