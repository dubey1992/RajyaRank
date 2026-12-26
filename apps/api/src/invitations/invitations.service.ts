import { Inject, Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { StaffInvitation } from '@prisma/client';
import type { AcceptInvitation, CreateInvitation, InvitationPreview } from '@rajyarank/contracts';
import type { Principal, RoleKey } from '@rajyarank/auth';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotifierService } from '../notifications/notifier.service';
import { NotificationService } from '../notifications/notification.service';
import { staffInvitedEmail, staffInviteResentEmail, staffInviteAcceptedEmail, staffInviteRevokedEmail } from '../notifications/email-templates/staff';
import { randomToken, sha256 } from '../common/crypto.util';
import { AppError } from '../common/errors/app-error';
import { resolveByIdOrName } from '../common/resolve-by-id-or-name.util';
import { INSTITUTE_TRIAL_DAYS } from '@rajyarank/contracts';
import { isSubscriptionUsable } from '../common/subscription-status.util';

interface AssignmentPayload {
  scope: 'ORG' | 'STATE' | 'EXAM' | 'COURSE' | 'SUBJECT' | 'BATCH';
  stateId?: string;
  examId?: string;
  courseId?: string;
  subjectId?: string;
  batchId?: string;
}

@Injectable()
export class InvitationsService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifier: NotifierService,
    private readonly notifications: NotificationService,
  ) {}

  async create(actor: Principal, dto: CreateInvitation, ctx: { ip?: string; ua?: string }) {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findFirst({ where: { email, kind: 'STAFF', deletedAt: null } });
    if (existing) throw AppError.conflict('A staff account with this email already exists.');
    // Was only checking the User table above — a second (or fifth) invite to
    // the same not-yet-accepted email created a new StaffInvitation every
    // time with no error, since there was no account yet to collide with.
    const existingInvite = await this.prisma.staffInvitation.findFirst({
      where: { email, status: 'PENDING', expiresAt: { gt: new Date() } },
    });
    if (existingInvite) throw AppError.conflict('An invitation has already been sent to this email. Use "Resend" on that invitation instead.');
    // Same collision check for phone — mirrors the email check above (the DB's
    // @@unique([kind, phone]) is the final backstop, this just gives a clean
    // message instead of a raw constraint error).
    const existingPhone = await this.prisma.user.findFirst({ where: { phone: dto.phone, kind: 'STAFF', deletedAt: null } });
    if (existingPhone) throw AppError.conflict('A staff account with this phone number already exists.');
    const existingPhoneInvite = await this.prisma.staffInvitation.findFirst({
      where: { phone: dto.phone, status: 'PENDING', expiresAt: { gt: new Date() } },
    });
    if (existingPhoneInvite) throw AppError.conflict('An invitation has already been sent to this phone number.');

    // Tenant rules: Super Admin may target any org (or none); an Institution
    // Head can only invite into their own org, may invite a co-Head for that
    // same institution (an org can have more than one Academic Head), but can
    // never mint a Super Admin.
    let orgId = actor.isSuperAdmin ? dto.orgId : actor.orgId;
    if (!actor.isSuperAdmin) {
      if (!actor.orgId) throw AppError.permissionDenied('You are not attached to an institution.');
      if (dto.roleKeys.includes('SUPER_ADMIN')) {
        throw AppError.permissionDenied('You cannot invite that role.');
      }
      orgId = actor.orgId;
    }

    // Seat limit. The one case that must stay exempt is an institution's
    // very first-ever invite: it can only be an ACADEMIC_HEAD invite (an org
    // has no other staff before it has a Head), and it happens before any
    // subscription exists (billing.service.ts refuses to subscribe an org
    // until its Head has accepted; the trial subscription auto-created on
    // acceptance — see createFromInvitation — needs this exact invite to
    // exist first). Gating that one invite on a plan that can't exist yet
    // would make onboarding impossible.
    //
    // Every invite AFTER that — including a co-Head — counts toward
    // maxStaffSeats like any other role, once a subscription exists to check
    // against. This was previously a blanket exemption for every ACADEMIC_HEAD
    // invite, which let a trial (or paid) institution add unlimited co-Heads —
    // the platform's most privileged institution-level role — completely free
    // of the seat cap; only the institution's own designated primary Head
    // (Organization.headUserId) stays excluded from the denominator, since
    // "staff seats" means the team the Head brings on, not the Head's own
    // account (see the doc comment on headUserId in organizations.service.ts).
    if (orgId) {
      const [org, subscription] = await Promise.all([
        this.prisma.organization.findUnique({ where: { id: orgId }, select: { headUserId: true } }),
        this.prisma.organizationSubscription.findUnique({ where: { orgId }, include: { plan: true } }),
      ]);
      const isVeryFirstInvite = !subscription && !org?.headUserId;
      if (isVeryFirstInvite) {
        if (!dto.roleKeys.includes('ACADEMIC_HEAD')) {
          throw AppError.conflict('This institution has no accepted Academic Head yet — invite one first.');
        }
      } else {
        if (!subscription || !isSubscriptionUsable(subscription.status, subscription.currentPeriodEnd)) {
          throw AppError.conflict("This institution's subscription is not active.");
        }
        const excludeHead = org?.headUserId ? { id: { not: org.headUserId } } : {};
        const [activeStaffCount, pendingInviteCount] = await Promise.all([
          this.prisma.user.count({ where: { kind: 'STAFF', orgId, status: 'ACTIVE', deletedAt: null, ...excludeHead } }),
          this.prisma.staffInvitation.count({ where: { orgId, status: 'PENDING', expiresAt: { gt: new Date() } } }),
        ]);
        // A Super Admin's trial staff-seat override (BillingService.
        // setTrialStaffSeatOverride) only ever raises the cap while this is
        // still a TRIAL — it auto-stops applying the moment the subscription
        // converts to paid or expires, with no separate cleanup needed.
        const effectiveMaxSeats =
          subscription.status === 'TRIAL' && subscription.trialStaffSeatOverride != null
            ? subscription.trialStaffSeatOverride
            : subscription.plan.maxStaffSeats;
        if (activeStaffCount + pendingInviteCount >= effectiveMaxSeats) {
          throw AppError.conflict(
            `This institution's plan allows up to ${effectiveMaxSeats} staff seats. Contact RajyaRank to upgrade the plan.`,
          );
        }
      }
    }

    const rawToken = randomToken();
    const hours = dto.expiresInHours ?? this.env.INVITATION_TTL_HOURS;
    const invitation = await this.prisma.staffInvitation.create({
      data: {
        email,
        phone: dto.phone,
        fullName: dto.fullName,
        roleKeys: dto.roleKeys,
        orgId: orgId ?? null,
        assignments: dto.assignments as unknown as object,
        tokenHash: sha256(rawToken),
        expiresAt: new Date(Date.now() + hours * 3_600_000),
        invitedBy: actor.userId,
      },
    });

    await this.sendInviteEmail(email, dto.fullName, dto.roleKeys, rawToken, false);
    await this.audit.record({
      actorUserId: actor.userId,
      actorRole: actor.roleKeys.join(','),
      action: 'staff.invite',
      targetType: 'StaffInvitation',
      targetId: invitation.id,
      result: 'SUCCESS',
      after: { email, roleKeys: dto.roleKeys },
      ip: ctx.ip,
      userAgent: ctx.ua,
    });
    return { id: invitation.id };
  }

  async preview(token: string): Promise<InvitationPreview> {
    const inv = await this.liveInvitationByToken(token);
    return {
      fullName: inv.fullName,
      email: inv.email,
      roleKeys: inv.roleKeys as InvitationPreview['roleKeys'],
      expiresAt: inv.expiresAt.toISOString(),
    };
  }

  async accept(dto: AcceptInvitation): Promise<{ userId: string; mfaSetupRequired: boolean }> {
    const inv = await this.liveInvitationByToken(dto.token);
    return this.createFromInvitation(inv, dto.password);
  }

  /** Admin-set-password bypass — completes a pending invitation immediately
   *  with an admin-chosen password, skipping the emailed token entirely.
   *  Originally staging-only (for when outbound email couldn't be relied on
   *  for testing); productionized on request so a Head can activate a staff
   *  member's account directly when an invite email never arrives, without
   *  waiting on email-delivery troubleshooting. Tenant/role scoping below is
   *  what keeps this safe in production, not the environment. */
  async adminSetPasswordAndAccept(actor: Principal, invitationId: string, password: string): Promise<{ userId: string; mfaSetupRequired: boolean }> {
    const inv = await this.prisma.staffInvitation.findUnique({ where: { id: invitationId } });
    if (!inv || (inv.status !== 'PENDING' && inv.status !== 'EXPIRED')) throw AppError.notFound('Invitation not found.');
    // Same tenant/role restriction as create(): a non-super-admin can only
    // touch their own org's invitations and can never claim a SUPER_ADMIN
    // invite — this bypass must not grant more than the actor could already
    // invite someone into. Without this, any user.invite holder (e.g. a
    // Content Admin) could claim ANY pending invitation by id, including a
    // co-Head's in their own org or a still-pending Super Admin invite.
    if (!actor.isSuperAdmin && (inv.orgId !== actor.orgId || inv.roleKeys.includes('SUPER_ADMIN'))) {
      throw AppError.notFound('Invitation not found.');
    }
    const result = await this.createFromInvitation(inv, password);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'staff.invite.admin_set_password',
      targetType: 'StaffInvitation',
      targetId: invitationId,
      result: 'SUCCESS',
      after: { email: inv.email },
    });
    return result;
  }

  // Course/Subject/Batch may have been typed as a name, not an ID — same
  // reason and same resolve-or-clear-error pattern as
  // StaffAdminService.setAssignments (which handles this for an already-
  // existing staff member's assignments; this is the equivalent for
  // assignments captured at invite time, resolved once the invite is
  // accepted rather than at invite-creation, since nothing is persisted to
  // StaffAssignment until then).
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

  private async createFromInvitation(inv: StaffInvitation, password: string): Promise<{ userId: string; mfaSetupRequired: boolean }> {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const roles = await this.prisma.role.findMany({ where: { key: { in: inv.roleKeys } } });
    const rawAssignments = (inv.assignments as unknown as AssignmentPayload[]) ?? [];
    const assignments = await Promise.all(
      rawAssignments.map(async (a) => ({
        ...a,
        courseId: a.courseId ? await this.resolveCourseId(a.courseId) : undefined,
        subjectId: a.subjectId ? await this.resolveSubjectId(a.subjectId) : undefined,
        batchId: a.batchId ? await this.resolveBatchId(a.batchId) : undefined,
      })),
    );
    const highRiskRole = inv.roleKeys.some((k) => k === 'SUPER_ADMIN' || k === 'CONTENT_ADMIN' || k === 'ACADEMIC_HEAD');

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          kind: 'STAFF',
          status: 'ACTIVE',
          email: inv.email,
          emailVerified: true,
          phone: inv.phone,
          passwordHash,
          displayName: inv.fullName,
          orgId: inv.orgId ?? null,
          staffProfile: { create: { fullName: inv.fullName, workEmail: inv.email, invitedBy: inv.invitedBy } },
          roles: { create: roles.map((role) => ({ roleId: role.id, createdBy: inv.invitedBy })) },
        },
      });
      // Bind the user to their institution via an ORG-scope assignment (+ any
      // captured finer-grained assignments, all stamped with the org).
      const rows = assignments.map((a) => ({
        userId: created.id,
        scope: a.scope,
        orgId: inv.orgId ?? null,
        stateId: a.stateId ?? null,
        examId: a.examId ?? null,
        courseId: a.courseId ?? null,
        subjectId: a.subjectId ?? null,
        batchId: a.batchId ?? null,
        createdBy: inv.invitedBy,
      }));
      if (inv.orgId) rows.push({ userId: created.id, scope: 'ORG', orgId: inv.orgId, stateId: null, examId: null, courseId: null, subjectId: null, batchId: null, createdBy: inv.invitedBy });
      if (rows.length) await tx.staffAssignment.createMany({ data: rows });
      // The first accepted Head becomes the org's designated primary contact
      // (Organization.headUserId — used for billing/KYC contact fallback and
      // the admin org listing's display name). An org can have more than one
      // Academic Head; only fill this in if nobody holds it yet, so inviting
      // a co-Head doesn't silently reassign the primary contact away from
      // whoever's already there.
      if (inv.roleKeys.includes('ACADEMIC_HEAD') && inv.orgId) {
        await tx.organization.updateMany({ where: { id: inv.orgId, headUserId: null }, data: { headUserId: created.id } });
        // First-ever Head accepting starts this institution's one-time free
        // trial — real, capped access (20 students / 3 staff seats, via the
        // synthetic FREE_TRIAL plan) rather than TRIALING's "no access at
        // all". upsert with an empty update keeps this idempotent if a
        // co-Head accepts later and a subscription already exists (real or
        // already-trialed) — never clobber it.
        const trialPlan = await tx.subscriptionPlan.findUniqueOrThrow({ where: { code: 'FREE_TRIAL' } });
        const now = new Date();
        const trialEnd = new Date(now.getTime() + INSTITUTE_TRIAL_DAYS * 86_400_000);
        await tx.organizationSubscription.upsert({
          where: { orgId: inv.orgId },
          create: { orgId: inv.orgId, planId: trialPlan.id, billingCycle: 'MONTHLY', status: 'TRIAL', currentPeriodStart: now, currentPeriodEnd: trialEnd },
          update: {},
        });
      }
      await tx.staffInvitation.update({
        where: { id: inv.id },
        data: { status: 'ACCEPTED', acceptedUserId: created.id },
      });
      return created;
    });

    await this.audit.record({
      actorUserId: user.id,
      action: 'staff.invite.accept',
      targetType: 'User',
      targetId: user.id,
      result: 'SUCCESS',
      after: { roleKeys: inv.roleKeys, assignments: assignments.length },
    });
    await this.notifications.emit({
      userId: user.id,
      category: 'SECURITY',
      titleHi: 'RajyaRank में आपका स्वागत है',
      titleEn: 'Welcome to RajyaRank',
      bodyHi: 'आपका खाता सफलतापूर्वक सेट हो गया है।',
      bodyEn: 'Your account has been set up successfully.',
      email: (locale) => staffInviteAcceptedEmail(locale, inv.fullName, `${this.env.ADMIN_PUBLIC_URL}/admin/login`),
    });
    return { userId: user.id, mfaSetupRequired: highRiskRole };
  }

  /** Institute staff may only touch their own institute's invitations. One with
   *  no institute is for RajyaRank's own staff, so it is closed to them too. */
  private assertOwnInvitation(actor: Principal, inv: StaffInvitation | null) {
    if (inv && !actor.isSuperAdmin && inv.orgId !== actor.orgId) throw AppError.notFound('Invitation not found.');
  }

  async resend(actor: Principal, id: string) {
    const inv = await this.prisma.staffInvitation.findUnique({ where: { id } });
    this.assertOwnInvitation(actor, inv);
    // EXPIRED is resendable too — status only flips to EXPIRED lazily (when
    // someone opens a lapsed link via liveInvitationByToken), so a
    // never-visited stale invite is often still PENDING anyway. Either way,
    // regenerating the token is exactly what should happen for both.
    if (!inv || (inv.status !== 'PENDING' && inv.status !== 'EXPIRED')) throw AppError.notFound('Invitation not found.');
    const rawToken = randomToken();
    await this.prisma.staffInvitation.update({
      where: { id },
      data: {
        tokenHash: sha256(rawToken),
        status: 'PENDING',
        expiresAt: new Date(Date.now() + this.env.INVITATION_TTL_HOURS * 3_600_000),
      },
    });
    await this.sendInviteEmail(inv.email, inv.fullName, inv.roleKeys as RoleKey[], rawToken, true);
    await this.audit.record({ actorUserId: actor.userId, action: 'staff.invite.resend', targetType: 'StaffInvitation', targetId: id, result: 'SUCCESS' });
    return { id };
  }

  async revoke(actor: Principal, id: string) {
    const inv = await this.prisma.staffInvitation.findUnique({ where: { id } });
    this.assertOwnInvitation(actor, inv);
    if (!inv || inv.status !== 'PENDING') throw AppError.notFound('Invitation not found.');
    await this.prisma.staffInvitation.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date() } });
    const { subject, html } = staffInviteRevokedEmail('en', inv.fullName);
    await this.notifier.sendEmail({ to: inv.email, subject, html, locale: 'en' });
    await this.audit.record({ actorUserId: actor.userId, action: 'staff.invite.revoke', targetType: 'StaffInvitation', targetId: id, result: 'SUCCESS' });
    return { id };
  }

  private async liveInvitationByToken(token: string) {
    const inv = await this.prisma.staffInvitation.findUnique({ where: { tokenHash: sha256(token) } });
    if (!inv || inv.status === 'REVOKED' || inv.status === 'ACCEPTED') throw AppError.invitationInvalid();
    if (inv.status === 'EXPIRED' || inv.expiresAt.getTime() < Date.now()) {
      if (inv.status === 'PENDING') {
        await this.prisma.staffInvitation.update({ where: { id: inv.id }, data: { status: 'EXPIRED' } });
      }
      throw AppError.invitationExpired();
    }
    return inv;
  }

  private async sendInviteEmail(email: string, name: string, roleKeys: string[], rawToken: string, isResend: boolean) {
    const link = `${this.env.ADMIN_PUBLIC_URL}/invitations/${rawToken}`;
    const { subject, html } = isResend ? staffInviteResentEmail('en', name, roleKeys, link) : staffInvitedEmail('en', name, roleKeys, link);
    await this.notifier.sendEmail({ to: email, subject, html, locale: 'en' });
  }
}
