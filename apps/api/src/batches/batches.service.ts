import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type {
  AddMembersInput,
  AddMembersResponse,
  AddScheduleInput,
  ApplyMatchRuleInput,
  BatchMatchCondition,
  BatchMatchPreviewView,
  BatchMatchRuleInput,
  BatchMatchRuleTemplateView,
  BatchMembershipView,
  BatchScheduleView,
  BatchSessionDerivedStatus,
  BatchSessionView,
  BatchView,
  CancelSessionInput,
  ClashCheckInput,
  CreateBatchWizardInput,
  CreateLeaveRequestInput,
  CreateMatchRuleTemplateInput,
  MoveMemberInput,
  RescheduleSessionInput,
  ReviewLeaveRequestInput,
  TeacherLeaveRequestView,
  UpdateBatchInput,
  UpdateScheduleInput,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuthorizationService } from '../authz/authorization.service';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { announcementEmail } from '../notifications/email-templates/engagement';
import { AppError } from '../common/errors/app-error';
import { checkStaff, notOutsideInstitute, ownInstituteOnly, ownOrShared } from '../common/org-scope';
import { visibleCourse } from '../common/suspended-org.util';

interface Scope {
  orgId?: string;
  stateId?: string;
  examId?: string;
  courseId?: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOIN_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I — avoids transcription errors

/** Always derived at read time — see BatchSession's own schema doc comment.
 *  LOCKED = >24h past endsAt without the lock having been overridden yet. */
export function sessionDerivedStatus(cancelled: boolean, endsAt: Date): BatchSessionDerivedStatus {
  if (cancelled) return 'CANCELLED';
  const now = Date.now();
  if (now < endsAt.getTime()) return 'SCHEDULED';
  const lockedAt = endsAt.getTime() + 24 * 3600_000;
  return now > lockedAt ? 'LOCKED' : 'NOT_MARKED';
}

function atMinuteOfDay(base: Date, minute: number): Date {
  const d = new Date(base);
  d.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  return d;
}

/**
 * Batches, their weekly timetable, and roster — Phase 1 of the
 * Batch/Attendance/Teacher feature. Mirrors LiveClassesService/CoursesService:
 * `batch.manage` gates the controller, this service re-runs the policy engine
 * against the batch's real course scope so Content Admin/Academic Head can't
 * act outside their assigned scope.
 */
@Injectable()
export class BatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  assertScope(principal: Principal, scope: Scope, permission = 'batch.manage') {
    const decision = this.authz.check(principal, permission, { type: 'batch', scope });
    if (!decision.allow) throw AppError.permissionDenied('Resource is outside your assigned scope.');
  }

  async courseScope(courseId: string): Promise<Scope> {
    const course = await this.prisma.course.findFirst({ where: { id: courseId, deletedAt: null } });
    if (!course) throw AppError.notFound('Course not found.');
    return { orgId: course.orgId ?? undefined, stateId: course.stateId, examId: course.examId, courseId: course.id };
  }

  /** Asks whose batch it is as well as whether the course is in scope: many
   *  institutes run batches on the same RajyaRank course. A teacher may always
   *  reach a session they teach. */
  async assertBatch(principal: Principal, batch: { courseId: string; orgId: string | null }, permission = 'batch.manage', teacherId?: string | null): Promise<Scope> {
    if (!teacherId || teacherId !== principal.userId) notOutsideInstitute(principal, batch.orgId, 'Batch');
    const scope = await this.courseScope(batch.courseId);
    this.assertScope(principal, scope, permission);
    return scope;
  }

  /** True when the actor is bound to a single institution (not a platform admin) — same convention as CoursesService#orgScoped. */
  private orgScoped(actor: Principal): boolean {
    return !actor.isSuperAdmin && !!actor.orgId;
  }
  private orgVisibility(actor: Principal): { OR?: [{ orgId: string }, { orgId: null }] } {
    return this.orgScoped(actor) ? { OR: [{ orgId: actor.orgId! }, { orgId: null }] } : {};
  }

  private async loadBatchForStaff(id: string) {
    const batch = await this.prisma.batch.findFirst({ where: { id, deletedAt: null } });
    if (!batch) throw AppError.notFound('Batch not found.');
    return batch;
  }

  private async generateJoinCode(): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) code += JOIN_CODE_CHARS[Math.floor(Math.random() * JOIN_CODE_CHARS.length)];
      const existing = await this.prisma.batch.findUnique({ where: { joinCode: code }, select: { id: true } });
      if (!existing) return code;
    }
    throw AppError.conflict('Could not generate a unique join code — try again.');
  }

  /** Resolves a Phase-1 manual-add identifier (id, phone, or email) to a
   *  STUDENT user id — returns null rather than throwing so callers can
   *  collect every unresolvable identifier instead of failing the whole
   *  batch-create/add-members call over one typo. Guards the id lookup
   *  behind a UUID-shape check: Postgres throws (not "no rows") when a
   *  non-UUID string is compared against a uuid column. */
  private async resolveStudentId(identifier: string): Promise<string | null> {
    const trimmed = identifier.trim();
    if (!trimmed) return null;
    if (UUID_RE.test(trimmed)) {
      const byId = await this.prisma.user.findFirst({ where: { id: trimmed, kind: 'STUDENT', deletedAt: null }, select: { id: true } });
      if (byId) return byId.id;
    }
    const byContact = await this.prisma.user.findFirst({
      where: { kind: 'STUDENT', deletedAt: null, OR: [{ phone: trimmed }, { email: { equals: trimmed, mode: 'insensitive' } }] },
      select: { id: true },
    });
    return byContact?.id ?? null;
  }

  // ── View mapping ─────────────────────────────────────────────────────

  private static readonly BATCH_INCLUDE = {
    course: { select: { titleHi: true, titleEn: true } },
    additionalCourses: { include: { course: { select: { titleHi: true, titleEn: true } } } },
  } as const;

  private toBatchView(
    row: {
      id: string;
      courseId: string;
      course: { titleHi: string; titleEn: string };
      additionalCourses: { courseId: string; course: { titleHi: string; titleEn: string } }[];
      code: string;
      nameHi: string;
      nameEn: string;
      mode: string;
      capacity: number | null;
      language: string | null;
      room: string | null;
      status: string;
      joinCode: string | null;
      startsAt: Date | null;
      endsAt: Date | null;
      isActive: boolean;
      createdAt: Date;
    },
    counts: { active: number; waitlisted: number },
  ): BatchView {
    return {
      id: row.id,
      courseId: row.courseId,
      courseTitleHi: row.course.titleHi,
      courseTitleEn: row.course.titleEn,
      code: row.code,
      nameHi: row.nameHi,
      nameEn: row.nameEn,
      mode: row.mode as BatchView['mode'],
      capacity: row.capacity,
      language: row.language as BatchView['language'],
      room: row.room,
      status: row.status as BatchView['status'],
      joinCode: row.joinCode,
      startsAt: row.startsAt?.toISOString() ?? null,
      endsAt: row.endsAt?.toISOString() ?? null,
      isActive: row.isActive,
      studentCount: counts.active,
      waitlistCount: counts.waitlisted,
      createdAt: row.createdAt.toISOString(),
      additionalCourses: row.additionalCourses.map((ac) => ({
        courseId: ac.courseId,
        courseTitleHi: ac.course.titleHi,
        courseTitleEn: ac.course.titleEn,
      })),
    };
  }

  /** [batchId]: { active, waitlisted } — one groupBy for N batches, avoiding
   *  Prisma's lack of filtered-relation `_count` across versions. */
  private async membershipCounts(batchIds: string[]): Promise<Map<string, { active: number; waitlisted: number }>> {
    const rows = await this.prisma.batchMembership.groupBy({
      by: ['batchId', 'status'],
      where: { batchId: { in: batchIds }, status: { in: ['ACTIVE', 'WAITLISTED'] } },
      _count: true,
    });
    const map = new Map<string, { active: number; waitlisted: number }>();
    for (const id of batchIds) map.set(id, { active: 0, waitlisted: 0 });
    for (const r of rows) {
      const entry = map.get(r.batchId)!;
      if (r.status === 'ACTIVE') entry.active = r._count;
      else entry.waitlisted = r._count;
    }
    return map;
  }

  private toScheduleView(row: {
    id: string;
    batchId: string;
    dayOfWeek: number;
    startMinute: number;
    endMinute: number;
    subjectId: string | null;
    subject: { nameHi: string; nameEn: string } | null;
    teacherId: string | null;
    teacher: { displayName: string | null; staffProfile: { fullName: string } | null } | null;
    room: string | null;
  }): BatchScheduleView {
    return {
      id: row.id,
      batchId: row.batchId,
      dayOfWeek: row.dayOfWeek,
      startMinute: row.startMinute,
      endMinute: row.endMinute,
      subjectId: row.subjectId,
      subjectNameHi: row.subject?.nameHi ?? null,
      subjectNameEn: row.subject?.nameEn ?? null,
      teacherId: row.teacherId,
      teacherName: row.teacher ? (row.teacher.staffProfile?.fullName ?? row.teacher.displayName ?? null) : null,
      room: row.room,
    };
  }

  private static readonly SCHEDULE_INCLUDE = {
    subject: { select: { nameHi: true, nameEn: true } },
    teacher: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
  } as const;

  private toMembershipView(row: {
    id: string;
    batchId: string;
    studentId: string;
    student: { displayName: string | null; phone: string | null; studentProfile: { fullName: string | null } | null };
    status: string;
    method: string;
    note: string | null;
    joinedAt: Date;
  }): BatchMembershipView {
    return {
      id: row.id,
      batchId: row.batchId,
      studentId: row.studentId,
      studentName: row.student.studentProfile?.fullName ?? row.student.displayName ?? '—',
      studentPhone: row.student.phone,
      status: row.status as BatchMembershipView['status'],
      method: row.method as BatchMembershipView['method'],
      note: row.note,
      joinedAt: row.joinedAt.toISOString(),
    };
  }

  private static readonly MEMBER_INCLUDE = {
    student: { select: { displayName: true, phone: true, studentProfile: { select: { fullName: true } } } },
  } as const;

  /** Shared by BatchesService (schedule management) and AttendanceService —
   *  injected there rather than duplicated, since both live in BatchesModule. */
  async toSessionView(row: {
    id: string;
    batchId: string;
    scheduleId: string | null;
    subjectId: string | null;
    subject: { nameHi: string; nameEn: string } | null;
    teacherId: string | null;
    teacher: { displayName: string | null; staffProfile: { fullName: string } | null } | null;
    startsAt: Date;
    endsAt: Date;
    cancelled: boolean;
    cancelReason: string | null;
    topicCoveredHi: string | null;
    topicCoveredEn: string | null;
    homeworkHi: string | null;
    homeworkEn: string | null;
    noteFileId: string | null;
  }): Promise<BatchSessionView> {
    const [attendanceCounts, activeTotal, noteFile] = await Promise.all([
      this.prisma.attendanceRecord.groupBy({ by: ['status'], where: { sessionId: row.id }, _count: true }),
      this.prisma.batchMembership.count({ where: { batchId: row.batchId, status: 'ACTIVE' } }),
      row.noteFileId ? this.prisma.mediaAsset.findUnique({ where: { id: row.noteFileId }, select: { storageKey: true } }) : null,
    ]);
    const summary = { present: 0, absent: 0, late: 0, leave: 0, total: activeTotal };
    for (const c of attendanceCounts) {
      if (c.status === 'PRESENT') summary.present = c._count;
      else if (c.status === 'ABSENT') summary.absent = c._count;
      else if (c.status === 'LATE') summary.late = c._count;
      else if (c.status === 'LEAVE') summary.leave = c._count;
    }
    return {
      id: row.id,
      batchId: row.batchId,
      scheduleId: row.scheduleId,
      subjectId: row.subjectId,
      subjectNameHi: row.subject?.nameHi ?? null,
      subjectNameEn: row.subject?.nameEn ?? null,
      teacherId: row.teacherId,
      teacherName: row.teacher ? (row.teacher.staffProfile?.fullName ?? row.teacher.displayName ?? null) : null,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      cancelled: row.cancelled,
      cancelReason: row.cancelReason,
      topicCoveredHi: row.topicCoveredHi,
      topicCoveredEn: row.topicCoveredEn,
      homeworkHi: row.homeworkHi,
      homeworkEn: row.homeworkEn,
      noteFileId: row.noteFileId,
      noteFileName: noteFile?.storageKey ? decodeURIComponent(noteFile.storageKey.split('/').pop()!) : null,
      derivedStatus: sessionDerivedStatus(row.cancelled, row.endsAt),
      attendanceSummary: summary,
    };
  }

  static readonly SESSION_INCLUDE = {
    subject: { select: { nameHi: true, nameEn: true } },
    teacher: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
  } as const;

  // ── Clash check ──────────────────────────────────────────────────────

  async clashCheck(principal: Principal, batchId: string, dto: ClashCheckInput): Promise<{ conflicts: BatchScheduleView[] }> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    await checkStaff(this.prisma, principal, dto.teacherId);
    const conflicts = await this.findClashes(dto.teacherId, dto.dayOfWeek, dto.startMinute, dto.endMinute, dto.excludeScheduleId);
    return { conflicts: conflicts.map((c) => this.toScheduleView(c)) };
  }

  private async findClashes(teacherId: string, dayOfWeek: number, startMinute: number, endMinute: number, excludeScheduleId?: string) {
    return this.prisma.batchSchedule.findMany({
      where: {
        teacherId,
        dayOfWeek,
        deletedAt: null,
        id: excludeScheduleId ? { not: excludeScheduleId } : undefined,
        startMinute: { lt: endMinute },
        endMinute: { gt: startMinute },
      },
      include: BatchesService.SCHEDULE_INCLUDE,
    });
  }

  /** A timetable may only name the institute's own teachers and subjects, or RajyaRank's. */
  private async checkPeopleAndSubjects(principal: Principal, rows: { teacherId?: string | null; subjectId?: string | null }[]) {
    await checkStaff(this.prisma, principal, ...rows.map((r) => r.teacherId));
    const subjects = [...new Set(rows.map((r) => r.subjectId).filter((id): id is string => !!id))];
    if (!subjects.length) return;
    const found = await this.prisma.subject.count({ where: { id: { in: subjects }, course: ownOrShared(principal) } });
    if (found < subjects.length) throw AppError.notFound('Subject not found.');
  }

  // ── Create / list / detail / update ─────────────────────────────────

  async create(principal: Principal, dto: CreateBatchWizardInput): Promise<BatchView & { unresolvedIdentifiers: string[] }> {
    const scope = await this.courseScope(dto.courseId);
    this.assertScope(principal, scope);

    await this.checkPeopleAndSubjects(principal, dto.schedules);
    for (const s of dto.schedules) {
      if (s.teacherId) {
        const clashes = await this.findClashes(s.teacherId, s.dayOfWeek, s.startMinute, s.endMinute);
        if (clashes.length) {
          const c = clashes[0]!;
          throw AppError.conflict(`This teacher already has a class on day ${c.dayOfWeek} at ${c.startMinute}-${c.endMinute} minutes — pick a different time.`);
        }
      }
    }

    const resolvedStudents = await Promise.all(dto.studentIdentifiers.map(async (identifier) => ({ identifier, studentId: await this.resolveStudentId(identifier) })));
    const unresolvedIdentifiers = resolvedStudents.filter((r) => !r.studentId).map((r) => r.identifier);
    const resolvedIds = resolvedStudents.filter((r): r is { identifier: string; studentId: string } => !!r.studentId).map((r) => r.studentId);
    const uniqueStudentIds = [...new Set(resolvedIds)];

    const joinCode = dto.joinCode ?? (await this.generateJoinCode());
    const capacity = dto.capacity ?? null;

    const { batch, scheduleIds } = await this.prisma.$transaction(async (tx) => {
      const createdBatch = await tx.batch.create({
        data: {
          courseId: dto.courseId,
          orgId: scope.orgId ?? principal.orgId ?? null,
          code: dto.code,
          nameHi: dto.nameHi,
          nameEn: dto.nameEn,
          mode: dto.mode,
          capacity,
          language: dto.language,
          room: dto.room,
          joinCode,
          startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
          endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
        },
      });
      const createdScheduleIds: string[] = [];
      for (const s of dto.schedules) {
        const created = await tx.batchSchedule.create({
          data: {
            batchId: createdBatch.id,
            dayOfWeek: s.dayOfWeek,
            startMinute: s.startMinute,
            endMinute: s.endMinute,
            subjectId: s.subjectId,
            teacherId: s.teacherId,
            room: s.room,
          },
        });
        createdScheduleIds.push(created.id);
      }
      let activeCount = 0;
      for (const studentId of uniqueStudentIds) {
        const status = capacity && activeCount >= capacity ? 'WAITLISTED' : 'ACTIVE';
        if (status === 'ACTIVE') activeCount++;
        await tx.batchMembership.create({ data: { batchId: createdBatch.id, studentId, status, method: 'MANUAL' } });
      }
      return { batch: createdBatch, scheduleIds: createdScheduleIds };
    });

    for (const scheduleId of scheduleIds) {
      await this.generateUpcomingSessions(batch.id, scheduleId);
    }

    await this.audit.record({
      actorUserId: principal.userId,
      action: 'batch.create',
      targetType: 'Batch',
      targetId: batch.id,
      result: 'SUCCESS',
      after: { courseId: dto.courseId, code: dto.code, scheduleCount: scheduleIds.length, studentCount: uniqueStudentIds.length },
    });

    const full = await this.prisma.batch.findUniqueOrThrow({ where: { id: batch.id }, include: BatchesService.BATCH_INCLUDE });
    const counts = await this.membershipCounts([batch.id]);
    return { ...this.toBatchView(full, counts.get(batch.id)!), unresolvedIdentifiers };
  }

  async list(principal: Principal, filters: { courseId?: string; status?: string; search?: string }): Promise<BatchView[]> {
    const rows = await this.prisma.batch.findMany({
      where: {
        deletedAt: null,
        AND: [
          // Each in its own entry: two `OR`s in one filter replace each other.
          ownInstituteOnly(principal),
          // Matches a batch whose PRIMARY course is courseId, or that merely
          // additionally covers it (fix-note item 9) — either way the batch
          // is relevant when staff filters the list by that course.
          filters.courseId ? { OR: [{ courseId: filters.courseId }, { additionalCourses: { some: { courseId: filters.courseId } } }] } : {},
          filters.search ? { OR: [{ nameHi: { contains: filters.search, mode: 'insensitive' } }, { nameEn: { contains: filters.search, mode: 'insensitive' } }, { code: { contains: filters.search, mode: 'insensitive' } }] } : {},
        ],
        ...(filters.status ? { status: filters.status as BatchView['status'] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: BatchesService.BATCH_INCLUDE,
    });
    const counts = await this.membershipCounts(rows.map((r) => r.id));
    return rows.map((r) => this.toBatchView(r, counts.get(r.id)!));
  }

  async detail(principal: Principal, id: string): Promise<BatchView & { schedules: BatchScheduleView[] }> {
    const batch = await this.loadBatchForStaff(id);
    await this.assertBatch(principal, batch);
    const full = await this.prisma.batch.findUniqueOrThrow({ where: { id }, include: BatchesService.BATCH_INCLUDE });
    const schedules = await this.prisma.batchSchedule.findMany({ where: { batchId: id, deletedAt: null }, include: BatchesService.SCHEDULE_INCLUDE });
    const counts = await this.membershipCounts([id]);
    return { ...this.toBatchView(full, counts.get(id)!), schedules: schedules.map((s) => this.toScheduleView(s)) };
  }

  async update(principal: Principal, id: string, dto: UpdateBatchInput): Promise<BatchView> {
    const batch = await this.loadBatchForStaff(id);
    await this.assertBatch(principal, batch);
    const updated = await this.prisma.batch.update({
      where: { id },
      data: {
        nameHi: dto.nameHi,
        nameEn: dto.nameEn,
        mode: dto.mode,
        capacity: dto.capacity,
        language: dto.language,
        room: dto.room,
        status: dto.status,
        startsAt: dto.startsAt === undefined ? undefined : dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt === undefined ? undefined : dto.endsAt ? new Date(dto.endsAt) : null,
      },
      include: BatchesService.BATCH_INCLUDE,
    });
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.update', targetType: 'Batch', targetId: id, result: 'SUCCESS' });
    const counts = await this.membershipCounts([id]);
    return this.toBatchView(updated, counts.get(id)!);
  }

  // ── Additional courses (fix-note item 9) ────────────────────────────

  /** Attaches another course this batch also covers (e.g. a GS batch that
   *  also covers Maths). Requires scope over BOTH the batch's existing
   *  (primary) course and the course being attached — otherwise staff
   *  scoped to one course could pull an unrelated course's batch into their
   *  reach by attaching it to a batch they already manage. */
  async addCourse(principal: Principal, batchId: string, courseId: string): Promise<BatchView> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    if (courseId === batch.courseId) throw AppError.conflict('This is already the batch\u2019s primary course.');
    this.assertScope(principal, await this.courseScope(courseId));

    const existing = await this.prisma.batchCourse.findUnique({ where: { batchId_courseId: { batchId, courseId } } });
    if (existing) throw AppError.conflict('This course is already attached to the batch.');

    await this.prisma.batchCourse.create({ data: { batchId, courseId } });
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.course.add', targetType: 'Batch', targetId: batchId, result: 'SUCCESS', after: { courseId } });

    const full = await this.prisma.batch.findUniqueOrThrow({ where: { id: batchId }, include: BatchesService.BATCH_INCLUDE });
    const counts = await this.membershipCounts([batchId]);
    return this.toBatchView(full, counts.get(batchId)!);
  }

  async removeCourse(principal: Principal, batchId: string, courseId: string): Promise<BatchView> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);

    const existing = await this.prisma.batchCourse.findUnique({ where: { batchId_courseId: { batchId, courseId } } });
    if (!existing) throw AppError.notFound('This course is not attached to the batch.');
    await this.prisma.batchCourse.delete({ where: { id: existing.id } });
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.course.remove', targetType: 'Batch', targetId: batchId, result: 'SUCCESS', before: { courseId } });

    const full = await this.prisma.batch.findUniqueOrThrow({ where: { id: batchId }, include: BatchesService.BATCH_INCLUDE });
    const counts = await this.membershipCounts([batchId]);
    return this.toBatchView(full, counts.get(batchId)!);
  }

  // ── Schedule management ─────────────────────────────────────────────

  async addSchedule(principal: Principal, batchId: string, dto: AddScheduleInput): Promise<BatchScheduleView> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    await this.checkPeopleAndSubjects(principal, [dto]);
    if (dto.teacherId) {
      const clashes = await this.findClashes(dto.teacherId, dto.dayOfWeek, dto.startMinute, dto.endMinute);
      if (clashes.length) {
        const c = clashes[0]!;
        throw AppError.conflict(`This teacher already has a class on day ${c.dayOfWeek} at ${c.startMinute}-${c.endMinute} minutes — pick a different time.`);
      }
    }
    const created = await this.prisma.batchSchedule.create({
      data: { batchId, dayOfWeek: dto.dayOfWeek, startMinute: dto.startMinute, endMinute: dto.endMinute, subjectId: dto.subjectId, teacherId: dto.teacherId, room: dto.room },
      include: BatchesService.SCHEDULE_INCLUDE,
    });
    await this.generateUpcomingSessions(batchId, created.id);
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.schedule.add', targetType: 'BatchSchedule', targetId: created.id, result: 'SUCCESS' });
    return this.toScheduleView(created);
  }

  async updateSchedule(principal: Principal, batchId: string, scheduleId: string, dto: UpdateScheduleInput): Promise<BatchScheduleView> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    const existing = await this.prisma.batchSchedule.findFirst({ where: { id: scheduleId, batchId, deletedAt: null } });
    if (!existing) throw AppError.notFound('Schedule not found.');
    await this.checkPeopleAndSubjects(principal, [dto]);

    const effective = {
      dayOfWeek: dto.dayOfWeek ?? existing.dayOfWeek,
      startMinute: dto.startMinute ?? existing.startMinute,
      endMinute: dto.endMinute ?? existing.endMinute,
      teacherId: dto.teacherId === undefined ? existing.teacherId : dto.teacherId,
    };
    if (effective.teacherId) {
      const clashes = await this.findClashes(effective.teacherId, effective.dayOfWeek, effective.startMinute, effective.endMinute, scheduleId);
      if (clashes.length) {
        const c = clashes[0]!;
        throw AppError.conflict(`This teacher already has a class on day ${c.dayOfWeek} at ${c.startMinute}-${c.endMinute} minutes — pick a different time.`);
      }
    }
    const updated = await this.prisma.batchSchedule.update({
      where: { id: scheduleId },
      data: { dayOfWeek: dto.dayOfWeek, startMinute: dto.startMinute, endMinute: dto.endMinute, subjectId: dto.subjectId, teacherId: dto.teacherId, room: dto.room },
      include: BatchesService.SCHEDULE_INCLUDE,
    });
    await this.generateUpcomingSessions(batchId, scheduleId);
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.schedule.update', targetType: 'BatchSchedule', targetId: scheduleId, result: 'SUCCESS' });
    return this.toScheduleView(updated);
  }

  async removeSchedule(principal: Principal, batchId: string, scheduleId: string): Promise<{ id: string }> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    const existing = await this.prisma.batchSchedule.findFirst({ where: { id: scheduleId, batchId, deletedAt: null } });
    if (!existing) throw AppError.notFound('Schedule not found.');
    await this.prisma.batchSchedule.update({ where: { id: scheduleId }, data: { deletedAt: new Date() } });
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.schedule.remove', targetType: 'BatchSchedule', targetId: scheduleId, result: 'SUCCESS' });
    return { id: scheduleId };
  }

  /** Ensures BatchSession rows exist for the next `days` calendar days
   *  matching a schedule's weekly slot. Check-then-create (no unique
   *  constraint spans batchId+scheduleId+startsAt) keeps this idempotent, so
   *  calling it again after an edit never double-books. This exact logic is
   *  duplicated (not shared) in the worker's sweepBatchSessionGeneration —
   *  this repo doesn't share code across the api/worker process boundary
   *  (see e.g. the duplicated MSG91 env vars). */
  async generateUpcomingSessions(batchId: string, scheduleId: string, days = 14): Promise<number> {
    const schedule = await this.prisma.batchSchedule.findFirst({ where: { id: scheduleId, batchId, deletedAt: null } });
    if (!schedule) return 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let created = 0;
    for (let d = 0; d < days; d++) {
      const day = new Date(today);
      day.setDate(day.getDate() + d);
      if (day.getDay() !== schedule.dayOfWeek) continue;
      const startsAt = atMinuteOfDay(day, schedule.startMinute);
      const endsAt = atMinuteOfDay(day, schedule.endMinute);
      const existing = await this.prisma.batchSession.findFirst({ where: { scheduleId, startsAt } });
      if (existing) continue;
      await this.prisma.batchSession.create({
        data: { batchId, scheduleId, subjectId: schedule.subjectId, teacherId: schedule.teacherId, startsAt, endsAt },
      });
      created++;
    }
    return created;
  }

  // ── Membership ───────────────────────────────────────────────────────

  async listMembers(principal: Principal, batchId: string): Promise<BatchMembershipView[]> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    const rows = await this.prisma.batchMembership.findMany({
      where: { batchId, status: { in: ['ACTIVE', 'WAITLISTED'] } },
      orderBy: { joinedAt: 'asc' },
      include: BatchesService.MEMBER_INCLUDE,
    });
    return rows.map((r) => this.toMembershipView(r));
  }

  async addMembers(principal: Principal, batchId: string, dto: AddMembersInput): Promise<AddMembersResponse> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);

    const resolved = await Promise.all(dto.identifiers.map(async (identifier) => ({ identifier, studentId: await this.resolveStudentId(identifier) })));
    const unresolvedIdentifiers = resolved.filter((r) => !r.studentId).map((r) => r.identifier);
    const uniqueStudentIds = [...new Set(resolved.filter((r): r is { identifier: string; studentId: string } => !!r.studentId).map((r) => r.studentId))];

    const added = await this.addResolvedMembers(principal, batch, uniqueStudentIds, dto.method);
    return { added, unresolvedIdentifiers };
  }

  /** Given already-resolved student ids, creates memberships respecting
   *  capacity (overflow waitlists) and existing membership (skips students
   *  already ACTIVE/WAITLISTED) — shared by addMembers (Phase 1, manual/CSV/
   *  code identifiers already resolved to ids) and applyMatchRule (Phase 2,
   *  ids resolved by rule match instead of identifier lookup). */
  private async addResolvedMembers(
    principal: Principal,
    batch: { id: string; capacity: number | null },
    studentIds: string[],
    method: AddMembersInput['method'],
  ): Promise<BatchMembershipView[]> {
    const alreadyMember = await this.prisma.batchMembership.findMany({ where: { batchId: batch.id, studentId: { in: studentIds }, status: { in: ['ACTIVE', 'WAITLISTED'] } }, select: { studentId: true } });
    const alreadyIds = new Set(alreadyMember.map((m) => m.studentId));
    const toAdd = studentIds.filter((id) => !alreadyIds.has(id));

    let activeCount = await this.prisma.batchMembership.count({ where: { batchId: batch.id, status: 'ACTIVE' } });
    const added: BatchMembershipView[] = [];
    for (const studentId of toAdd) {
      const status = batch.capacity && activeCount >= batch.capacity ? 'WAITLISTED' : 'ACTIVE';
      if (status === 'ACTIVE') activeCount++;
      const created = await this.prisma.batchMembership.create({ data: { batchId: batch.id, studentId, status, method }, include: BatchesService.MEMBER_INCLUDE });
      added.push(this.toMembershipView(created));
    }
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.members.add', targetType: 'Batch', targetId: batch.id, result: 'SUCCESS', after: { added: added.length, method } });
    return added;
  }

  async moveMember(principal: Principal, batchId: string, membershipId: string, dto: MoveMemberInput): Promise<BatchMembershipView> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    const membership = await this.prisma.batchMembership.findFirst({ where: { id: membershipId, batchId } });
    if (!membership) throw AppError.notFound('Membership not found.');
    const targetBatch = await this.loadBatchForStaff(dto.targetBatchId);
    await this.assertBatch(principal, targetBatch);

    const targetActiveCount = await this.prisma.batchMembership.count({ where: { batchId: dto.targetBatchId, status: 'ACTIVE' } });
    const status = targetBatch.capacity && targetActiveCount >= targetBatch.capacity ? 'WAITLISTED' : 'ACTIVE';

    const [, created] = await this.prisma.$transaction([
      this.prisma.batchMembership.update({ where: { id: membershipId }, data: { status: 'REMOVED', removedAt: new Date() } }),
      this.prisma.batchMembership.create({ data: { batchId: dto.targetBatchId, studentId: membership.studentId, status, method: 'MOVED' }, include: BatchesService.MEMBER_INCLUDE }),
    ]);
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'batch.member.move',
      targetType: 'BatchMembership',
      targetId: membershipId,
      result: 'SUCCESS',
      before: { batchId },
      after: { batchId: dto.targetBatchId, status },
    });
    if (membership.status === 'ACTIVE') await this.promoteNextWaitlisted(principal, batchId);
    return this.toMembershipView(created);
  }

  async removeMember(principal: Principal, batchId: string, membershipId: string): Promise<{ id: string }> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    const membership = await this.prisma.batchMembership.findFirst({ where: { id: membershipId, batchId } });
    if (!membership) throw AppError.notFound('Membership not found.');
    await this.prisma.batchMembership.update({ where: { id: membershipId }, data: { status: 'REMOVED', removedAt: new Date() } });
    await this.audit.record({ actorUserId: principal.userId, action: 'batch.member.remove', targetType: 'BatchMembership', targetId: membershipId, result: 'SUCCESS' });
    if (membership.status === 'ACTIVE') await this.promoteNextWaitlisted(principal, batchId);
    return { id: membershipId };
  }

  /** Promotes the longest-waiting WAITLISTED membership to ACTIVE if the
   *  batch now has a free seat — called right after an ACTIVE member leaves
   *  (removeMember) or moves out (moveMember), the two paths that free a
   *  seat. No-op for uncapped batches (capacity null) since there's never a
   *  waitlist to promote from. */
  private async promoteNextWaitlisted(principal: Principal, batchId: string): Promise<void> {
    const batch = await this.prisma.batch.findUnique({ where: { id: batchId }, select: { capacity: true } });
    if (!batch?.capacity) return;
    const activeCount = await this.prisma.batchMembership.count({ where: { batchId, status: 'ACTIVE' } });
    if (activeCount >= batch.capacity) return;
    const next = await this.prisma.batchMembership.findFirst({ where: { batchId, status: 'WAITLISTED' }, orderBy: { joinedAt: 'asc' } });
    if (!next) return;
    await this.prisma.batchMembership.update({ where: { id: next.id }, data: { status: 'ACTIVE' } });
    await this.audit.record({
      actorUserId: principal.userId,
      action: 'batch.member.promote',
      targetType: 'BatchMembership',
      targetId: next.id,
      result: 'SUCCESS',
      before: { status: 'WAITLISTED' },
      after: { status: 'ACTIVE' },
    });
  }

  // ── Smart-batch rule engine (Phase 2) ───────────────────────────────

  private matchStudentWhere(orgId: string | null, conditions: BatchMatchCondition[], excludeIds: string[]) {
    const profileWhere: Record<string, string> = {};
    for (const c of conditions) profileWhere[c.field] = c.value;
    return {
      kind: 'STUDENT' as const,
      deletedAt: null,
      ...(orgId ? { orgId } : {}),
      studentProfile: profileWhere,
      ...(excludeIds.length ? { id: { notIn: excludeIds } } : {}),
    };
  }

  private async existingMemberIds(batchId: string): Promise<string[]> {
    const rows = await this.prisma.batchMembership.findMany({ where: { batchId, status: { in: ['ACTIVE', 'WAITLISTED'] } }, select: { studentId: true } });
    return rows.map((r) => r.studentId);
  }

  /** Live preview — never mutates. The returned `students` list is capped at
   *  200 and doubles as the Suggest-mode pick list; `matchCount` is the true
   *  total so a broad rule's count is never understated. */
  async previewMatch(principal: Principal, batchId: string, rule: BatchMatchRuleInput): Promise<BatchMatchPreviewView> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    const where = this.matchStudentWhere(batch.orgId, rule.conditions, await this.existingMemberIds(batchId));
    const [matchCount, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, select: { id: true, displayName: true, studentProfile: { select: { fullName: true } } }, take: 200, orderBy: { createdAt: 'desc' } }),
    ]);
    return { matchCount, students: rows.map((r) => ({ id: r.id, name: r.studentProfile?.fullName ?? r.displayName ?? '—' })) };
  }

  /** Re-runs the match query fresh rather than trusting any client-held list
   *  — a stale or tampered `selectedStudentIds` can only ever narrow the
   *  result, never add a non-matching student. AUTO adds every current
   *  match (not just the previewed 200). */
  async applyMatchRule(principal: Principal, batchId: string, dto: ApplyMatchRuleInput): Promise<AddMembersResponse> {
    const batch = await this.loadBatchForStaff(batchId);
    await this.assertBatch(principal, batch);
    const where = this.matchStudentWhere(batch.orgId, dto.conditions, await this.existingMemberIds(batchId));
    const matches = await this.prisma.user.findMany({ where, select: { id: true } });
    const matchIds = new Set(matches.map((m) => m.id));
    const studentIds = dto.mode === 'AUTO' ? [...matchIds] : (dto.selectedStudentIds ?? []).filter((id) => matchIds.has(id));
    const added = await this.addResolvedMembers(principal, batch, studentIds, 'SMART_RULE');
    return { added, unresolvedIdentifiers: [] };
  }

  private toTemplateView(row: { id: string; nameHi: string; nameEn: string; conditions: unknown; createdAt: Date }): BatchMatchRuleTemplateView {
    return { id: row.id, nameHi: row.nameHi, nameEn: row.nameEn, conditions: row.conditions as BatchMatchCondition[], createdAt: row.createdAt.toISOString() };
  }

  async listTemplates(principal: Principal): Promise<BatchMatchRuleTemplateView[]> {
    const rows = await this.prisma.batchMatchRuleTemplate.findMany({ where: { deletedAt: null, ...this.orgVisibility(principal) }, orderBy: { createdAt: 'desc' } });
    return rows.map((r) => this.toTemplateView(r));
  }

  async createTemplate(principal: Principal, dto: CreateMatchRuleTemplateInput): Promise<BatchMatchRuleTemplateView> {
    const created = await this.prisma.batchMatchRuleTemplate.create({
      data: {
        orgId: this.orgScoped(principal) ? principal.orgId! : null,
        nameHi: dto.nameHi,
        nameEn: dto.nameEn,
        conditions: dto.conditions,
        createdBy: principal.userId,
      },
    });
    return this.toTemplateView(created);
  }

  async deleteTemplate(principal: Principal, id: string): Promise<{ id: string }> {
    const existing = await this.prisma.batchMatchRuleTemplate.findFirst({ where: { id, deletedAt: null, ...this.orgVisibility(principal) } });
    if (!existing) throw AppError.notFound('Template not found.');
    await this.prisma.batchMatchRuleTemplate.update({ where: { id }, data: { deletedAt: new Date() } });
    return { id };
  }

  // ── Teacher leave/swap requests (Phase 2) ───────────────────────────

  private static readonly LEAVE_REQUEST_INCLUDE = {
    teacher: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
    substitute: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
    reviewer: { select: { displayName: true, staffProfile: { select: { fullName: true } } } },
    session: { select: { batchId: true, startsAt: true, endsAt: true, batch: { select: { nameHi: true, nameEn: true } }, subject: { select: { nameHi: true, nameEn: true } } } },
  } as const;

  private toLeaveRequestView(row: {
    id: string;
    teacherId: string;
    teacher: { displayName: string | null; staffProfile: { fullName: string } | null };
    sessionId: string;
    reason: string;
    status: TeacherLeaveRequestView['status'];
    substituteTeacherId: string | null;
    substitute: { displayName: string | null; staffProfile: { fullName: string } | null } | null;
    reviewer: { displayName: string | null; staffProfile: { fullName: string } | null } | null;
    reviewedAt: Date | null;
    createdAt: Date;
    session: { batchId: string; startsAt: Date; endsAt: Date; batch: { nameHi: string; nameEn: string }; subject: { nameHi: string; nameEn: string } | null };
  }): TeacherLeaveRequestView {
    return {
      id: row.id,
      teacherId: row.teacherId,
      teacherName: row.teacher.staffProfile?.fullName ?? row.teacher.displayName ?? '—',
      sessionId: row.sessionId,
      batchId: row.session.batchId,
      batchNameHi: row.session.batch.nameHi,
      batchNameEn: row.session.batch.nameEn,
      subjectNameHi: row.session.subject?.nameHi ?? null,
      subjectNameEn: row.session.subject?.nameEn ?? null,
      startsAt: row.session.startsAt.toISOString(),
      endsAt: row.session.endsAt.toISOString(),
      reason: row.reason,
      status: row.status,
      substituteTeacherId: row.substituteTeacherId,
      substituteTeacherName: row.substitute ? (row.substitute.staffProfile?.fullName ?? row.substitute.displayName ?? null) : null,
      reviewedByName: row.reviewer ? (row.reviewer.staffProfile?.fullName ?? row.reviewer.displayName ?? null) : null,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** One-off overlap check against a candidate substitute's other
   *  non-cancelled sessions — distinct from findClashes() above, which
   *  checks the recurring weekly BatchSchedule slot, not an actual
   *  session's real startsAt/endsAt. */
  private async findSessionClashes(teacherId: string, excludeSessionId: string, startsAt: Date, endsAt: Date) {
    return this.prisma.batchSession.findMany({
      where: {
        teacherId,
        cancelled: false,
        id: { not: excludeSessionId },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
    });
  }

  /** Teacher self-service — always the caller's own data, so an ownership
   *  check (session.teacherId === principal.userId) stands in for a scope
   *  check, same reasoning as AttendanceService#myToday. */
  async createLeaveRequests(principal: Principal, dto: CreateLeaveRequestInput): Promise<TeacherLeaveRequestView[]> {
    const created: TeacherLeaveRequestView[] = [];
    for (const sessionId of dto.sessionIds) {
      const session = await this.prisma.batchSession.findFirst({ where: { id: sessionId } });
      if (!session) throw AppError.notFound('Session not found.');
      if (session.teacherId !== principal.userId) throw AppError.permissionDenied('This is not your session.');
      if (session.cancelled) throw AppError.conflict('This session is already cancelled.');
      if (session.startsAt.getTime() <= Date.now()) throw AppError.conflict('Cannot request leave on a session that has already started.');
      const existing = await this.prisma.teacherLeaveRequest.findFirst({ where: { sessionId, status: { in: ['PENDING', 'APPROVED'] } } });
      if (existing) throw AppError.conflict('A leave request already exists for this session.');
      const row = await this.prisma.teacherLeaveRequest.create({
        data: { teacherId: principal.userId, sessionId, reason: dto.reason },
        include: BatchesService.LEAVE_REQUEST_INCLUDE,
      });
      created.push(this.toLeaveRequestView(row));
    }
    return created;
  }

  async myLeaveRequests(principal: Principal): Promise<TeacherLeaveRequestView[]> {
    const rows = await this.prisma.teacherLeaveRequest.findMany({
      where: { teacherId: principal.userId },
      orderBy: { createdAt: 'desc' },
      include: BatchesService.LEAVE_REQUEST_INCLUDE,
    });
    return rows.map((r) => this.toLeaveRequestView(r));
  }

  async cancelLeaveRequest(principal: Principal, id: string): Promise<{ id: string }> {
    const existing = await this.prisma.teacherLeaveRequest.findFirst({ where: { id, teacherId: principal.userId } });
    if (!existing) throw AppError.notFound('Leave request not found.');
    if (existing.status !== 'PENDING') throw AppError.conflict('Only a pending request can be withdrawn.');
    await this.prisma.teacherLeaveRequest.update({ where: { id }, data: { status: 'CANCELLED' } });
    return { id };
  }

  /** Admin-side — only requests about the institute's own batches. */
  async listLeaveRequests(principal: Principal, status?: string): Promise<TeacherLeaveRequestView[]> {
    const rows = await this.prisma.teacherLeaveRequest.findMany({
      where: {
        ...(status ? { status: status as TeacherLeaveRequestView['status'] } : {}),
        session: { batch: ownInstituteOnly(principal) },
      },
      orderBy: { createdAt: 'desc' },
      include: BatchesService.LEAVE_REQUEST_INCLUDE,
    });
    return rows.map((r) => this.toLeaveRequestView(r));
  }

  private async loadLeaveRequestForReview(id: string) {
    const request = await this.prisma.teacherLeaveRequest.findFirst({
      where: { id },
      include: { session: { include: { batch: true } } },
    });
    if (!request) throw AppError.notFound('Leave request not found.');
    if (request.status !== 'PENDING') throw AppError.conflict('This request has already been reviewed.');
    return request;
  }

  async approveLeaveRequest(principal: Principal, id: string, dto: ReviewLeaveRequestInput): Promise<TeacherLeaveRequestView> {
    const request = await this.loadLeaveRequestForReview(id);
    await this.assertBatch(principal, request.session.batch);

    await checkStaff(this.prisma, principal, dto.substituteTeacherId);
    if (dto.substituteTeacherId) {
      const clashes = await this.findSessionClashes(dto.substituteTeacherId, request.sessionId, request.session.startsAt, request.session.endsAt);
      if (clashes.length) throw AppError.conflict('This substitute already has another class at that time.');
      await this.prisma.batchSession.update({ where: { id: request.sessionId }, data: { teacherId: dto.substituteTeacherId } });
    } else {
      await this.prisma.batchSession.update({ where: { id: request.sessionId }, data: { cancelled: true, cancelReason: `Teacher on leave: ${request.reason}`.slice(0, 500) } });
    }

    const updated = await this.prisma.teacherLeaveRequest.update({
      where: { id },
      data: { status: 'APPROVED', substituteTeacherId: dto.substituteTeacherId ?? null, reviewedBy: principal.userId, reviewedAt: new Date() },
      include: BatchesService.LEAVE_REQUEST_INCLUDE,
    });
    await this.audit.record({ actorUserId: principal.userId, action: 'teacher_leave_request.approve', targetType: 'TeacherLeaveRequest', targetId: id, result: 'SUCCESS', after: { substituteTeacherId: dto.substituteTeacherId ?? null } });

    const swapped = !!dto.substituteTeacherId;
    const titleHi = swapped ? 'आपका अवकाश अनुरोध स्वीकृत — क्लास बदली गई' : 'आपका अवकाश अनुरोध स्वीकृत';
    const titleEn = swapped ? 'Your leave request was approved — class reassigned' : 'Your leave request was approved';
    const bodyHi = swapped ? `${updated.session.batch.nameHi} की कक्षा के लिए एक विकल्प शिक्षक नियुक्त किया गया है।` : `${updated.session.batch.nameHi} की कक्षा रद्द कर दी गई है।`;
    const bodyEn = swapped ? `A substitute has been assigned for your ${updated.session.batch.nameEn} class.` : `Your ${updated.session.batch.nameEn} class has been cancelled.`;
    await this.notifications.emit({ userId: request.teacherId, category: 'TEACHER_LEAVE_REQUEST', titleHi, titleEn, bodyHi, bodyEn, email: (locale) => announcementEmail(locale, titleHi, titleEn, bodyHi, bodyEn) });

    if (swapped && dto.substituteTeacherId) {
      const subTitleHi = 'आपको एक नई कक्षा सौंपी गई है';
      const subTitleEn = 'A new class has been added to your schedule';
      const subBodyHi = `${updated.session.batch.nameHi} की कक्षा अब आपको सौंपी गई है।`;
      const subBodyEn = `You've been assigned to cover a ${updated.session.batch.nameEn} class.`;
      await this.notifications.emit({ userId: dto.substituteTeacherId, category: 'TEACHER_LEAVE_REQUEST', titleHi: subTitleHi, titleEn: subTitleEn, bodyHi: subBodyHi, bodyEn: subBodyEn, email: (locale) => announcementEmail(locale, subTitleHi, subTitleEn, subBodyHi, subBodyEn) });
    }

    return this.toLeaveRequestView(updated);
  }

  async rejectLeaveRequest(principal: Principal, id: string): Promise<TeacherLeaveRequestView> {
    const request = await this.loadLeaveRequestForReview(id);
    await this.assertBatch(principal, request.session.batch);

    const updated = await this.prisma.teacherLeaveRequest.update({
      where: { id },
      data: { status: 'REJECTED', reviewedBy: principal.userId, reviewedAt: new Date() },
      include: BatchesService.LEAVE_REQUEST_INCLUDE,
    });
    await this.audit.record({ actorUserId: principal.userId, action: 'teacher_leave_request.reject', targetType: 'TeacherLeaveRequest', targetId: id, result: 'SUCCESS' });

    const titleHi = 'आपका अवकाश अनुरोध अस्वीकृत';
    const titleEn = 'Your leave request was rejected';
    const bodyHi = `${updated.session.batch.nameHi} की कक्षा के लिए आपका अवकाश अनुरोध अस्वीकृत कर दिया गया है।`;
    const bodyEn = `Your leave request for the ${updated.session.batch.nameEn} class was rejected.`;
    await this.notifications.emit({ userId: request.teacherId, category: 'TEACHER_LEAVE_REQUEST', titleHi, titleEn, bodyHi, bodyEn, email: (locale) => announcementEmail(locale, titleHi, titleEn, bodyHi, bodyEn) });

    return this.toLeaveRequestView(updated);
  }

  // ── Head-direct session control (fix-note item 10) ──────────────────
  // Distinct from TeacherLeaveRequest.approve()'s automatic cancel above,
  // which only ever notifies the teacher. A Head cancelling/rescheduling a
  // session directly (venue clash, exam holiday, etc.) alerts the batch's
  // students too — the "same student alert live classes already get"
  // pattern from LiveClassesService#notifyEntitled, except targeted at this
  // batch's own ACTIVE members (a subset of the course) rather than every
  // student entitled to the whole course.

  private async loadSessionForHeadControl(sessionId: string) {
    const session = await this.prisma.batchSession.findFirst({
      where: { id: sessionId },
      include: { batch: true },
    });
    if (!session) throw AppError.notFound('Session not found.');
    if (session.cancelled) throw AppError.conflict('This session is already cancelled.');
    return session;
  }

  private async notifyBatchStudents(batchId: string, titleHi: string, titleEn: string, bodyHi: string, bodyEn: string) {
    const members = await this.prisma.batchMembership.findMany({ where: { batchId, status: 'ACTIVE' }, select: { studentId: true } });
    await Promise.all(
      members.map((m) =>
        this.notifications.emit({
          userId: m.studentId,
          category: 'BATCH_SESSION_UPDATE',
          titleHi,
          titleEn,
          bodyHi,
          bodyEn,
          email: (locale) => announcementEmail(locale, titleHi, titleEn, bodyHi, bodyEn),
        }),
      ),
    );
  }

  async cancelSession(principal: Principal, sessionId: string, dto: CancelSessionInput): Promise<BatchSessionView> {
    const session = await this.loadSessionForHeadControl(sessionId);
    await this.assertBatch(principal, session.batch, 'attendance.override', session.teacherId);

    await this.prisma.batchSession.update({ where: { id: sessionId }, data: { cancelled: true, cancelReason: dto.reason } });
    await this.audit.record({ actorUserId: principal.userId, action: 'batch_session.cancel', targetType: 'BatchSession', targetId: sessionId, result: 'SUCCESS', after: { reason: dto.reason } });

    const dateLabel = session.startsAt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    const titleHi = 'आपकी कक्षा रद्द कर दी गई है';
    const titleEn = 'Your class has been cancelled';
    const bodyHi = `${session.batch.nameHi} की ${dateLabel} की कक्षा रद्द कर दी गई है। कारण: ${dto.reason}`;
    const bodyEn = `Your ${session.batch.nameEn} class on ${dateLabel} has been cancelled. Reason: ${dto.reason}`;
    await this.notifyBatchStudents(session.batchId, titleHi, titleEn, bodyHi, bodyEn);

    const updated = await this.prisma.batchSession.findUniqueOrThrow({ where: { id: sessionId }, include: BatchesService.SESSION_INCLUDE });
    return this.toSessionView(updated);
  }

  async rescheduleSession(principal: Principal, sessionId: string, dto: RescheduleSessionInput): Promise<BatchSessionView> {
    const session = await this.loadSessionForHeadControl(sessionId);
    await this.assertBatch(principal, session.batch, 'attendance.override', session.teacherId);

    const newStartsAt = new Date(dto.startsAt);
    const newEndsAt = new Date(dto.endsAt);
    if (newEndsAt <= newStartsAt) throw AppError.conflict('End time must be after the start time.');

    if (session.teacherId) {
      const clashes = await this.findSessionClashes(session.teacherId, sessionId, newStartsAt, newEndsAt);
      if (clashes.length) throw AppError.conflict('The teacher already has another class at that time.');
    }

    const oldDateLabel = session.startsAt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    await this.prisma.batchSession.update({ where: { id: sessionId }, data: { startsAt: newStartsAt, endsAt: newEndsAt } });
    await this.audit.record({ actorUserId: principal.userId, action: 'batch_session.reschedule', targetType: 'BatchSession', targetId: sessionId, result: 'SUCCESS', after: { startsAt: newStartsAt, endsAt: newEndsAt } });

    const newLabelHi = newStartsAt.toLocaleString('hi-IN', { dateStyle: 'medium', timeStyle: 'short' });
    const newLabelEn = newStartsAt.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    const titleHi = 'आपकी कक्षा का समय बदल गया है';
    const titleEn = 'Your class has been rescheduled';
    const bodyHi = `${session.batch.nameHi} की ${oldDateLabel} की कक्षा अब ${newLabelHi} बजे होगी।`;
    const bodyEn = `Your ${session.batch.nameEn} class on ${oldDateLabel} has been moved to ${newLabelEn}.`;
    await this.notifyBatchStudents(session.batchId, titleHi, titleEn, bodyHi, bodyEn);

    const updated = await this.prisma.batchSession.findUniqueOrThrow({ where: { id: sessionId }, include: BatchesService.SESSION_INCLUDE });
    return this.toSessionView(updated);
  }

  // ── Student-facing ───────────────────────────────────────────────────

  /** Non-private: reused by AttendanceService (see its own student-facing
   *  methods) — same convention as the other internals exposed above. */
  studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  async joinByCode(principal: Principal, joinCode: string): Promise<BatchMembershipView> {
    const studentId = this.studentId(principal);
    const batch = await this.prisma.batch.findFirst({ where: { joinCode, deletedAt: null } });
    if (!batch) throw AppError.notFound('Invalid join code.');
    const existing = await this.prisma.batchMembership.findUnique({ where: { batchId_studentId: { batchId: batch.id, studentId } } });
    if (existing && existing.status !== 'REMOVED') throw AppError.conflict('You are already a member of this batch.');

    const activeCount = await this.prisma.batchMembership.count({ where: { batchId: batch.id, status: 'ACTIVE' } });
    const status = batch.capacity && activeCount >= batch.capacity ? 'WAITLISTED' : 'ACTIVE';
    const created = existing
      ? await this.prisma.batchMembership.update({ where: { id: existing.id }, data: { status, method: 'CODE', removedAt: null, joinedAt: new Date() }, include: BatchesService.MEMBER_INCLUDE })
      : await this.prisma.batchMembership.create({ data: { batchId: batch.id, studentId, status, method: 'CODE' }, include: BatchesService.MEMBER_INCLUDE });
    return this.toMembershipView(created);
  }

  async myBatches(principal: Principal): Promise<BatchView[]> {
    const studentId = this.studentId(principal);
    const memberships = await this.prisma.batchMembership.findMany({ where: { studentId, status: 'ACTIVE' }, select: { batchId: true } });
    const batchIds = memberships.map((m) => m.batchId);
    if (!batchIds.length) return [];
    const rows = await this.prisma.batch.findMany({ where: { id: { in: batchIds }, deletedAt: null, course: visibleCourse(principal) }, include: BatchesService.BATCH_INCLUDE });
    const counts = await this.membershipCounts(batchIds);
    return rows.map((r) => this.toBatchView(r, counts.get(r.id)!));
  }

  /** A student may open only a batch they belong to, and not one of their own
   *  suspended institute's. */
  async assertMyBatch(principal: Principal, batchId: string): Promise<string> {
    const studentId = this.studentId(principal);
    const membership = await this.prisma.batchMembership.findFirst({ where: { batchId, studentId, status: { not: 'REMOVED' }, batch: { course: visibleCourse(principal) } } });
    if (!membership) throw AppError.notFound('Batch not found.');
    return studentId;
  }
}
