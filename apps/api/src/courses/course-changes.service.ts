import { Injectable } from '@nestjs/common';
import type { Course, CourseChangeRequest, Organization, Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import {
  COURSE_CHANGE_FIELDS, COURSE_CHANGES_WAITING_MAX,
  type CourseChanges, type CourseChangesQuery, type CourseChangeView, type SuggestCourseChange,
} from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../authz/authorization.service';
import { AppError } from '../common/errors/app-error';
import { rajyaRankStaffOnly, sharedAndLocked } from '../common/org-scope';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';

type Row = CourseChangeRequest & { course: Course; organization: Pick<Organization, 'name'> };
const WITH = { course: true, organization: { select: { name: true } } } as const;

/** Suggested changes to RajyaRank's shared courses. Institute staff send them
 *  and see their own institute's; RajyaRank staff who manage courses answer
 *  them. Approving is the only thing here that touches the course. */
@Injectable()
export class CourseChangesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  private covers(p: Principal, course: Course): boolean {
    return this.authz.check(p, 'course.manage', { type: 'course', scope: { orgId: course.orgId ?? undefined, stateId: course.stateId, examId: course.examId, courseId: course.id } }).allow;
  }

  async suggest(p: Principal, courseId: string, dto: SuggestCourseChange): Promise<CourseChangeView> {
    const course = await this.prisma.course.findFirst({ where: { id: courseId, deletedAt: null, ...(p.orgId ? { OR: [{ orgId: p.orgId }, { orgId: null }] } : {}) } });
    if (!course) throw AppError.notFound('Course not found.');
    if (!this.covers(p, course)) throw AppError.permissionDenied('Resource is outside your assigned scope.');
    if (!sharedAndLocked(p, course.orgId)) throw AppError.conflict('You can change this course yourself, so it needs no suggestion.');

    // Text left as it is isn't a change.
    const changes = Object.fromEntries(COURSE_CHANGE_FIELDS.filter((f) => dto.changes[f] !== undefined && dto.changes[f] !== (course[f] ?? '')).map((f) => [f, dto.changes[f]!])) as CourseChanges;
    if (!Object.keys(changes).length && !dto.note) throw AppError.conflict('Nothing is different from the course as it is now.');
    const waiting = await this.prisma.courseChangeRequest.count({ where: { courseId, orgId: p.orgId!, status: 'PENDING' } });
    if (waiting >= COURSE_CHANGES_WAITING_MAX) throw AppError.conflict(`Your institute already has ${waiting} suggestions waiting on this course. Please wait for an answer.`);

    const row = await this.prisma.courseChangeRequest.create({ data: { courseId, orgId: p.orgId!, requestedBy: p.userId, changes: changes as Prisma.InputJsonObject, note: dto.note }, include: WITH });
    await this.audit.record({ actorUserId: p.userId, action: 'course.change_suggested', targetType: 'Course', targetId: courseId, result: 'SUCCESS', after: { suggestionId: row.id } });
    await this.tell(await this.deciders(course), {
      titleHi: 'कोर्स में बदलाव का सुझाव', titleEn: 'A course change was suggested',
      bodyHi: `${row.organization.name} ने ${course.titleHi} के लिए सुझाव भेजा है।`, bodyEn: `${row.organization.name} sent a suggestion for ${course.titleEn}.`,
    }, row.id);
    return (await this.views([row]))[0]!;
  }

  async list(p: Principal, query: CourseChangesQuery): Promise<CourseChangeView[]> {
    const where = { courseId: query.courseId, ...(p.orgId ? { orgId: p.orgId } : {}) };
    // Every waiting one, so none is pushed out by newer answered ones.
    const [waiting, answered] = await Promise.all([
      query.status && query.status !== 'PENDING' ? [] : this.prisma.courseChangeRequest.findMany({ where: { ...where, status: 'PENDING' }, include: WITH, orderBy: { createdAt: 'desc' } }),
      query.status === 'PENDING' ? [] : this.prisma.courseChangeRequest.findMany({ where: { ...where, status: query.status ?? { not: 'PENDING' } }, include: WITH, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const rows: Row[] = [...waiting, ...answered];
    return this.views(rows.filter((r) => this.covers(p, r.course)));
  }

  async answer(p: Principal, id: string, status: 'APPROVED' | 'DECLINED', reply: string): Promise<CourseChangeView> {
    rajyaRankStaffOnly(p);
    const row = await this.prisma.courseChangeRequest.findUnique({ where: { id }, include: WITH });
    if (!row) throw AppError.notFound('Suggestion not found.');
    if (!this.covers(p, row.course)) throw AppError.permissionDenied('Resource is outside your assigned scope.');
    if (status === 'DECLINED' && !reply) throw AppError.conflict('Write a short reason, so the institute knows why.');
    if (status === 'APPROVED' && (row.course.deletedAt || row.course.orgId)) throw AppError.conflict('This is no longer a shared course, so the change can’t be made.');

    const changes = row.changes as CourseChanges;
    const saved = await this.prisma.$transaction(async (tx) => {
      // Two people answering at once: only the first counts.
      const { count } = await tx.courseChangeRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status, reply: reply || null, reviewedBy: p.userId, reviewedAt: new Date() } });
      if (!count) throw AppError.conflict('This suggestion has already been answered.');
      if (status === 'APPROVED' && Object.keys(changes).length) await tx.course.update({ where: { id: row.courseId }, data: { ...changes, updatedBy: p.userId } });
      return tx.courseChangeRequest.findUniqueOrThrow({ where: { id }, include: WITH });
    });
    await this.audit.record({
      actorUserId: p.userId, action: status === 'APPROVED' ? 'course.change_approved' : 'course.change_declined', targetType: 'Course', targetId: row.courseId, result: 'SUCCESS',
      before: Object.fromEntries(Object.keys(changes).map((f) => [f, row.course[f as keyof CourseChanges]])), after: { suggestionId: id, ...(status === 'APPROVED' ? changes : {}) },
    });
    const yes = status === 'APPROVED';
    await this.tell([row.requestedBy], {
      titleHi: yes ? 'आपका सुझाव मंज़ूर हुआ' : 'आपका सुझाव अस्वीकार हुआ', titleEn: yes ? 'Your suggestion was approved' : 'Your suggestion was declined',
      bodyHi: `${saved.course.titleHi}${reply ? `: ${reply}` : ''}`, bodyEn: `${saved.course.titleEn}${reply ? `: ${reply}` : ''}`,
    }, id);
    return (await this.views([saved]))[0]!;
  }

  /** RajyaRank staff who can answer for this course. */
  private async deciders(course: Course): Promise<string[]> {
    const staff = await this.prisma.user.findMany({
      where: { kind: 'STAFF', status: 'ACTIVE', deletedAt: null, orgId: null, roles: { some: { role: { permissions: { some: { permission: { code: 'course.manage' } } } } } } },
      select: { id: true },
    });
    const who = await Promise.all(staff.map((s) => this.authz.resolvePrincipal(s.id, 'AAL1')));
    return who.filter((p): p is Principal => !!p && this.covers(p, course)).map((p) => p.userId);
  }

  private async tell(userIds: string[], text: { titleHi: string; titleEn: string; bodyHi: string; bodyEn: string }, suggestionId: string) {
    await Promise.all(userIds.map((userId) => this.notifications.emit({ userId, category: 'CONTENT_WORKFLOW', ...text, data: { suggestionId } })));
  }

  private async views(rows: Row[]): Promise<CourseChangeView[]> {
    const people = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.requestedBy) } }, select: { id: true, displayName: true } });
    const names = new Map(people.map((u) => [u.id, u.displayName]));
    return rows.map((r) => {
      const changes = r.changes as CourseChanges;
      const fields = COURSE_CHANGE_FIELDS.filter((f) => changes[f] !== undefined);
      return {
        id: r.id,
        course: { id: r.course.id, code: r.course.code, titleHi: r.course.titleHi, titleEn: r.course.titleEn },
        current: Object.fromEntries(fields.map((f) => [f, r.course[f]])),
        changes,
        note: r.note,
        status: r.status,
        instituteName: r.organization.name,
        requestedByName: names.get(r.requestedBy) ?? '',
        createdAt: r.createdAt.toISOString(),
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
        reply: r.reply,
      };
    });
  }
}
