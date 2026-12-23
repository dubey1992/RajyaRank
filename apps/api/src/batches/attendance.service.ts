import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type {
  AddClassNoteInput,
  AttendanceRecordRow,
  AttendanceReportRow,
  AttendanceStatusValue,
  AttendanceTodayRow,
  BatchSessionView,
  ClassNoteView,
  MarkAttendanceInput,
  StudentBatchAttendanceView,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizationService } from '../authz/authorization.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { NotificationService } from '../notifications/notification.service';
import { announcementEmail } from '../notifications/email-templates/engagement';
import { S3Service } from '../s3/s3.service';
import { BatchesService, sessionDerivedStatus } from './batches.service';

/** Trailing window for the student "My batch" heatmap — comfortably covers
 *  the worker's 14-day-ahead rolling session generation plus a full term's
 *  worth of history for the grid. */
const STUDENT_ATTENDANCE_WINDOW_DAYS = 98;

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
      where: { startsAt: { gte: start, lt: end } },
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

  async sessionDetail(principal: Principal, sessionId: string): Promise<{ session: BatchSessionView; roster: AttendanceRecordRow[] }> {
    const session = await this.loadSessionForStaff(sessionId);
    this.batches.assertScope(principal, await this.batches.courseScope(session.batch.courseId), 'attendance.view');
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

  async mark(principal: Principal, sessionId: string, dto: MarkAttendanceInput): Promise<{ session: BatchSessionView }> {
    const session = await this.loadSessionForStaff(sessionId);
    this.batches.assertScope(principal, await this.batches.courseScope(session.batch.courseId), 'attendance.mark');

    const locked = !session.cancelled && Date.now() > session.endsAt.getTime() + 24 * 3600_000;
    if (locked) {
      const decision = this.authz.check(principal, 'attendance.override', { type: 'batch', scope: await this.batches.courseScope(session.batch.courseId) });
      if (!decision.allow) throw AppError.permissionDenied('This session is locked (more than 24h past its end) — you need the attendance override permission to edit it.');
      if (!dto.overrideReason?.trim()) throw AppError.permissionDenied('A reason is required to override a locked attendance session.');
    }

    const existing = await this.prisma.attendanceRecord.findMany({ where: { sessionId, studentId: { in: dto.records.map((r) => r.studentId) } } });
    const before = Object.fromEntries(existing.map((e) => [e.studentId, e.status]));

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
    this.batches.assertScope(principal, await this.batches.courseScope(session.batch.courseId), 'attendance.mark');

    if (dto.noteFileId) {
      const asset = await this.prisma.mediaAsset.findUnique({ where: { id: dto.noteFileId } });
      if (!asset || asset.status !== 'READY') throw AppError.conflict('Attached file not found or not ready.');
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
    this.batches.assertScope(principal, await this.batches.courseScope(batch.courseId), 'attendance.view');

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
    this.batches.assertScope(principal, await this.batches.courseScope(batch.courseId), 'attendance.view');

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

  // ── Student-facing ───────────────────────────────────────────────────

  /** "My batch" screen's heatmap — this student's own status per session
   *  over a trailing window, plus their overall percentPresent. Gated by
   *  real membership (not just "is a student") so one student can't read
   *  another's batch by guessing a batchId. */
  async myAttendance(principal: Principal, batchId: string): Promise<StudentBatchAttendanceView> {
    const studentId = this.batches.studentId(principal);
    const membership = await this.prisma.batchMembership.findUnique({ where: { batchId_studentId: { batchId, studentId } } });
    if (!membership || membership.status === 'REMOVED') throw AppError.notFound('Batch not found.');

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
    const studentId = this.batches.studentId(principal);
    const membership = await this.prisma.batchMembership.findUnique({ where: { batchId_studentId: { batchId, studentId } } });
    if (!membership || membership.status === 'REMOVED') throw AppError.notFound('Batch not found.');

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
    const studentId = this.batches.studentId(principal);
    const membership = await this.prisma.batchMembership.findUnique({ where: { batchId_studentId: { batchId, studentId } } });
    if (!membership || membership.status === 'REMOVED') throw AppError.notFound('Batch not found.');

    const session = await this.prisma.batchSession.findFirst({ where: { id: sessionId, batchId } });
    if (!session || !session.noteFileId) throw AppError.notFound('No file attached to this class.');
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: session.noteFileId } });
    if (!asset || !asset.storageKey) throw AppError.notFound('File not found.');

    const expiresInSeconds = 300;
    const url = await this.s3.presignGet(asset.storageKey, expiresInSeconds);
    return { url, expiresInSeconds };
  }
}
