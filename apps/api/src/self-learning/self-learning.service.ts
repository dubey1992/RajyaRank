import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type {
  LearningPathTopicView,
  PlacementQuestionView,
  PlacementResultView,
  PlacementStartResponse,
  SelfLearningExamOption,
  SelfLearningGoalsView,
  SelfLearningOnboarding,
  SelfLearningReadinessView,
  SubmitPlacement,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/errors/app-error';
import { lacksParentConsent } from '../student/parent-consent.util';
import { isResponseCorrect } from '../question-bank/answer-shape';
import { StudyPlanService } from '../student/study-plan.service';

const PLACEMENT_DURATION_MINUTES = 15;
const MAX_PLACEMENT_QUESTIONS = 20;
const QUESTIONS_PER_TOPIC = 2;
const CLASS_LEVELS_BELOW_TARGET = 2;

// SL-02 "ready for students" rule: every topic in the class needs at least
// this many published placement questions, and the class needs at least
// this many in total.
const MIN_PUBLISHED_PER_TOPIC = 2;
const MIN_PUBLISHED_PER_CLASS = 20;

/**
 * Self-learning (Phase 10): school-track onboarding, the adaptive placement
 * battery, and the personal topic path it produces. Deliberately separate
 * from StudentService/StudyPlanService's existing job-exam onboarding and
 * weak-topic logic (see selfLearningOnboardingSchema's own doc comment) —
 * the two tracks only share the StudyPlan/PlanItem tables at the very end,
 * via StudyPlanService.generate()'s learningGoal branch.
 *
 * Production-content note: the placement battery and path only ever surface
 * PUBLISHED QuestionVersions/Topics that went through the existing content
 * review pipeline — this service authors none of that itself. Today that
 * catalog is a small, clearly-labelled sample (see prisma/seed.ts's
 * self-learning section) for exercising this mechanism end-to-end, not the
 * ~5,000-question Maths Classes 3-8 catalog the plan calls for — that needs
 * real teacher authorship/review before it ships.
 */
@Injectable()
export class SelfLearningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly studyPlan: StudyPlanService,
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  private async requireSelfLearningProfile(studentUserId: string) {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId: studentUserId } });
    if (!profile) throw AppError.notFound('Complete onboarding first.');
    if (profile.learningGoal !== 'SELF_LEARNING' || !profile.targetExamId) {
      throw AppError.conflict('Complete self-learning onboarding first.');
    }
    return profile;
  }

  /** Blocks placement/path access for an unverified minor — the gate the
   *  Phase 9 ParentConsent doc comment deferred to "once there's a
   *  minor-facing feature to gate." Nothing here changes onboarding itself:
   *  a minor can still set their goal/class, they just can't start learning
   *  until a parent verifies. */
  private async requireConsentIfMinor(studentUserId: string): Promise<void> {
    if (!(await lacksParentConsent(this.prisma, studentUserId))) return;
    throw AppError.parentConsentRequired(await this.prefersHindi(studentUserId));
  }

  private async prefersHindi(userId: string): Promise<boolean> {
    return (await this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }))?.locale === 'hi';
  }

  /** Published-question count per topic for every school-track course, keyed
   *  by courseId — the shared lookup behind both examOptions()'s `ready` flag
   *  and adminReadiness()'s per-topic breakdown (SL-02). */
  private async topicReadinessByCourse(courseIds: string[]) {
    const topics = courseIds.length
      ? await this.prisma.topic.findMany({
          where: { deletedAt: null, chapter: { subject: { courseId: { in: courseIds } } } },
          orderBy: { sequence: 'asc' },
          select: { id: true, nameHi: true, nameEn: true, chapter: { select: { subject: { select: { courseId: true } } } } },
        })
      : [];
    const topicIds = topics.map((t) => t.id);
    const counts = topicIds.length
      ? await this.prisma.question.groupBy({
          by: ['topicId'],
          where: { topicId: { in: topicIds }, currentVersion: { status: 'PUBLISHED' } },
          _count: { topicId: true },
        })
      : [];
    const countByTopic = new Map(counts.map((c) => [c.topicId, c._count.topicId]));

    const byCourse = new Map<string, SelfLearningReadinessView['topics']>();
    for (const t of topics) {
      const courseId = t.chapter.subject.courseId;
      const arr = byCourse.get(courseId) ?? [];
      arr.push({ id: t.id, nameHi: t.nameHi, nameEn: t.nameEn, publishedCount: countByTopic.get(t.id) ?? 0 });
      byCourse.set(courseId, arr);
    }
    return byCourse;
  }

  private isReady(topics: SelfLearningReadinessView['topics']): boolean {
    if (!topics.length) return false;
    const total = topics.reduce((sum, t) => sum + t.publishedCount, 0);
    return topics.every((t) => t.publishedCount >= MIN_PUBLISHED_PER_TOPIC) && total >= MIN_PUBLISHED_PER_CLASS;
  }

  private async schoolCourses() {
    return this.prisma.course.findMany({
      where: { classLevel: { not: null }, status: 'ACTIVE', deletedAt: null },
      distinct: ['examId'],
      orderBy: { classLevel: 'asc' },
      select: { id: true, classLevel: true, exam: { select: { id: true, nameHi: true, nameEn: true } } },
    });
  }

  async examOptions(): Promise<SelfLearningExamOption[]> {
    const courses = await this.schoolCourses();
    const topicsByCourse = await this.topicReadinessByCourse(courses.map((c) => c.id));
    return courses.map((c) => ({
      examId: c.exam.id,
      classLevel: c.classLevel!,
      nameHi: c.exam.nameHi,
      nameEn: c.exam.nameEn,
      ready: this.isReady(topicsByCourse.get(c.id) ?? []),
    }));
  }

  /** Super Admin / Content Admin view (SL-02): how many published placement
   *  questions each school-class topic has, and whether the class is ready
   *  for students to pick on the start screen. */
  async adminReadiness(): Promise<SelfLearningReadinessView[]> {
    const courses = await this.schoolCourses();
    const topicsByCourse = await this.topicReadinessByCourse(courses.map((c) => c.id));
    return courses.map((c) => {
      const topics = topicsByCourse.get(c.id) ?? [];
      return {
        examId: c.exam.id,
        classLevel: c.classLevel!,
        nameHi: c.exam.nameHi,
        nameEn: c.exam.nameEn,
        totalPublished: topics.reduce((sum, t) => sum + t.publishedCount, 0),
        ready: this.isReady(topics),
        topics,
      };
    });
  }

  async goals(p: Principal): Promise<SelfLearningGoalsView> {
    const userId = this.studentId(p);
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      include: { targetExam: { include: { courses: { where: { classLevel: { not: null } }, take: 1 } } } },
    });
    return {
      learningGoal: profile?.learningGoal === 'SELF_LEARNING' ? 'SELF_LEARNING' : null,
      isMinor: profile?.isMinor ?? false,
      dateOfBirth: profile?.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      targetExamId: profile?.targetExamId ?? null,
      targetExamNameHi: profile?.targetExam?.nameHi ?? null,
      targetExamNameEn: profile?.targetExam?.nameEn ?? null,
      classLevel: profile?.targetExam?.courses[0]?.classLevel ?? null,
    };
  }

  async onboard(p: Principal, dto: SelfLearningOnboarding): Promise<{ onboarded: true }> {
    const userId = this.studentId(p);
    const exam = await this.prisma.exam.findUnique({ where: { id: dto.targetExamId }, include: { courses: { where: { classLevel: { not: null } }, take: 1 } } });
    if (!exam || !exam.courses.length) throw AppError.notFound('Select a valid class.');

    const dob = new Date(dto.dateOfBirth);
    const ageMs = Date.now() - dob.getTime();
    const isMinor = ageMs / (365.25 * 24 * 60 * 60 * 1000) < 18;

    // A child can't drop the consent rule by typing an adult's birth date. The
    // same date still works once they really turn 18.
    const current = await this.prisma.studentProfile.findUnique({ where: { userId }, select: { isMinor: true, dateOfBirth: true } });
    if (current?.isMinor && !isMinor && current.dateOfBirth?.getTime() !== dob.getTime()) {
      const hi = dto.locale ? dto.locale === 'hi' : await this.prefersHindi(userId);
      throw AppError.conflict(
        hi
          ? 'यह खाता 18 साल से कम उम्र के छात्र का है, इसलिए यह जन्मतिथि नहीं बदली जा सकती। गलती हुई हो तो सहायता टीम से संपर्क करें।'
          : 'This account belongs to a student under 18, so it can’t be changed to this date of birth. If it was a mistake, contact support.',
      );
    }

    const allIndia = await this.prisma.state.findUnique({ where: { code: 'ALL_INDIA' } });
    if (!allIndia) throw AppError.conflict('Reference data not seeded.');

    await this.prisma.$transaction([
      this.prisma.studentProfile.update({
        where: { userId },
        data: {
          dateOfBirth: dob,
          isMinor,
          learningGoal: 'SELF_LEARNING',
          targetExamId: dto.targetExamId,
          customExamName: null,
          stateId: allIndia.id,
          onboardedAt: new Date(),
        },
      }),
      ...(dto.locale ? [this.prisma.user.update({ where: { id: userId }, data: { locale: dto.locale } })] : []),
    ]);
    return { onboarded: true };
  }

  /** Selects a fixed diagnostic battery spanning each self-learning strand
   *  from (target class - 2) up to the target class, at most
   *  MAX_PLACEMENT_QUESTIONS total — not item-level-adaptive (no live
   *  difficulty re-selection mid-attempt), scored as a whole on submit. See
   *  PlacementAttempt's own doc comment for why this isn't the Test/Attempt
   *  engine. Idempotent: calling this again while an attempt is still
   *  IN_PROGRESS and unexpired returns that same attempt rather than
   *  minting a second one. */
  async startPlacement(p: Principal): Promise<PlacementStartResponse> {
    const userId = this.studentId(p);
    const profile = await this.requireSelfLearningProfile(userId);
    await this.requireConsentIfMinor(userId);

    const existing = await this.prisma.placementAttempt.findFirst({
      where: { studentId: userId, examId: profile.targetExamId!, status: 'IN_PROGRESS', expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });

    const targetCourse = await this.prisma.course.findFirst({
      where: { examId: profile.targetExamId!, classLevel: { not: null } },
      select: { classLevel: true },
    });
    if (!targetCourse?.classLevel) throw AppError.conflict('This class has no self-learning content yet.');

    const minLevel = Math.max(1, targetCourse.classLevel - CLASS_LEVELS_BELOW_TARGET);
    const topics = await this.prisma.topic.findMany({
      where: {
        strand: { not: null },
        deletedAt: null,
        chapter: { subject: { course: { classLevel: { gte: minLevel, lte: targetCourse.classLevel }, state: { code: 'ALL_INDIA' } } } },
      },
      include: { chapter: { include: { subject: { include: { course: true } } } } },
      orderBy: [{ chapter: { subject: { course: { classLevel: 'asc' } } } }, { sequence: 'asc' }],
    });

    const questions: { questionVersionId: string; type: string; textHi: string | null; textEn: string | null; options: unknown }[] = [];
    for (const topic of topics) {
      if (questions.length >= MAX_PLACEMENT_QUESTIONS) break;
      const published = await this.prisma.question.findMany({
        where: { topicId: topic.id, currentVersion: { status: 'PUBLISHED' } },
        include: { currentVersion: true },
        take: QUESTIONS_PER_TOPIC,
      });
      for (const q of published) {
        if (!q.currentVersion || questions.length >= MAX_PLACEMENT_QUESTIONS) break;
        questions.push({
          questionVersionId: q.currentVersion.id,
          type: q.currentVersion.type,
          textHi: q.currentVersion.textHi,
          textEn: q.currentVersion.textEn,
          options: q.currentVersion.options,
        });
      }
    }
    if (!questions.length) throw AppError.conflict('No placement questions are available yet for this class.');

    const attempt =
      existing ??
      (await this.prisma.placementAttempt.create({
        data: {
          studentId: userId,
          examId: profile.targetExamId!,
          expiresAt: new Date(Date.now() + PLACEMENT_DURATION_MINUTES * 60_000),
        },
      }));

    return {
      placementAttemptId: attempt.id,
      expiresAt: attempt.expiresAt.toISOString(),
      questions: questions.slice(0, MAX_PLACEMENT_QUESTIONS) as PlacementQuestionView[],
    };
  }

  async submitPlacement(p: Principal, placementAttemptId: string, dto: SubmitPlacement): Promise<PlacementResultView> {
    const userId = this.studentId(p);
    const profile = await this.requireSelfLearningProfile(userId);
    const attempt = await this.prisma.placementAttempt.findUnique({ where: { id: placementAttemptId } });
    if (!attempt || attempt.studentId !== userId) throw AppError.notFound('Placement attempt not found.');
    if (attempt.status !== 'IN_PROGRESS') throw AppError.conflict('This placement test was already submitted.');
    if (attempt.expiresAt.getTime() < Date.now()) throw AppError.conflict('This placement test has expired. Start a new one.');

    const qvIds = dto.answers.map((a) => a.questionVersionId);
    const qvs = await this.prisma.questionVersion.findMany({
      where: { id: { in: qvIds } },
      include: { question: { select: { topicId: true } } },
    });
    const qvById = new Map(qvs.map((q) => [q.id, q]));

    // Question.topicId is a plain scalar (no declared relation — matches
    // Question's existing no-FK convention for chapterId/examId), so the
    // owning Topic/Chapter/Subject/Course chain is resolved with a separate
    // query, same pattern as StudyPlanService.weakTopicsForStudent().
    const topicIds = [...new Set(qvs.map((q) => q.question.topicId).filter((id): id is string => !!id))];
    const topics = topicIds.length
      ? await this.prisma.topic.findMany({
          where: { id: { in: topicIds } },
          include: { chapter: { include: { subject: { include: { course: true } } } } },
        })
      : [];
    const topicById = new Map(topics.map((t) => [t.id, t]));

    const targetCourse = await this.prisma.course.findFirst({ where: { examId: profile.targetExamId!, classLevel: { not: null } }, select: { classLevel: true } });
    const targetLevel = targetCourse?.classLevel ?? null;

    // Per-strand: the highest class level the student answered correctly.
    const masteredLevelByStrand = new Map<string, number>();
    const testedTopicsByStrand = new Map<string, Map<string, { topicId: string; classLevel: number; sequence: number; isCorrect: boolean }>>();

    const answerRows: { placementAttemptId: string; questionVersionId: string; response: object; isCorrect: boolean }[] = [];
    for (const answer of dto.answers) {
      const qv = qvById.get(answer.questionVersionId);
      if (!qv) continue;
      const isCorrect = isResponseCorrect(qv.type, qv.correctAnswer, answer.response);
      answerRows.push({ placementAttemptId, questionVersionId: qv.id, response: (answer.response ?? null) as object, isCorrect });

      const topic = qv.question.topicId ? topicById.get(qv.question.topicId) : undefined;
      const strand = topic?.strand;
      const classLevel = topic?.chapter.subject.course.classLevel;
      if (!topic || !strand || classLevel == null) continue;

      if (isCorrect) masteredLevelByStrand.set(strand, Math.max(masteredLevelByStrand.get(strand) ?? 0, classLevel));
      const byTopic = testedTopicsByStrand.get(strand) ?? new Map();
      const existing = byTopic.get(topic.id);
      // A topic can have multiple questions; it only counts as "mastered"
      // for path purposes if every tested question on it was correct.
      byTopic.set(topic.id, { topicId: topic.id, classLevel, sequence: topic.sequence, isCorrect: (existing?.isCorrect ?? true) && isCorrect });
      testedTopicsByStrand.set(strand, byTopic);
    }

    await this.prisma.$transaction([
      this.prisma.placementAnswer.createMany({ data: answerRows, skipDuplicates: true }),
      this.prisma.placementAttempt.update({
        where: { id: placementAttemptId },
        data: { status: 'EVALUATED', submittedAt: new Date(), resultSummary: { targetLevel, strands: [...masteredLevelByStrand.entries()].map(([strand, level]) => ({ strand, masteredLevel: level })) } },
      }),
    ]);

    // Build the path: every tested topic the student did NOT fully master,
    // ordered by class level then topic sequence — the "gap" the prototype's
    // App-2 screen narrates as "4 topics from Classes 5 and 6."
    const gapTopics: { topicId: string; classLevel: number; sequence: number }[] = [];
    for (const byTopic of testedTopicsByStrand.values()) {
      for (const t of byTopic.values()) {
        if (!t.isCorrect) gapTopics.push(t);
      }
    }
    gapTopics.sort((a, b) => a.classLevel - b.classLevel || a.sequence - b.sequence);

    await this.prisma.$transaction([
      this.prisma.learningPathTopic.deleteMany({ where: { studentId: userId, source: 'PLACEMENT' } }),
      ...(gapTopics.length
        ? [
            this.prisma.learningPathTopic.createMany({
              data: gapTopics.map((t, i) => ({ studentId: userId, topicId: t.topicId, sequence: i, source: 'PLACEMENT' })),
            }),
          ]
        : []),
    ]);
    await this.studyPlan.generate(userId);

    return this.path(p);
  }

  async path(p: Principal): Promise<PlacementResultView> {
    const userId = this.studentId(p);
    const [latestAttempt, pathRows] = await Promise.all([
      this.prisma.placementAttempt.findFirst({ where: { studentId: userId }, orderBy: { createdAt: 'desc' } }),
      this.prisma.learningPathTopic.findMany({
        where: { studentId: userId, source: 'PLACEMENT' },
        orderBy: { sequence: 'asc' },
        include: { topic: { include: { chapter: { include: { subject: { include: { course: true } } } } } } },
      }),
    ]);

    const path: LearningPathTopicView[] = pathRows.map((row) => ({
      topicId: row.topicId,
      sequence: row.sequence,
      status: row.status,
      nameHi: row.topic.nameHi,
      nameEn: row.topic.nameEn,
      classLevel: row.topic.chapter.subject.course.classLevel,
      strand: row.topic.strand,
    }));

    return {
      placementAttemptId: latestAttempt?.id ?? '',
      status: latestAttempt?.status ?? 'IN_PROGRESS',
      startingClassLevel: path[0]?.classLevel ?? null,
      path,
    };
  }
}
