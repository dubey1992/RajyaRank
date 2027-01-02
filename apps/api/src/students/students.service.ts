import { Inject, Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import type { Principal } from '@rajyarank/auth';
import type { EnrollStudent, IndependentStudentListItem, StudentListItem } from '@rajyarank/contracts';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../authz/authorization.service';
import { SessionService } from '../auth/session.service';
import { NotifierService } from '../notifications/notifier.service';
import { NotificationService } from '../notifications/notification.service';
import { studentAccountStatusChangedEmail, studentForcedPasswordResetEmail } from '../notifications/email-templates/auth';
import { institutionJoinedEmail } from '../notifications/email-templates/engagement';
import { AppError } from '../common/errors/app-error';
import { consentState } from '../student/parent-consent.util';
import { SignUpApprovalService } from '../sign-up-approval/sign-up-approval.service';
import { assertCanAddStudent } from '../common/assert-student-seat.util';

/**
 * Institution-scoped student roster. An Institution Head enrolls students
 * into their org with email+password login set up directly (no self-serve
 * step for the student). Super Admin sees all students.
 */
@Injectable()
export class StudentsService {
  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authz: AuthorizationService,
    private readonly sessions: SessionService,
    private readonly notifier: NotifierService,
    private readonly notifications: NotificationService,
    private readonly approvals: SignUpApprovalService,
  ) {}

  private orgScoped(actor: Principal): boolean {
    return !actor.isSuperAdmin && !!actor.orgId;
  }

  async list(actor: Principal, search?: string): Promise<StudentListItem[]> {
    const students = await this.prisma.user.findMany({
      where: {
        kind: 'STUDENT',
        deletedAt: null,
        ...(this.orgScoped(actor) ? { orgId: actor.orgId } : {}),
        ...(search
          ? { OR: [{ phone: { contains: search } }, { displayName: { contains: search, mode: 'insensitive' } }] }
          : {}),
      },
      include: { studentProfile: { include: { parentConsent: true, instituteConsents: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return students.map((u) => ({
      id: u.id,
      fullName: u.studentProfile?.fullName ?? u.displayName ?? '',
      phone: u.phone ?? '',
      email: u.email,
      status: u.status,
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      consent: consentState(u.studentProfile && { ...u.studentProfile, user: { orgId: u.orgId } }),
    }));
  }

  /**
   * Platform-wide oversight list, not an institution roster: every student
   * who signed up directly (Create new account) and has never joined an
   * institute via an access code — orgId IS NULL. Gated on support.manage,
   * not user.manage, so it stays reachable to Super Admin (who deliberately
   * lacks user.manage) without handing them the org-scoped roster's
   * enroll/disable/reset actions. See customer-lookup for the same pattern
   * applied to a single-student deep-dive instead of a browsable list.
   *
   * Also explicitly Super-Admin-only, even though Support Agent and Academic
   * Head both hold support.manage too — this list is platform oversight
   * tooling for Super Admin specifically, not a general support feature.
   */
  async listIndependent(actor: Principal, search?: string, from?: string, to?: string): Promise<IndependentStudentListItem[]> {
    if (!actor.isSuperAdmin) throw AppError.permissionDenied('Super Admin only.');

    const createdAt: { gte?: Date; lte?: Date } = {};
    if (from) createdAt.gte = new Date(`${from}T00:00:00.000Z`);
    if (to) createdAt.lte = new Date(`${to}T23:59:59.999Z`);

    const students = await this.prisma.user.findMany({
      where: {
        kind: 'STUDENT',
        deletedAt: null,
        orgId: null,
        ...(Object.keys(createdAt).length ? { createdAt } : {}),
        ...(search
          ? {
              OR: [
                { phone: { contains: search } },
                { email: { contains: search, mode: 'insensitive' } },
                { displayName: { contains: search, mode: 'insensitive' } },
                { studentProfile: { fullName: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: { studentProfile: true, referredByOrg: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return students.map((u) => ({
      id: u.id,
      fullName: u.studentProfile?.fullName ?? u.displayName ?? '',
      phone: u.phone ?? '',
      email: u.email,
      status: u.status,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      referredByOrgName: u.referredByOrg?.name ?? null,
    }));
  }

  /** Super Admin manually links an independent student to an institute —
   *  the same effect as the student themselves entering an access code (see
   *  StudentService.joinInstitution), for a student who signed up directly
   *  and never did it on their own. Same gate as listIndependent(): Super
   *  Admin only, this is oversight over students no institute owns yet. */
  async linkToInstitution(actor: Principal, studentId: string, accessCode: string) {
    if (!actor.isSuperAdmin) throw AppError.permissionDenied('Super Admin only.');

    const org = await this.prisma.organization.findFirst({ where: { accessCode, status: 'ACTIVE' } });
    if (!org) throw AppError.notFound('Invalid institution code.');

    const student = await this.prisma.user.findFirst({ where: { id: studentId, kind: 'STUDENT', deletedAt: null } });
    if (!student) throw AppError.notFound('Student not found.');
    if (student.orgId === org.id) return { orgId: org.id, orgName: org.name }; // idempotent re-submit
    if (student.orgId && student.orgId !== org.id) {
      throw AppError.conflict('This student already belongs to another institution. They (or the institution) must leave it first.');
    }

    // Only reached when this actually grows the org's roster — the
    // idempotent re-submit case above already returned. Same seat-limit gate
    // as StudentsService.enroll()/StudentService.joinInstitution(), so this
    // administrative path can't be used to route around a trial's cap.
    await assertCanAddStudent(this.prisma, org.id);

    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: studentId }, data: { orgId: org.id } }),
      this.prisma.orgMembershipEvent.create({ data: { userId: studentId, orgId: org.id, action: 'JOINED', method: 'ACCESS_CODE' } }),
    ]);
    await this.approvals.settle(actor, studentId, 'ADMIN');
    await this.authz.invalidate(studentId);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'student.institution_link',
      targetType: 'Organization',
      targetId: org.id,
      result: 'SUCCESS',
      after: { studentId },
    });
    await this.notifications.emit({
      userId: studentId,
      category: 'COURSE_ACCESS',
      titleHi: `आप अब ${org.name} के सदस्य हैं`,
      titleEn: `You're now a member of ${org.name}`,
      bodyHi: 'आपके संस्थान के कोर्स व मूल्य अब स्वतः लागू होंगे।',
      bodyEn: "Your institute's courses and pricing now apply automatically.",
      email: (locale) => institutionJoinedEmail(locale, org.name),
    });
    return { orgId: org.id, orgName: org.name };
  }

  async enroll(actor: Principal, dto: EnrollStudent): Promise<StudentListItem> {
    const orgId = actor.orgId ?? null;
    if (!actor.isSuperAdmin && !orgId) throw AppError.permissionDenied('You are not attached to an institution.');

    const existing = await this.prisma.user.findFirst({
      where: { kind: 'STUDENT', phone: dto.phone },
      include: { studentProfile: true },
    });
    if (existing && existing.orgId && existing.orgId !== orgId) {
      throw AppError.conflict('This student is already enrolled in another institution.');
    }

    // Only enforce the seat limit when this actually grows the org's roster —
    // re-saving a student already enrolled here doesn't consume a new seat.
    // (A Head with no active subscription never reaches this method at all —
    // the policy engine already blocks user.manage entirely — but re-checking
    // here means the limit still holds even if that ever changes.)
    const consumesNewSeat = orgId && (!existing || !existing.orgId);
    if (consumesNewSeat) {
      await assertCanAddStudent(this.prisma, orgId);
    }

    // Guard against silently renaming a different real person who happens to
    // share this phone number — only treat it as "the same student" (and
    // proceed to update them) when the name matches or none was set yet.
    const existingName = existing?.studentProfile?.fullName ?? existing?.displayName ?? null;
    if (existing && existingName && existingName.trim().toLowerCase() !== dto.fullName.trim().toLowerCase()) {
      throw AppError.conflict(
        `This mobile number is already registered to a different student ("${existingName}"). Please double-check the number.`,
      );
    }

    const email = dto.email.toLowerCase();
    const emailTaken = await this.prisma.user.findFirst({
      where: { kind: 'STUDENT', email, deletedAt: null, id: existing ? { not: existing.id } : undefined },
    });
    if (emailTaken) throw AppError.conflict('A student account with this email already exists.');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    const wasUnaffiliatedReattach = !!existing && !existing.orgId;
    const studentRole = await this.prisma.role.findUniqueOrThrow({ where: { key: 'STUDENT' } });
    // Head-enrolled students skip the generic self-serve onboarding form (state
    // / target exam / qualification / daily minutes) — their institution has
    // already vouched for them, same trust rationale as emailVerified below.
    // Without this they'd land on /onboarding right after their first login
    // (looking like login silently failed) instead of their dashboard; they
    // can still set study goals later from Account Settings.
    const user = existing
      ? await this.prisma.user.update({
          where: { id: existing.id },
          data: {
            orgId,
            displayName: existing.displayName ?? dto.fullName,
            studentProfile: {
              upsert: {
                create: { fullName: dto.fullName, onboardedAt: new Date() },
                update: { fullName: dto.fullName, onboardedAt: new Date() },
              },
            },
            // Head-attested — same trust rationale as staff invite-accept setting emailVerified: true.
            email,
            emailVerified: true,
            passwordHash,
          },
          include: { studentProfile: true },
        })
      : await this.prisma.user.create({
          data: {
            kind: 'STUDENT',
            status: 'ACTIVE',
            phone: dto.phone,
            orgId,
            displayName: dto.fullName,
            studentProfile: { create: { fullName: dto.fullName, onboardedAt: new Date() } },
            roles: { create: { roleId: studentRole.id } },
            email,
            emailVerified: true,
            passwordHash,
          },
          include: { studentProfile: true },
        });

    // The institute vouches for a student who was waiting for approval. Not the
    // demo institute: anyone trying the demo could let students in.
    if (existing && (actor.isSuperAdmin || !(await this.prisma.organization.count({ where: { id: orgId!, isDemo: true } })))) {
      await this.approvals.settle(actor, user.id, actor.isSuperAdmin ? 'ADMIN' : 'INSTITUTE');
    }

    // Every other path that changes User.orgId (joinInstitution/
    // leaveInstitution, patchStatus) invalidates the cached Principal
    // afterward — this one didn't. Without it, a student re-attached here
    // from being unaffiliated (wasUnaffiliatedReattach) keeps resolving
    // requests against their stale pre-enrollment orgId for up to the 300s
    // Redis TTL (authorization.service.ts), so anything they do in that
    // window — e.g. submitting a doubt, which snapshots orgId once at
    // creation and never re-derives it — gets permanently mis-scoped.
    await this.authz.invalidate(user.id);

    await this.audit.record({
      actorUserId: actor.userId,
      action: 'student.enroll',
      targetType: 'User',
      targetId: user.id,
      result: 'SUCCESS',
      after: { orgId, loginMethod: 'email_password', reattachedExistingAccount: wasUnaffiliatedReattach },
    });
    return {
      id: user.id,
      fullName: user.studentProfile?.fullName ?? dto.fullName,
      phone: user.phone ?? dto.phone,
      email: user.email,
      status: user.status,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      reattached: wasUnaffiliatedReattach,
    };
  }

  /** Edits a student's name only — deliberately NOT email/phone (login
   *  credentials, out of scope here). studentProfile is upserted since,
   *  unlike StaffProfile, it's not guaranteed to exist for every student row
   *  (see the `u.studentProfile?.fullName ?? u.displayName` fallback used
   *  throughout this file) — same upsert this service's own enroll() already
   *  uses for the identical reason. */
  async updateStudent(actor: Principal, id: string, fullName: string) {
    const student = await this.requireStudent(actor, id);
    await this.prisma.user.update({
      where: { id },
      data: {
        displayName: fullName,
        studentProfile: { upsert: { create: { fullName, onboardedAt: new Date() }, update: { fullName } } },
      },
    });
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'student.profile_update',
      targetType: 'User',
      targetId: id,
      result: 'SUCCESS',
      before: { fullName: student.studentProfile?.fullName ?? student.displayName },
      after: { fullName },
    });
    return { id, fullName };
  }

  async patchStatus(actor: Principal, id: string, status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED', reason?: string) {
    const student = await this.requireStudent(actor, id);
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
        email: (locale) => studentAccountStatusChangedEmail(locale, status),
      });
    }
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'student.status_change',
      targetType: 'User',
      targetId: id,
      result: 'SUCCESS',
      before: { status: student.status },
      after: { status, reason: reason ?? null },
    });
    return { id, status };
  }

  async forcePasswordReset(actor: Principal, id: string) {
    const student = await this.requireStudent(actor, id);
    if (!student.email) throw AppError.conflict('This student has no email & password login set up.');
    await this.sessions.revokeAll(id);
    const { subject, html } = studentForcedPasswordResetEmail('en', `${this.env.WEB_PUBLIC_URL}/en/forgot-password`);
    await this.notifier.sendEmail({ to: student.email, subject, html, locale: 'en' });
    await this.audit.record({ actorUserId: actor.userId, action: 'student.force_password_reset', targetType: 'User', targetId: id, result: 'SUCCESS' });
    return { id };
  }

  async revokeSessions(actor: Principal, id: string) {
    await this.requireStudent(actor, id);
    await this.sessions.revokeAll(id);
    await this.authz.invalidate(id);
    await this.audit.record({ actorUserId: actor.userId, action: 'student.revoke_sessions', targetType: 'User', targetId: id, result: 'SUCCESS' });
    return { id };
  }

  /** Fulfils a student's account-deletion request (see the ACCOUNT_DELETION
   *  support-ticket category — students request this themselves; staff
   *  verify and action it here, matching the "delete from your profile
   *  page, or via Contact" process promised in the public privacy policy).
   *  Scrubs identifying PII and revokes access, but deliberately does NOT
   *  touch orders/entitlements/payment records — the same policy explicitly
   *  retains those "as required for legal/accounting purposes". `deletedAt`
   *  follows the same soft-delete convention already used elsewhere in this
   *  schema (e.g. SavedPaymentMethod), so every `deletedAt: null` read guard
   *  already in place (requireStudent above included) excludes this row
   *  without any further code changes. */
  async deleteAccount(actor: Principal, id: string, reason?: string) {
    const student = await this.requireStudent(actor, id);
    await this.sessions.revokeAll(id);
    await this.prisma.user.update({
      where: { id },
      data: {
        status: 'DISABLED',
        deletedAt: new Date(),
        email: null,
        phone: null,
        emailVerified: false,
        phoneVerified: false,
        passwordHash: null,
        displayName: 'Deleted user',
      },
    });
    await this.prisma.studentProfile.updateMany({ where: { userId: id }, data: { signInEmail: null } });
    await this.prisma.studentSignUpApproval.updateMany({ where: { userId: id }, data: { contactPhone: null, note: null } });
    await this.prisma.studentFamilyMember.updateMany({ where: { userId: id, removedAt: null }, data: { removedAt: new Date(), removedBy: 'ACCOUNT_DELETED' } });
    await this.authz.invalidate(id);
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'student.account_deleted',
      targetType: 'User',
      targetId: id,
      result: 'SUCCESS',
      before: { email: student.email, phone: student.phone },
      after: { reason: reason ?? null },
    });
    return { id };
  }

  /** Not private: also reused by CustomerLookupService for the same
   *  org-scoped ownership check before assembling a customer's full detail
   *  view. */
  async requireStudent(actor: Principal, id: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        id,
        kind: 'STUDENT',
        deletedAt: null,
        ...(this.orgScoped(actor) ? { orgId: actor.orgId } : {}),
      },
      include: { studentProfile: true },
    });
    if (!user) throw AppError.notFound('Student not found.');
    return user;
  }
}
