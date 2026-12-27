import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { examTitle, type Board, type ClassLevel, type StudentStart, type StudentStartView } from '@rajyarank/contracts';
import { sameExam } from '../catalogue/exam-match';
import { NOT_SCHOOL_EXAM } from '../catalogue/school-courses';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { assertBirthDateAllowed, isUnder18 } from '../student/parent-consent.util';
import { StudyPlanService } from '../student/study-plan.service';
import { SelfLearningService } from './self-learning.service';

const PROFILE = {
  include: { targetExam: { include: { examBody: true, courses: { where: { classLevel: { not: null } }, take: 1, select: { id: true } } } } },
} as const;

/** The start screen (OL-02): what a student wants to do, and the same answers
 *  changed later. Nothing here needs RajyaRank to have content. */
@Injectable()
export class StudentStartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studyPlan: StudyPlanService,
    private readonly selfLearning: SelfLearningService,
    private readonly features: FeatureFlagsService,
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  async get(p: Principal): Promise<StudentStartView> {
    const userId = this.studentId(p);
    const [profile, path] = await Promise.all([
      this.prisma.studentProfile.findUnique({ where: { userId }, ...PROFILE }),
      this.prisma.learningPathTopic.findFirst({ where: { studentId: userId }, select: { id: true } }),
    ]);
    const level = Number(profile?.classLevel);
    const ready = level ? (await this.selfLearning.examOptions()).find((o) => o.classLevel === level && o.ready) : undefined;
    const target = profile?.targetExam && !profile.targetExam.courses.length ? profile.targetExam : null;
    const own = profile?.customExamName;
    const full = !!target && (await this.features.isOn('any_exam', p));
    return {
      onboarded: !!profile?.onboardedAt,
      dateOfBirth: profile?.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      classLevel: (profile?.classLevel as ClassLevel | null) ?? null,
      board: (profile?.board as Board | null) ?? null,
      stateId: profile?.stateId ?? null,
      collegeCourse: profile?.collegeCourse ?? null,
      exam: target ? { id: target.id, nameHi: full ? examTitle(target, true) : target.nameHi, nameEn: full ? examTitle(target, false) : target.nameEn } : own ? { id: null, nameHi: own, nameEn: own } : null,
      placementExamId: ready?.examId ?? null,
      hasPath: !!path,
    };
  }

  async save(p: Principal, dto: StudentStart): Promise<StudentStartView> {
    const userId = this.studentId(p);
    const dateOfBirth = new Date(dto.dateOfBirth);
    await assertBirthDateAllowed(this.prisma, userId, dateOfBirth, dto.locale);
    const now = await this.prisma.studentProfile.findUnique({ where: { userId }, ...PROFILE });
    if (!now) throw AppError.notFound('Student profile not found.');

    const goal = dto.path === 'school' ? await this.schoolGoal(now, dto) : dto.path === 'exam' ? await this.examGoal(p, now, dto) : {};
    await this.prisma.$transaction([
      this.prisma.studentProfile.update({
        where: { userId },
        data: { ...goal, dateOfBirth, isMinor: isUnder18(dateOfBirth), onboardedAt: now.onboardedAt ?? new Date() },
      }),
      ...(dto.locale ? [this.prisma.user.update({ where: { id: userId }, data: { locale: dto.locale } })] : []),
    ]);
    // A new student's first plan is made when they open it.
    if (now.onboardedAt && dto.path !== 'doubt') await this.studyPlan.generate(userId);
    return this.get(p);
  }

  private async examGoal(p: Principal, now: { targetExamId: string | null; customExamName: string | null }, dto: Extract<StudentStart, { path: 'exam' }>) {
    if (dto.targetExamId && !(await this.prisma.exam.findFirst({ where: { id: dto.targetExamId, ...NOT_SCHOOL_EXAM }, select: { id: true } }))) {
      throw AppError.notFound('Select a valid exam.');
    }
    const anyExam = await this.features.isOn('any_exam', p);
    // Typed, but RajyaRank has it: its syllabus and notices are then linked.
    const typed = anyExam && !dto.targetExamId ? await sameExam(this.prisma, dto.customExamName!, p.orgId && p.orgId !== p.suspendedOrgId ? p.orgId : null) : null;
    const targetExamId = dto.targetExamId ?? typed?.id ?? null;
    const customExamName = targetExamId ? null : dto.customExamName!;
    const changed = targetExamId !== now.targetExamId || customExamName !== now.customExamName;
    return {
      targetExamId,
      customExamName,
      learningGoal: 'EXAM_PREP' as const,
      // The old date was for the old exam.
      ...(anyExam && changed ? { targetDate: null } : {}),
    };
  }

  /** The class sits beside an exam goal, so a Class 8 student can also have
   *  UPSC in mind. RajyaRank's own class is attached only where there is one,
   *  and it is a CBSE class. */
  private async schoolGoal(now: { targetExamId: string | null; customExamName: string | null; targetExam: { courses: unknown[] } | null }, dto: Extract<StudentStart, { path: 'school' }>) {
    const college = dto.classLevel === 'COLLEGE';
    const saved = {
      classLevel: dto.classLevel,
      board: college ? null : (dto.board ?? 'CBSE'),
      collegeCourse: college ? dto.collegeCourse || null : null,
      ...(dto.board === 'STATE' && dto.stateId ? { stateId: dto.stateId } : {}),
    };
    if (now.customExamName || (now.targetExam && !now.targetExam.courses.length)) return saved;
    const level = Number(dto.classLevel);
    const course = level ? await this.prisma.course.findFirst({ where: { classLevel: level, status: 'ACTIVE', deletedAt: null }, select: { examId: true } }) : null;
    if (course && course.examId === now.targetExamId) return saved; // keeps a finished placement test
    // The placement test sets SELF_LEARNING. Until then the study plan has to
    // use the student's own topics, which that goal ignores.
    return { ...saved, targetExamId: course && saved.board === 'CBSE' ? course.examId : null, learningGoal: null };
  }
}
