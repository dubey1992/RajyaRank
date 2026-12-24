import { Injectable } from '@nestjs/common';
import type { StudentProfile } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { BatchConsentResult, CorrectDateOfBirth, StudentConsentView } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { CONSENT_SELECT, consentState, hasWithdrawnConsent, isUnder18 } from '../student/parent-consent.util';
import { StudentsService } from './students.service';

/**
 * What staff can do about parent consent (SS-01): an Academic Head records
 * that the institute holds it; support withdraws it or corrects a date of
 * birth. The tutor reads the result on every message, so changes apply at once.
 */
@Injectable()
export class StudentConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly students: StudentsService,
  ) {}

  private headOrg(actor: Principal): string {
    if (!actor.orgId) throw AppError.permissionDenied('Only an institute can record this.');
    return actor.orgId;
  }

  /** The student as this staff member may see them, with a profile. */
  private async requireProfile(actor: Principal, userId: string): Promise<StudentProfile> {
    const student = await this.students.requireStudent(actor, userId);
    if (!student.studentProfile) throw AppError.conflict('This student hasn’t finished signing up yet.');
    return student.studentProfile;
  }

  async view(actor: Principal, userId: string): Promise<StudentConsentView> {
    const profile = await this.requireProfile(actor, userId);
    return {
      state: consentState(await this.prisma.studentProfile.findUnique({ where: { id: profile.id }, select: CONSENT_SELECT })),
      dateOfBirth: profile.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      isMinor: profile.isMinor,
    };
  }

  /** One student. Unlike a whole batch, this may follow an earlier withdrawal:
   *  the Head is asked to confirm for this student by name. */
  async recordForStudent(actor: Principal, userId: string): Promise<StudentConsentView> {
    const orgId = this.headOrg(actor);
    const profile = await this.requireProfile(actor, userId);
    const data = { recordedBy: actor.userId, recordedAt: new Date(), revokedAt: null };
    await this.prisma.instituteParentConsent.upsert({
      where: { studentId_orgId: { studentId: profile.id, orgId } },
      create: { studentId: profile.id, orgId, ...data },
      update: data,
    });
    await this.audit.record({ actorUserId: actor.userId, action: 'parent_consent.institute_recorded', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { orgId } });
    return this.view(actor, userId);
  }

  /** Who recording a whole batch would cover. Students whose age isn't known
   *  are included, because it may be asked for later. */
  private async sortBatch(orgId: string, batchId: string) {
    // A batch on a RajyaRank course has no institute of its own, so the check
    // that matters is on each student below.
    const batch = await this.prisma.batch.findFirst({ where: { id: batchId, deletedAt: null, OR: [{ orgId }, { orgId: null }] }, select: { id: true } });
    if (!batch) throw AppError.notFound('Batch not found.');
    const members = await this.prisma.batchMembership.findMany({
      where: { batchId, status: { in: ['ACTIVE', 'WAITLISTED'] }, student: { deletedAt: null } },
      select: { student: { select: { id: true, orgId: true, studentProfile: { select: { id: true, dateOfBirth: true, ...CONSENT_SELECT } } } } },
    });

    const result: BatchConsentResult = { recorded: 0, alreadyRecorded: 0, withdrawn: 0, adults: 0, otherInstitute: 0 };
    const chosen: { userId: string; profileId: string }[] = [];
    for (const { student } of members) {
      const p = student.studentProfile;
      if (student.orgId !== orgId || !p) result.otherInstitute++;
      else if (p.dateOfBirth && !p.isMinor) result.adults++;
      else if (p.instituteConsents.some((c) => c.orgId === orgId && !c.revokedAt)) result.alreadyRecorded++;
      else if (hasWithdrawnConsent(p)) result.withdrawn++;
      else chosen.push({ userId: student.id, profileId: p.id });
    }
    result.recorded = chosen.length;
    return { result, chosen };
  }

  async previewBatch(actor: Principal, batchId: string): Promise<BatchConsentResult> {
    return (await this.sortBatch(this.headOrg(actor), batchId)).result;
  }

  async recordForBatch(actor: Principal, batchId: string): Promise<BatchConsentResult> {
    const orgId = this.headOrg(actor);
    const { result, chosen } = await this.sortBatch(orgId, batchId);
    if (chosen.length) {
      // skipDuplicates: a withdrawal made since the read above must stand.
      const saved = await this.prisma.instituteParentConsent.createMany({ data: chosen.map((c) => ({ studentId: c.profileId, orgId, recordedBy: actor.userId })), skipDuplicates: true });
      result.recorded = saved.count;
      await this.audit.record({
        actorUserId: actor.userId,
        action: 'parent_consent.institute_recorded_batch',
        targetType: 'Batch',
        targetId: batchId,
        result: 'SUCCESS',
        after: { orgId, ...result, studentUserIds: chosen.map((c) => c.userId) },
      });
    }
    return result;
  }

  /** Stops every kind of consent for this student, whoever gave it. */
  async withdraw(actor: Principal, userId: string): Promise<StudentConsentView> {
    const profile = await this.requireProfile(actor, userId);
    const revokedAt = new Date();
    const [parent, institute] = await this.prisma.$transaction([
      this.prisma.parentConsent.updateMany({ where: { studentId: profile.id, revokedAt: null }, data: { revokedAt } }),
      this.prisma.instituteParentConsent.updateMany({ where: { studentId: profile.id, revokedAt: null }, data: { revokedAt } }),
    ]);
    if (!parent.count && !institute.count) throw AppError.conflict('There is no consent on record to withdraw.');
    await this.audit.record({ actorUserId: actor.userId, action: 'parent_consent.withdrawn', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { parent: parent.count > 0, institute: institute.count > 0 } });
    return this.view(actor, userId);
  }

  async correctDateOfBirth(actor: Principal, userId: string, dto: CorrectDateOfBirth): Promise<StudentConsentView> {
    const profile = await this.requireProfile(actor, userId);
    const dateOfBirth = new Date(dto.dateOfBirth);
    const isMinor = isUnder18(dateOfBirth);
    await this.prisma.studentProfile.update({ where: { id: profile.id }, data: { dateOfBirth, isMinor } });
    // The dates themselves stay out of the log. Whether consent is needed is
    // what matters later.
    await this.audit.record({
      actorUserId: actor.userId,
      action: 'student.date_of_birth_corrected',
      targetType: 'User',
      targetId: userId,
      result: 'SUCCESS',
      before: { under18: profile.isMinor },
      after: { under18: isMinor, reason: dto.reason },
    });
    return this.view(actor, userId);
  }
}
