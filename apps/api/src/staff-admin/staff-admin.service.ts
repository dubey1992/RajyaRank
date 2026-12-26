import { Inject, Injectable } from '@nestjs/common';
import type { Principal, RoleKey } from '@rajyarank/auth';
import { STAFF_ASSIGNABLE_ROLES } from '@rajyarank/auth';
import type { AssignmentInput, StaffDetail, StaffListItem } from '@rajyarank/contracts';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../authz/authorization.service';
import { SessionService } from '../auth/session.service';
import { NotifierService } from '../notifications/notifier.service';
import { NotificationService } from '../notifications/notification.service';
import { staffForcedPasswordResetEmail, staffAccountStatusChangedEmail } from '../notifications/email-templates/staff';
import { AppError } from '../common/errors/app-error';
import { resolveByIdOrName } from '../common/resolve-by-id-or-name.util';

export interface AuditEventFilters {
  action?: string;
  orgId?: string;
  result?: 'SUCCESS' | 'FAILED' | 'DENIED';
  actorQuery?: string;
  dateFrom?: string;
  dateTo?: string;
  skip?: number;
  take?: number;
}

export interface AuditEventView {
  id: string;
  actorUserId: string | null;
  actorRole: string | null;
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  result: string;
  reasonCode: string | null;
  correlationId: string | null;
  before: unknown;
  after: unknown;
  createdAt: string;
}

@Injectable()
export class StaffAdminService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authz: AuthorizationService,
    private readonly sessions: SessionService,
    private readonly notifier: NotifierService,
    private readonly notifications: NotificationService,
  ) {}

  async list(actor: Principal, search?: string): Promise<StaffListItem[]> {
    const orgFilter = actor.isSuperAdmin ? {} : { orgId: actor.orgId ?? '__none__' };
    const [users, invitations] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          kind: 'STAFF',
          deletedAt: null,
          // Tenant isolation: an org-scoped actor sees only their institution's staff.
          ...orgFilter,
          ...(search
            ? { OR: [{ email: { contains: search, mode: 'insensitive' } }, { displayName: { contains: search, mode: 'insensitive' } }] }
            : {}),
        },
        include: { roles: { include: { role: true } }, staffProfile: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      // Not-yet-accepted invites — no User row exists for these yet, so they'd
      // otherwise vanish from the list entirely between "invitation sent" and
      // the invitee actually setting up their account.
      this.prisma.staffInvitation.findMany({
        where: {
          status: 'PENDING',
          expiresAt: { gt: new Date() },
          ...orgFilter,
          ...(search ? { email: { contains: search, mode: 'insensitive' } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    // Batch-resolve which org each listed user's institution considers its
    // primary (accepted) Academic Head, so that row's status/revoke controls
    // can be hidden — disabling the org's own head from its own staff screen
    // would orphan the institution.
    const orgIds = [...new Set(users.map((u) => u.orgId).filter((id): id is string => !!id))];
    const orgs = orgIds.length
      ? await this.prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, headUserId: true } })
      : [];
    const headUserIdByOrg = new Map(orgs.map((o) => [o.id, o.headUserId]));

    const userRows: StaffListItem[] = users.map((u) => ({
      id: u.id,
      fullName: u.staffProfile?.fullName ?? u.displayName ?? '',
      email: u.email ?? '',
      phone: u.phone,
      roleKeys: u.roles.map((r) => r.role.key) as StaffListItem['roleKeys'],
      status: u.status,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      isPrimaryHead: !!u.orgId && headUserIdByOrg.get(u.orgId) === u.id,
    }));
    const invitationRows: StaffListItem[] = invitations.map((inv) => ({
      id: inv.id,
      fullName: inv.fullName,
      email: inv.email,
      phone: inv.phone,
      roleKeys: inv.roleKeys as StaffListItem['roleKeys'],
      status: 'INVITED',
      lastLoginAt: null,
    }));
    return [...invitationRows, ...userRows];
  }

  async getOne(actor: Principal, id: string): Promise<StaffDetail> {
    const u = await this.prisma.user.findFirst({
      where: {
        id,
        kind: 'STAFF',
        deletedAt: null,
        ...(actor.isSuperAdmin ? {} : { orgId: actor.orgId ?? '__none__' }),
      },
      include: {
        roles: { include: { role: true } },
        staffProfile: true,
        assignments: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!u) throw AppError.notFound('Staff member not found.');
    return {
      id: u.id,
      fullName: u.staffProfile?.fullName ?? u.displayName ?? '',
      email: u.email ?? '',
      phone: u.phone,
      roleKeys: u.roles.map((r) => r.role.key) as StaffDetail['roleKeys'],
      status: u.status,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      assignments: u.assignments.map((a) => ({
        id: a.id,
        scope: a.scope,
        stateId: a.stateId,
        examId: a.examId,
        courseId: a.courseId,
        subjectId: a.subjectId,
        batchId: a.batchId,
      })),
    };
  }

  async patchStatus(actor: Principal, id: string, status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED', reason?: string) {
    const user = await this.requireStaff(actor, id);
    await this.prisma.user.update({ where: { id }, data: { status } });
    await this.authz.invalidate(id);
    if (status !== 'ACTIVE') await this.sessions.revokeAll(id);
    if (status === 'ACTIVE' || status === 'SUSPENDED') {
      await this.notifications.emit({
        userId: id,
        category: 'SECURITY',
        titleHi: status === 'SUSPENDED' ? 'खाता निलंबित' : 'खाता पुनः सक्रिय',
        titleEn: status === 'SUSPENDED' ? 'Account suspended' : 'Account reactivated',
        bodyHi: status === 'SUSPENDED' ? 'आपका खाता निलंबित कर दिया गया है।' : 'आपका खाता पुनः सक्रिय कर दिया गया है।',
        bodyEn: status === 'SUSPENDED' ? 'Your account has been suspended.' : 'Your account has been reactivated.',
        email: (locale) => staffAccountStatusChangedEmail(locale, status),
      });
    }
    await this.audit.record({
      actorUserId: actor.userId,
      actorRole: actor.roleKeys.join(','),
      action: 'staff.status_change',
      targetType: 'User',
      targetId: id,
      result: 'SUCCESS',
      before: { status: user.status },
      after: { status, reason: reason ?? null },
    });
    return { id, status };
  }

  /** Edits a staff member's name and roles — deliberately NOT email/phone
   *  (login credentials, out of scope here). Replaces their entire role set
   *  with the chosen keys (UserRole is a proper M:N join, and InviteStaff.tsx's
   *  checkboxes let an invite grant more than one role, so an edit here must
   *  support the same). Two guards mirror existing ones elsewhere in this
   *  file: SUPER_ADMIN can't be assigned or edited away from this screen
   *  (same reasoning as updateRolePermissions above — editing your own access
   *  from the screen that controls it), and an institution's accepted
   *  primary Head (Organization.headUserId) can't be edited off the
   *  ACADEMIC_HEAD role, since that would orphan the institution the same way
   *  disabling/revoking them is already blocked for (see the isPrimaryHead
   *  checks in apps/admin/components/StaffTable.tsx). */
  async updateStaff(actor: Principal, id: string, fullName: string, roleKeys: RoleKey[]) {
    await this.requireStaff(actor, id);
    const uniqueRoleKeys = [...new Set(roleKeys)];
    if (uniqueRoleKeys.length === 0) throw AppError.permissionDenied('At least one role is required.');
    const disallowed = uniqueRoleKeys.filter((k) => !STAFF_ASSIGNABLE_ROLES.includes(k));
    if (disallowed.length) {
      throw AppError.permissionDenied(`${disallowed.join(', ')} cannot be assigned from this screen.`);
    }
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      include: { roles: { include: { role: true } }, staffProfile: true, org: { select: { headUserId: true } } },
    });
    if (user.roles.some((r) => r.role.key === 'SUPER_ADMIN')) {
      throw AppError.permissionDenied('The Super Admin role cannot be edited from this screen.');
    }
    const isPrimaryHead = !!user.orgId && user.org?.headUserId === id;
    if (isPrimaryHead && !uniqueRoleKeys.includes('ACADEMIC_HEAD')) {
      throw AppError.conflict("This institution's primary Head must keep the Academic Head role — transfer headship to a co-Head first.");
    }

    const roles = await this.prisma.role.findMany({ where: { key: { in: uniqueRoleKeys } } });
    const beforeRoleKeys = user.roles.map((r) => r.role.key);
    await this.prisma.$transaction([
      this.prisma.staffProfile.update({ where: { userId: id }, data: { fullName } }),
      this.prisma.user.update({ where: { id }, data: { displayName: fullName } }),
      this.prisma.userRole.deleteMany({ where: { userId: id } }),
      this.prisma.userRole.createMany({ data: roles.map((role) => ({ userId: id, roleId: role.id, createdBy: actor.userId })) }),
    ]);
    await this.authz.invalidate(id);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'staff.profile_update',
      targetType: 'User',
      targetId: id,
      result: 'SUCCESS',
      before: { fullName: user.staffProfile?.fullName ?? user.displayName, roleKeys: beforeRoleKeys },
      after: { fullName, roleKeys: uniqueRoleKeys },
    });
    return { id, fullName, roleKeys: uniqueRoleKeys };
  }

  /** Course/Subject/Batch assignment fields accept either a real ID or the
   *  exact name (case-insensitive) — the Assignments editor's own input for
   *  these three is a bare text field (State/Exam get proper dropdowns; a
   *  platform-wide Course/Subject/Batch picker would need real search UI,
   *  not built yet), so a Super Admin naturally types "Fundamental of
   *  Computers" rather than hunting down its UUID. */
  private resolveCourseId(idOrName: string) {
    return resolveByIdOrName(
      idOrName,
      'Course',
      (id) => this.prisma.course.findUnique({ where: { id }, select: { id: true } }),
      (name) =>
        this.prisma.course.findMany({
          where: { OR: [{ code: { equals: name, mode: 'insensitive' } }, { titleEn: { equals: name, mode: 'insensitive' } }, { titleHi: { equals: name, mode: 'insensitive' } }] },
          select: { id: true },
        }),
    );
  }

  private resolveSubjectId(idOrName: string) {
    return resolveByIdOrName(
      idOrName,
      'Subject',
      (id) => this.prisma.subject.findFirst({ where: { id, deletedAt: null }, select: { id: true } }),
      (name) =>
        this.prisma.subject.findMany({
          where: { deletedAt: null, OR: [{ nameEn: { equals: name, mode: 'insensitive' } }, { nameHi: { equals: name, mode: 'insensitive' } }] },
          select: { id: true },
        }),
    );
  }

  private resolveBatchId(idOrName: string) {
    return resolveByIdOrName(
      idOrName,
      'Batch',
      (id) => this.prisma.batch.findFirst({ where: { id, deletedAt: null }, select: { id: true } }),
      (name) =>
        this.prisma.batch.findMany({
          where: { deletedAt: null, OR: [{ nameEn: { equals: name, mode: 'insensitive' } }, { nameHi: { equals: name, mode: 'insensitive' } }] },
          select: { id: true },
        }),
    );
  }

  async setAssignments(actor: Principal, id: string, assignments: AssignmentInput[]) {
    await this.requireStaff(actor, id);
    const resolved = await Promise.all(
      assignments.map(async (a) => ({
        scope: a.scope,
        stateId: a.stateId ?? null,
        examId: a.examId ?? null,
        courseId: a.courseId ? await this.resolveCourseId(a.courseId) : null,
        subjectId: a.subjectId ? await this.resolveSubjectId(a.subjectId) : null,
        batchId: a.batchId ? await this.resolveBatchId(a.batchId) : null,
      })),
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.staffAssignment.updateMany({ where: { userId: id, deletedAt: null }, data: { deletedAt: new Date() } });
      if (resolved.length) {
        await tx.staffAssignment.createMany({
          data: resolved.map((a) => ({ ...a, userId: id, createdBy: actor.userId })),
        });
      }
    });
    await this.authz.invalidate(id);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'staff.assignment_change',
      targetType: 'User',
      targetId: id,
      result: 'SUCCESS',
      after: { count: assignments.length },
    });
    return { id, assignments: assignments.length };
  }

  async forcePasswordReset(actor: Principal, id: string) {
    const user = await this.requireStaff(actor, id);
    await this.sessions.revokeAll(id);
    const { subject, html } = staffForcedPasswordResetEmail('en', `${this.env.ADMIN_PUBLIC_URL}/admin/login`);
    await this.notifier.sendEmail({ to: user.email ?? '', subject, html, locale: 'en' });
    await this.audit.record({ actorUserId: actor.userId, action: 'staff.force_password_reset', targetType: 'User', targetId: id, result: 'SUCCESS' });
    return { id };
  }

  async revokeSessions(actor: Principal, id: string) {
    await this.requireStaff(actor, id);
    await this.sessions.revokeAll(id);
    await this.authz.invalidate(id);
    await this.audit.record({ actorUserId: actor.userId, action: 'staff.revoke_sessions', targetType: 'User', targetId: id, result: 'SUCCESS' });
    return { id };
  }

  async roles() {
    return this.prisma.role.findMany({
      include: { permissions: { include: { permission: true } } },
      orderBy: { key: 'asc' },
    });
  }

  async permissions() {
    return this.prisma.permission.findMany({ orderBy: { code: 'asc' } });
  }

  /** Super Admin's Permission Matrix write path — the one place RolePermission
   *  rows (the live authorization source of truth, see AuthorizationService)
   *  actually change. SUPER_ADMIN and STUDENT are locked server-side, not just
   *  hidden in the UI: SUPER_ADMIN to prevent editing your own access away from
   *  the very screen that controls it, STUDENT because it has no admin nav and
   *  holds no permissions by design. */
  async updateRolePermissions(actor: Principal, roleId: string, permissionCodes: string[]) {
    const role = await this.prisma.role.findUnique({
      where: { id: roleId },
      include: { permissions: { include: { permission: true } } },
    });
    if (!role) throw AppError.notFound('Role not found.');
    if (role.key === 'SUPER_ADMIN' || role.key === 'STUDENT') {
      throw AppError.permissionDenied(`The ${role.key} role's permissions cannot be edited from this screen.`);
    }

    const before = role.permissions.map((rp) => rp.permission.code).sort();
    const after = [...new Set(permissionCodes)].sort();

    const permissions = await this.prisma.permission.findMany({ where: { code: { in: after } } });
    const foundCodes = new Set(permissions.map((p) => p.code));
    const unknown = after.filter((c) => !foundCodes.has(c));
    if (unknown.length) throw AppError.conflict(`Unknown permission code(s): ${unknown.join(', ')}`);

    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId, permission: { code: { notIn: after } } } }),
      ...permissions.map((p) =>
        this.prisma.rolePermission.upsert({
          where: { roleId_permissionId: { roleId, permissionId: p.id } },
          update: {},
          create: { roleId, permissionId: p.id },
        }),
      ),
    ]);
    await this.authz.invalidateRole(roleId);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'role.permissions_updated',
      targetType: 'Role',
      targetId: roleId,
      result: 'SUCCESS',
      before: { permissionCodes: before },
      after: { permissionCodes: after },
    });
    return { id: roleId, key: role.key, permissionCodes: after };
  }

/** Resolves the shared `where` clause for both auditEvents() and
   *  auditSummary() — keeps the two queries' filtering in exact sync.
   *  Returns `null` when an actor filter (org or name/email search) matches
   *  no one, so the caller can short-circuit to an empty result instead of
   *  running a pointless full-table query. */
  private async buildAuditWhere(filters: AuditEventFilters) {
    let actorIds: string[] | undefined;
    if (filters.orgId || filters.actorQuery) {
      const members = await this.prisma.user.findMany({
        where: {
          ...(filters.orgId ? { orgId: filters.orgId } : {}),
          ...(filters.actorQuery
            ? { OR: [{ displayName: { contains: filters.actorQuery, mode: 'insensitive' as const } }, { email: { contains: filters.actorQuery, mode: 'insensitive' as const } }] }
            : {}),
        },
        select: { id: true },
      });
      actorIds = members.map((u) => u.id);
      if (actorIds.length === 0) return null;
    }
    return {
      // startsWith (not contains): the frontend only ever sends a fixed
      // category prefix ('auth.', 'payment.', etc.), and startsWith can use
      // the existing @@index([action, createdAt]) via a range scan; a
      // substring contains match cannot use that index at all.
      // One category can cover several prefixes: 'self_learning.,student_plan.'.
      ...(filters.action ? { AND: [{ OR: filters.action.split(',').filter(Boolean).slice(0, 5).map((p) => ({ action: { startsWith: p } })) }] } : {}),
      ...(filters.result ? { result: filters.result } : {}),
      ...(actorIds ? { actorUserId: { in: actorIds } } : {}),
      ...(filters.dateFrom || filters.dateTo
        ? { createdAt: { ...(filters.dateFrom ? { gte: new Date(filters.dateFrom) } : {}), ...(filters.dateTo ? { lte: new Date(filters.dateTo) } : {}) } }
        : {}),
    };
  }

  async auditEvents(filters: AuditEventFilters): Promise<{ events: AuditEventView[]; total: number }> {
    const where = await this.buildAuditWhere(filters);
    if (!where) return { events: [], total: 0 };

    const take = Math.min(filters.take ?? 50, 200);
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: filters.skip ?? 0, take }),
      this.prisma.auditLog.count({ where }),
    ]);

    // Resolve actor names in one batched query — avoids an N+1 lookup per row.
    const actorUserIds = [...new Set(rows.map((r) => r.actorUserId).filter((id): id is string => !!id))];
    const actors = actorUserIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: actorUserIds } }, select: { id: true, displayName: true, email: true } })
      : [];
    const actorMap = new Map(actors.map((a) => [a.id, a]));

    return {
      events: rows.map((e) => ({
        id: e.id,
        actorUserId: e.actorUserId,
        actorRole: e.actorRole,
        actorName: e.actorUserId ? (actorMap.get(e.actorUserId)?.displayName ?? actorMap.get(e.actorUserId)?.email ?? null) : null,
        action: e.action,
        targetType: e.targetType,
        targetId: e.targetId,
        result: e.result,
        reasonCode: e.reasonCode,
        correlationId: e.correlationId,
        before: e.before,
        after: e.after,
        createdAt: e.createdAt.toISOString(),
      })),
      total,
    };
  }

  async auditSummary(filters: AuditEventFilters): Promise<{ total: number; success: number; failed: number; denied: number }> {
    const where = await this.buildAuditWhere(filters);
    if (!where) return { total: 0, success: 0, failed: 0, denied: 0 };

    const grouped = await this.prisma.auditLog.groupBy({ by: ['result'], where, _count: { _all: true } });
    const byResult = Object.fromEntries(grouped.map((g) => [g.result, g._count._all]));
    const total = grouped.reduce((sum, g) => sum + g._count._all, 0);
    return { total, success: byResult.SUCCESS ?? 0, failed: byResult.FAILED ?? 0, denied: byResult.DENIED ?? 0 };
  }

  private async requireStaff(actor: Principal, id: string) {
    const orgFilter = actor.isSuperAdmin ? {} : { orgId: actor.orgId ?? '__none__' };
    const user = await this.prisma.user.findFirst({ where: { id, kind: 'STAFF', deletedAt: null, ...orgFilter } });
    if (!user) throw AppError.notFound('Staff member not found.');
    return user;
  }
}
