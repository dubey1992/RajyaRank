import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type {
  CoursePricingResolved,
  DashboardResponse,
  EligibilityCheckResult,
  EligibilityVerdict,
  InstituteCourseSummary,
  JoinInstitution,
  JoinInstitutionResponse,
  Onboarding,
  PlaybackTokenResponse,
  ProgressUpdate,
  StudentCourseDetail,
  StudentCourseSummary,
  StudyGoals,
  UpdateGoals,
} from '@rajyarank/contracts';
import { examNamed } from '../catalogue/exam-match';
import { PrismaService } from '../prisma/prisma.service';
import { S3Service } from '../s3/s3.service';
import { isOpen, readPlan } from '../billing/student-plan.util';
import { EntitlementService } from '../payments/entitlement.service';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../authz/authorization.service';
import { NotificationService } from '../notifications/notification.service';
import { institutionJoinedEmail } from '../notifications/email-templates/engagement';
import { StudyPlanService } from './study-plan.service';
import { MistakeRetestService } from '../student-tests/mistake-retest.service';
import { AppError } from '../common/errors/app-error';
import { assertPlanOpen, planEnded } from '../billing/student-plan-access';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { visibleCourse, visibleLesson } from '../common/suspended-org.util';
import { assertCanAddStudent } from '../common/assert-student-seat.util';

// Minimum share of a lesson's staff-estimated length a student must have
// accumulated (via videoPositionSeconds — real watch time for VIDEO, engaged
// heartbeat time for PDF/EMBED) before a self-reported completion counts.
const MIN_COMPLETION_ENGAGEMENT_RATIO = 0.6;
// Applied instead of the ratio when a lesson has no estimatedMinutes set.
const MIN_COMPLETION_ENGAGEMENT_SECONDS_FLOOR = 45;

/**
 * Student learning experience. Access to protected content is gated by
 * ENTITLEMENTS (Phase 6): free-preview published lessons are open; every other
 * published lesson requires a live entitlement for its course, else
 * ENTITLEMENT_REQUIRED. Media is only ever served via short-lived signed URLs.
 */
@Injectable()
export class StudentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly s3: S3Service,
    private readonly entitlements: EntitlementService,
    private readonly audit: AuditService,
    private readonly authz: AuthorizationService,
    private readonly notifications: NotificationService,
    private readonly studyPlan: StudyPlanService,
    private readonly mistakeRetests: MistakeRetestService,
    private readonly features: FeatureFlagsService,
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  /** Deterministic weak-topic recommendations (§13.3) — now lives on
   *  StudyPlanService since the plan generator also needs it (to interleave
   *  weak-topic drills), and StudentService already depends on StudyPlanService. */
  weakTopics(p: Principal) {
    return this.studyPlan.weakTopics(p);
  }

  async onboarding(p: Principal, dto: Onboarding) {
    const userId = this.studentId(p);
    await this.prisma.$transaction([
      this.prisma.studentProfile.update({
        where: { userId },
        data: {
          stateId: dto.stateId,
          // A catalog pick always wins over a leftover custom name from a
          // prior edit — the two are mutually exclusive in the UI, so
          // whichever one the request actually sent is the one that should
          // stick (onboardingSchema's refine guarantees at least one is set).
          targetExamId: dto.targetExamId ?? null,
          customExamName: dto.targetExamId ? null : (dto.customExamName ?? null),
          qualification: dto.qualification,
          dailyStudyMinutes: dto.dailyStudyMinutes,
          targetDate: dto.targetDate ? new Date(dto.targetDate) : null,
          preferredSubjects: dto.preferredSubjects,
          onboardedAt: new Date(),
        },
      }),
      ...(dto.locale ? [this.prisma.user.update({ where: { id: userId }, data: { locale: dto.locale } })] : []),
    ]);
    return { onboarded: true };
  }

  /** Lets a student bypass onboarding entirely and fill everything in later
   *  from Profile & Settings — sets only onboardedAt, none of the profile
   *  fields it would normally capture. Every downstream reader of those
   *  fields (dashboard recommendations, study plan, goals) already treats
   *  them as optional/nullable, since that's the exact same state a student
   *  is in before ever visiting the onboarding screen. */
  async skipOnboarding(p: Principal) {
    const userId = this.studentId(p);
    await this.prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date() } });
    return { onboarded: true };
  }

  /** The state/exam/qualification/daily-minutes/target-date goal, editable
   *  any time after onboarding (previously frozen forever once onboarding
   *  completed) — or, for a student who skipped onboarding, filled in here
   *  for the first time. */
  async getGoals(p: Principal): Promise<StudyGoals> {
    const userId = this.studentId(p);
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId }, include: { targetExam: true } });
    return {
      stateId: profile?.stateId ?? null,
      targetExamId: profile?.targetExamId ?? null,
      targetExamNameHi: profile?.targetExam?.nameHi ?? null,
      targetExamNameEn: profile?.targetExam?.nameEn ?? null,
      customExamName: profile?.customExamName ?? null,
      qualification: profile?.qualification ?? null,
      category: profile?.category ?? null,
      dailyStudyMinutes: profile?.dailyStudyMinutes ?? null,
      targetDate: profile?.targetDate ? profile.targetDate.toISOString() : null,
      classLevel: profile?.classLevel ?? null,
      board: profile?.board ?? null,
      collegeCourse: profile?.collegeCourse ?? null,
    };
  }

  async updateGoals(p: Principal, dto: UpdateGoals): Promise<StudyGoals> {
    const userId = this.studentId(p);
    await this.prisma.studentProfile.update({
      where: { userId },
      data: {
        ...(dto.stateId !== undefined ? { stateId: dto.stateId } : {}),
        // Picking a catalog exam clears any leftover custom name, and vice
        // versa — same mutual-exclusivity as onboarding() above, but here
        // either field can arrive alone (updateGoalsSchema requires only one
        // field total, not both of this pair), so only clear the other one
        // when the field that's actually present is truthy.
        ...(dto.targetExamId !== undefined ? { targetExamId: dto.targetExamId, ...(dto.targetExamId ? { customExamName: null } : {}) } : {}),
        ...(dto.customExamName !== undefined ? { customExamName: dto.customExamName, ...(dto.customExamName ? { targetExamId: null } : {}) } : {}),
        ...(dto.qualification !== undefined ? { qualification: dto.qualification } : {}),
        ...(dto.category !== undefined ? { category: dto.category } : {}),
        ...(dto.dailyStudyMinutes !== undefined ? { dailyStudyMinutes: dto.dailyStudyMinutes } : {}),
        ...(dto.targetDate !== undefined ? { targetDate: dto.targetDate ? new Date(dto.targetDate) : null } : {}),
      },
    });
    // A changed goal should be reflected immediately, not on the next nightly
    // sweep — same regeneration the manual "Regenerate plan" button triggers.
    await this.studyPlan.generate(userId);
    return this.getGoals(p);
  }

  /** An exam to work towards, set from the tutor (OL-12). It sits beside the
   *  student's class: a Class 8 student can keep Class 8 and aim for UPSC. The
   *  study plan isn't touched, because the student hasn't agreed to a new one. */
  async setGoal(p: Principal, goal: { exam: string; date: Date | null }) {
    const userId = this.studentId(p);
    const now = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { classLevel: true, customExamName: true, targetExamId: true, targetDate: true, targetExam: { select: { nameEn: true, courses: { where: { classLevel: { not: null } }, take: 1, select: { id: true } } } } },
    });
    if (!now) throw AppError.notFound('Student profile not found.');
    const exam = await examNamed(this.prisma, goal.exam, p.orgId && p.orgId !== p.suspendedOrgId ? p.orgId : null);
    // RajyaRank's own class is held as an exam too, and the learning path hangs
    // on it, so the goal goes beside it as a name. The same for a school child
    // with no exam yet: an exam's lessons aren't theirs to study today.
    const inClass = !!now.targetExam?.courses.length || (!now.targetExamId && !!now.classLevel && now.classLevel !== 'COLLEGE');
    const before = now.customExamName ?? (inClass ? null : (now.targetExam?.nameEn ?? null));
    const same = exam && !inClass ? exam.id === now.targetExamId : now.customExamName === (exam?.nameEn ?? goal.exam);
    const date = goal.date ?? (same ? now.targetDate : null);
    await this.prisma.studentProfile.update({
      where: { userId },
      data: {
        ...(exam && !inClass ? { targetExamId: exam.id, customExamName: null } : { customExamName: exam?.nameEn ?? goal.exam, ...(inClass ? {} : { targetExamId: null }) }),
        ...(inClass ? {} : { learningGoal: 'EXAM_PREP' as const }),
        targetDate: date,
      },
    });
    return { goal: exam?.nameEn ?? goal.exam, examDate: date?.toISOString().slice(0, 10) ?? null, classLevelKept: now.classLevel, previousGoal: same ? null : before };
  }

  /** Self-service institution join — distinct from the one-off checkout
   *  accessCode price unlock (payments.service.ts.createOrder), which never
   *  touches orgId. Entering the same code HERE is what actually makes the
   *  student a member: institute badge, institute-only course visibility,
   *  institute doubt routing, and no need to re-enter a code at checkout. */
  async joinInstitution(p: Principal, dto: JoinInstitution): Promise<JoinInstitutionResponse> {
    const userId = this.studentId(p);
    const code = dto.accessCode.trim();
    const org = await this.prisma.organization.findFirst({ where: { accessCode: code, status: 'ACTIVE' } });
    if (!org) throw AppError.notFound('Invalid institution code.');

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.orgId === org.id) return { orgId: org.id, orgName: org.name }; // idempotent re-submit

    if (user.orgId && user.orgId !== org.id) {
      throw AppError.conflict('You are already a member of another institution. Leave it first to join a new one.');
    }

    // Only reached when this actually grows the org's roster — the
    // idempotent re-submit case above already returned. Same seat-limit gate
    // as StudentsService.enroll()/linkToInstitution(), so this self-serve
    // path can't be used to route around a trial's cap.
    await assertCanAddStudent(this.prisma, org.id);

    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { orgId: org.id } }),
      this.prisma.orgMembershipEvent.create({ data: { userId, orgId: org.id, action: 'JOINED', method: 'ACCESS_CODE' } }),
    ]);
    // The cached Principal (Redis, ~300s TTL) is keyed by permVersion, not
    // orgId — without this bump the student's OWN next request in the same
    // session could still see the stale orgId for up to 5 minutes.
    await this.authz.invalidate(userId);
    await this.audit.record({ actorUserId: userId, action: 'student.institution_join', targetType: 'Organization', targetId: org.id, result: 'SUCCESS' });
    await this.notifications.emit({
      userId,
      category: 'COURSE_ACCESS',
      titleHi: `आप अब ${org.name} के सदस्य हैं`,
      titleEn: `You're now a member of ${org.name}`,
      bodyHi: 'आपके संस्थान के कोर्स व मूल्य अब स्वतः लागू होंगे।',
      bodyEn: "Your institute's courses and pricing now apply automatically.",
      email: (locale) => institutionJoinedEmail(locale, org.name),
    });
    return { orgId: org.id, orgName: org.name };
  }

  async leaveInstitution(p: Principal): Promise<{ orgId: null }> {
    const userId = this.studentId(p);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.orgId) return { orgId: null }; // idempotent no-op

    const orgId = user.orgId;
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { orgId: null } }),
      this.prisma.orgMembershipEvent.create({ data: { userId, orgId, action: 'LEFT', method: 'ACCESS_CODE' } }),
    ]);
    await this.authz.invalidate(userId);
    await this.audit.record({ actorUserId: userId, action: 'student.institution_leave', targetType: 'Organization', targetId: orgId, result: 'SUCCESS' });
    return { orgId: null };
  }

  async dashboard(p: Principal): Promise<DashboardResponse> {
    const userId = this.studentId(p);
    const [user, profile] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      this.prisma.studentProfile.findUnique({ where: { userId }, include: { targetExam: true } }),
    ]);

    const targetExam = profile?.targetExam
      ? { id: profile.targetExam.id, nameHi: profile.targetExam.nameHi, nameEn: profile.targetExam.nameEn }
      : null;

    const examCountdownDays = profile?.targetDate
      ? Math.max(0, Math.ceil((profile.targetDate.getTime() - Date.now()) / 86_400_000))
      : null;

    const progress = await this.prisma.lessonProgress.findMany({ where: { studentId: userId } });

    // Course progress — aggregated across the courses the student is
    // actually ENROLLED in (same per-course totals myCourses()/the course
    // detail page use), not the student's chosen target exam. Those are
    // different dimensions: a student's target exam ("BPSC Prelims") is a
    // goal, not necessarily the exam category every course they've bought is
    // tagged under. Scoping this tile to target-exam-tagged lessons instead
    // of real enrollment meant it could show 0% (or a number unrelated to
    // reality) immediately after finishing a course, while that course's own
    // page correctly showed 100% — because the completed course simply
    // wasn't one of the (possibly zero) lessons published under the target
    // exam category. Reusing myCourses() keeps this tile always consistent
    // with what each enrolled course's own detail page reports.
    const enrolledCourses = await this.myCourses(p);
    const lessonsTotal = enrolledCourses.reduce((sum, c) => sum + c.lessonsTotal, 0);
    const lessonsCompleted = enrolledCourses.reduce((sum, c) => sum + c.lessonsCompleted, 0);

    // "Today's plan" now reads from the persisted StudyPlan (generated lazily
    // on first read) instead of an ad-hoc "next 5 incomplete lessons" query —
    // one source of truth shared with the dedicated /study-plan page. Only
    // LESSON-kind items are shown here (this widget links straight to the
    // player); WEAK_TOPIC_DRILL items appear on the full /study-plan page.
    const todayView = await this.studyPlan.today(p);
    const todayLessonItems = todayView.items.filter((i) => i.lessonId);
    const todayLessonKinds = todayLessonItems.length
      ? await this.prisma.lesson.findMany({ where: { id: { in: todayLessonItems.map((i) => i.lessonId!) } }, select: { id: true, lessonType: true } })
      : [];
    const lessonTypeById = new Map(todayLessonKinds.map((l) => [l.id, l.lessonType]));
    const todayPlan = todayLessonItems.map((i) => ({
      lessonId: i.lessonId!,
      titleHi: i.titleHi,
      titleEn: i.titleEn,
      kind: lessonTypeById.get(i.lessonId!) ?? 'VIDEO',
      freePreview: i.freePreview,
    }));

    const continueWatching = progress
      .filter((pr) => pr.status === 'IN_PROGRESS')
      .sort((a, b) => b.lastAccessedAt.getTime() - a.lastAccessedAt.getTime())
      .slice(0, 4);
    const continueLessons = await this.prisma.lessonVersion.findMany({
      where: { lesson: { id: { in: continueWatching.map((c) => c.lessonId) }, ...visibleLesson(p) }, status: { not: 'DRAFT' } },
      include: { lesson: true },
    });
    const continueOut = continueWatching.filter((c) => !p.suspendedOrgId || continueLessons.some((v) => v.lessonId === c.lessonId)).map((c) => {
      const lv = continueLessons.find((v) => v.lessonId === c.lessonId);
      return { lessonId: c.lessonId, titleHi: lv?.titleHi ?? '', titleEn: lv?.titleEn ?? '', percentComplete: c.percentComplete };
    });

    // status: 'ACTIVE' alone isn't enough — nothing flips it to EXPIRED when
    // endsAt passes, so a lapsed entitlement stays ACTIVE in the row until
    // something else touches it. Same live-check as hasCourseAccess/isLive.
    const activeEntitlements = await this.prisma.entitlement.findMany({
      where: { userId, status: 'ACTIVE', OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
      select: { endsAt: true },
    });
    const activeEntitlementEndsAt = activeEntitlements.length
      ? activeEntitlements.reduce<Date | null>((latest, e) => {
          if (!e.endsAt) return latest; // lifetime access among the active set — no expiry to show
          return !latest || e.endsAt > latest ? e.endsAt : latest;
        }, null)
      : null;

    const plan = await readPlan(this.prisma, userId);
    const planEndsAt = plan?.months && isOpen(plan) ? plan.currentPeriodEnd : null;
    const lifetime = activeEntitlements.length > 0 && !activeEntitlementEndsAt;
    const activeAccessEndsAt = !lifetime && planEndsAt && (!activeEntitlementEndsAt || planEndsAt > activeEntitlementEndsAt) ? planEndsAt : activeEntitlementEndsAt;

    const affairs = await this.prisma.currentAffair.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { dateFor: 'desc' },
      take: 3,
    });

    // Real study time = total watched video position across lessons (minutes).
    const studyTimeMinutes = Math.round(progress.reduce((sum, pr) => sum + pr.videoPositionSeconds, 0) / 60);

    // Average test score across submitted/auto-submitted/evaluated attempts.
    const attempts = await this.prisma.attempt.findMany({
      where: { studentId: userId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] }, maxScore: { gt: 0 } },
      select: { score: true, maxScore: true },
    });
    const avgTestScorePercent = attempts.length
      ? Math.round((attempts.reduce((s, a) => s + ((a.score ?? 0) / a.maxScore) * 100, 0) / attempts.length) * 10) / 10
      : null;

    // Last-7-days activity flags (oldest first) + minutes done this week for the goal ring.
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const today = startOfDay(new Date());
    const streakWeek = computeStreakWeek(progress);
    const weekStart = new Date(today);
    weekStart.setDate(today.getDate() - 6);
    const doneMinutes = Math.round(
      progress.filter((pr) => pr.lastAccessedAt >= weekStart).reduce((sum, pr) => sum + pr.videoPositionSeconds, 0) / 60,
    );
    const dailyGoal = profile?.dailyStudyMinutes ?? 120;

    return {
      greetingName: user.displayName,
      targetExam,
      examCountdownDays,
      examDate: profile?.targetDate ? profile.targetDate.toISOString() : null,
      studyStreakDays: streakDays(progress.map((pr) => pr.lastAccessedAt)),
      streakWeek,
      studyTimeMinutes,
      avgTestScorePercent,
      testsAttempted: attempts.length,
      weeklyGoal: { targetMinutes: dailyGoal * 7, doneMinutes },
      stats: {
        coursePercent: lessonsTotal ? Math.round((lessonsCompleted / lessonsTotal) * 100) : 0,
        lessonsCompleted,
        lessonsTotal,
      },
      todayPlan,
      continueWatching: continueOut,
      currentAffairs: affairs.map((a) => ({ id: a.id, titleHi: a.titleHi, titleEn: a.titleEn, dateFor: a.dateFor.toISOString() })),
      onboarded: Boolean(profile?.onboardedAt),
      hasActivePlan: activeEntitlements.length > 0 || Boolean(planEndsAt),
      activeEntitlementEndsAt: activeAccessEndsAt?.toISOString() ?? null,
    };
  }

  /** Enrolled courses (active entitlement) with real completion progress. */
  async myCourses(p: Principal): Promise<StudentCourseSummary[]> {
    const userId = this.studentId(p);
    // status: 'ACTIVE' alone isn't enough — nothing flips it to EXPIRED when
    // endsAt passes, so a lapsed entitlement stays ACTIVE in the row until
    // something else touches it. Same live-check as hasCourseAccess/dashboard.
    const ents = await this.prisma.entitlement.findMany({
      where: { userId, status: 'ACTIVE', courseId: { not: null }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }] },
    });
    const courseIds = [...new Set(ents.map((e) => e.courseId).filter((c): c is string => !!c))];
    if (!courseIds.length) return [];

    const courses = await this.prisma.course.findMany({ where: { id: { in: courseIds }, deletedAt: null, ...visibleCourse(p) }, orderBy: { sequence: 'asc' } });
    const lessons = await this.prisma.lesson.findMany({
      where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' }, topic: { chapter: { subject: { courseId: { in: courseIds } } } } },
      select: { id: true, topic: { select: { chapter: { select: { subject: { select: { courseId: true } } } } } } },
    });
    const lessonCourse = new Map<string, string>();
    const totalByCourse = new Map<string, number>();
    for (const l of lessons) {
      const cid = l.topic.chapter.subject.courseId;
      lessonCourse.set(l.id, cid);
      totalByCourse.set(cid, (totalByCourse.get(cid) ?? 0) + 1);
    }
    const completedProgress = await this.prisma.lessonProgress.findMany({
      where: { studentId: userId, status: 'COMPLETED', lessonId: { in: [...lessonCourse.keys()] } },
      select: { lessonId: true },
    });
    const completedByCourse = new Map<string, number>();
    for (const pr of completedProgress) {
      const cid = lessonCourse.get(pr.lessonId);
      if (cid) completedByCourse.set(cid, (completedByCourse.get(cid) ?? 0) + 1);
    }
    const validByCourse = new Map<string, Date | null>();
    for (const e of ents) {
      if (!e.courseId) continue;
      const cur = validByCourse.get(e.courseId);
      if (e.endsAt && (!cur || e.endsAt > cur)) validByCourse.set(e.courseId, e.endsAt);
      else if (!validByCourse.has(e.courseId)) validByCourse.set(e.courseId, e.endsAt ?? null);
    }

    return courses.map((c) => {
      const total = totalByCourse.get(c.id) ?? 0;
      const completed = completedByCourse.get(c.id) ?? 0;
      return {
        courseId: c.id,
        code: c.code,
        titleHi: c.titleHi,
        titleEn: c.titleEn,
        lessonsTotal: total,
        lessonsCompleted: completed,
        percentComplete: total ? Math.round((completed / total) * 100) : 0,
        validUntil: (validByCourse.get(c.id) ?? null)?.toISOString() ?? null,
      };
    });
  }

  /** A logged-in student's resolved view of a course's price: the public price
   *  always, plus the institute price too when their orgId matches the
   *  course's owning institute (anonymous visitors never reach this — they
   *  only see the public price via the public /products endpoint). */
  async coursePricing(p: Principal, courseId: string): Promise<CoursePricingResolved> {
    this.studentId(p);
    const course = await this.prisma.course.findFirst({ where: { id: courseId, deletedAt: null } });
    if (!course) throw AppError.notFound('Course not found.');
    const products = await this.prisma.product.findMany({ where: { courseId, kind: 'COURSE', active: true } });
    const toView = (product: (typeof products)[number]) => ({
      id: product.id,
      priceMinor: product.priceMinor,
      originalPriceMinor: product.originalPriceMinor,
      currency: product.currency,
      validityDays: product.validityDays,
      accessType: product.accessType,
      active: product.active,
      audience: product.audience,
    });
    const publicProduct = products.find((x) => x.audience === 'PUBLIC');
    const instituteProduct = products.find((x) => x.audience === 'INSTITUTE');
    const qualifiesForInstitute = !!(course.orgId && p.orgId === course.orgId);
    return {
      public: publicProduct ? toView(publicProduct) : null,
      institute: qualifiesForInstitute && instituteProduct ? toView(instituteProduct) : null,
      qualifiesForInstitute,
    };
  }

  /** Courses owned by the student's own institute, regardless of public
   *  visibility — lets institute students discover/buy "institute only"
   *  courses that never appear in the public catalogue. */
  async instituteCourses(p: Principal): Promise<InstituteCourseSummary[]> {
    const userId = this.studentId(p);
    if (!p.orgId) return [];
    const courses = await this.prisma.course.findMany({
      where: { orgId: p.orgId, deletedAt: null, status: 'ACTIVE' },
      orderBy: { sequence: 'asc' },
    });
    if (!courses.length) return [];
    // Same expiry gap as myCourses() above — status alone doesn't reflect
    // whether endsAt has actually passed.
    const entitlements = await this.prisma.entitlement.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        courseId: { in: courses.map((c) => c.id) },
        OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }],
      },
      select: { courseId: true },
    });
    const entitledSet = new Set(entitlements.map((e) => e.courseId));
    return courses.map((c) => ({
      courseId: c.id,
      code: c.code,
      titleHi: c.titleHi,
      titleEn: c.titleEn,
      visibility: c.visibility,
      entitled: entitledSet.has(c.id),
    }));
  }

  /** Course curriculum (modules = subjects → published lessons) with the
   *  student's per-lesson progress and access flags. */
  async courseCurriculum(p: Principal, courseId: string): Promise<StudentCourseDetail> {
    const userId = this.studentId(p);
    const course = await this.prisma.course.findFirst({ where: { id: courseId, deletedAt: null, ...visibleCourse(p) } });
    if (!course) throw AppError.notFound('Course not found.');
    // A PRIVATE/UNLISTED institute-owned course's curriculum outline
    // (subject/chapter/topic/lesson titles, structure, estimated minutes)
    // must stay invisible to a student outside the owning institute — same
    // as courseId never being surfaced to them in the first place
    // (catalogue.controller.ts's public list excludes non-PUBLIC courses;
    // instituteCourses() only returns the caller's own org's). PUBLIC
    // institute-owned courses (dual-priced, meant for everyone) stay
    // reachable by design, matching the public catalogue's own filter.
    // Without this check, anyone who obtained the id by any other means (a
    // shared link, browser history) could still read the full outline while
    // only lesson CONTENT stayed gated behind accessAll below.
    if (course.orgId && course.visibility !== 'PUBLIC' && course.orgId !== p.orgId) {
      throw AppError.notFound('Course not found.');
    }
    const accessAll = await this.entitlements.hasCourseAccess(userId, courseId);
    const planSubject = accessAll ? null : await this.entitlements.planSubject(userId);
    const inPlan = new Set(planSubject ? (await this.prisma.subject.findMany({ where: { AND: [planSubject, { courseId }] }, select: { id: true } })).map((s) => s.id) : []);
    const previews = accessAll || !(await planEnded(this.prisma, this.features, userId));

    const subjects = await this.prisma.subject.findMany({
      where: { courseId, deletedAt: null },
      orderBy: { sequence: 'asc' },
      select: {
        id: true,
        nameHi: true,
        nameEn: true,
        chapters: {
          where: { deletedAt: null },
          orderBy: { sequence: 'asc' },
          select: {
            topics: {
              where: { deletedAt: null },
              orderBy: { sequence: 'asc' },
              select: {
                lessons: {
                  where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' } },
                  orderBy: { sequence: 'asc' },
                  select: {
                    id: true,
                    lessonType: true,
                    freePreview: true,
                    currentVersion: { select: { titleHi: true, titleEn: true, estimatedMinutes: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    const lessonIds = subjects.flatMap((s) => s.chapters.flatMap((c) => c.topics.flatMap((t) => t.lessons.map((l) => l.id))));
    const progress = await this.prisma.lessonProgress.findMany({ where: { studentId: userId, lessonId: { in: lessonIds } }, select: { lessonId: true, status: true } });
    const progMap = new Map(progress.map((pr) => [pr.lessonId, pr.status]));

    let total = 0;
    let completed = 0;
    const modules = subjects.map((s) => {
      const lessons = s.chapters.flatMap((c) =>
        c.topics.flatMap((t) =>
          t.lessons.map((l) => {
            total += 1;
            const status = (progMap.get(l.id) ?? 'NONE') as 'NONE' | 'IN_PROGRESS' | 'COMPLETED';
            if (status === 'COMPLETED') completed += 1;
            return {
              lessonId: l.id,
              titleHi: l.currentVersion?.titleHi ?? '',
              titleEn: l.currentVersion?.titleEn ?? '',
              lessonType: l.lessonType,
              freePreview: l.freePreview,
              estimatedMinutes: l.currentVersion?.estimatedMinutes ?? null,
              status,
              accessible: accessAll || inPlan.has(s.id) || (l.freePreview && previews),
            };
          }),
        ),
      );
      return { subjectId: s.id, nameHi: s.nameHi, nameEn: s.nameEn, lessons };
    });

    return {
      courseId: course.id,
      titleHi: course.titleHi,
      titleEn: course.titleEn,
      descHi: course.descHi,
      descEn: course.descEn,
      lessonsTotal: total,
      lessonsCompleted: completed,
      percentComplete: total ? Math.round((completed / total) * 100) : 0,
      validUntil: null,
      modules,
    };
  }

  async lessonDetail(p: Principal, lessonId: string) {
    const userId = this.studentId(p);
    const lesson = await this.loadPublishedLesson(p, lessonId);
    const progress = await this.prisma.lessonProgress.findUnique({
      where: { studentId_lessonId: { studentId: userId, lessonId } },
    });
    const bookmarked = await this.prisma.bookmark.findUnique({
      where: { studentId_lessonId: { studentId: userId, lessonId } },
    });
    // What they bought stays open after their free days or plan end.
    const own = await this.hasAccess(userId, lessonId);
    const ended = !own && (await planEnded(this.prisma, this.features, userId));
    const accessible = own || (lesson.freePreview && !ended);
    return {
      lessonId,
      lessonType: lesson.lessonType,
      freePreview: lesson.freePreview,
      title: { hi: lesson.currentVersion?.titleHi, en: lesson.currentVersion?.titleEn },
      summary: { hi: lesson.currentVersion?.summaryHi, en: lesson.currentVersion?.summaryEn },
      accessible,
      planEnded: ended,
      progress: progress
        ? { status: progress.status, percentComplete: progress.percentComplete, videoPositionSeconds: progress.videoPositionSeconds }
        : null,
      bookmarked: Boolean(bookmarked),
    };
  }

  async playbackToken(p: Principal, lessonId: string): Promise<PlaybackTokenResponse> {
    const userId = this.studentId(p);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const lesson = await this.loadPublishedLesson(p, lessonId);
    if (!(await this.hasAccess(userId, lessonId))) {
      await assertPlanOpen(this.prisma, this.features, userId);
      if (!lesson.freePreview) throw AppError.entitlementRequired();
    }

    // Which role to look for is NOT decided by lesson.lessonType — that field
    // is set once at creation and is immutable, so it can drift from what's
    // actually attached (e.g. an admin creates a lesson as VIDEO, the first
    // attach attempt fails, they switch the wizard's type to PDF and retry —
    // the lesson keeps its original, permanent lessonType while a PDF ends up
    // attached under PDF_NOTES). Looking for whichever primary-content role
    // actually has something attached makes this resilient to that drift
    // instead of silently failing to find media that's really there.
    // PRIMARY_VIDEO takes priority for MIXED lessons that carry both.
    const asset =
      (await this.prisma.lessonAsset.findFirst({
        where: { lessonVersionId: lesson.currentVersionId ?? '', role: 'PRIMARY_VIDEO' },
        include: { asset: true },
      })) ??
      (await this.prisma.lessonAsset.findFirst({
        where: { lessonVersionId: lesson.currentVersionId ?? '', role: 'PDF_NOTES' },
        include: { asset: true },
      }));
    if (!asset || asset.asset.status !== 'READY' || (!asset.asset.storageKey && !asset.asset.embedUrl)) {
      throw AppError.assetNotReady('Lesson media is not available yet.');
    }
    const url = asset.asset.embedUrl ?? (await this.s3.presignAsset(asset.asset, 300));
    return {
      url,
      expiresInSeconds: asset.asset.embedUrl ? 0 : 300,
      // Derived from the asset's own verified assetType, not lesson.lessonType
      // (an editorial label set once at lesson creation and never revalidated
      // against what was actually attached) — this is what actually decides
      // video-vs-PDF rendering on the student player, so it must reflect the
      // real file.
      kind: asset.asset.embedUrl ? 'EMBED' : asset.asset.assetType === 'DOCUMENT' ? 'DOCUMENT' : 'VIDEO',
      watermark: user.phone ? maskId(user.phone) : user.email ? maskId(user.email) : null,
    };
  }

  async updateProgress(p: Principal, lessonId: string, dto: ProgressUpdate) {
    const userId = this.studentId(p);
    const lesson = await this.loadPublishedLesson(p, lessonId);
    // Completion is sticky: a lesson stays COMPLETED once reached, even if a
    // later call (a periodic time-tracking heartbeat that only carries
    // videoPositionSeconds, or a replayed <video> onPlay) doesn't itself
    // re-assert completion. Without checking the existing row, every such
    // call recomputed `completed` from nothing but its own body and silently
    // downgraded status back to IN_PROGRESS (clearing completedAt) any time
    // it wasn't explicitly re-sent.
    const existing = await this.prisma.lessonProgress.findUnique({
      where: { studentId_lessonId: { studentId: userId, lessonId } },
    });
    const alreadyCompleted = existing?.status === 'COMPLETED';
    const requestsCompletion = !alreadyCompleted && (dto.status === 'COMPLETED' || dto.percentComplete === 100);
    // `status`/`percentComplete` are entirely client-asserted — the "Mark
    // completed" button always sends COMPLETED/100 the instant it's clicked,
    // regardless of how much (if any) of the lesson was actually engaged
    // with. Course Progress on the dashboard is a raw count of COMPLETED
    // rows with no other check, so without this gate a student could inflate
    // it to 100% by clicking through every lesson with zero real study time.
    if (requestsCompletion) {
      const engagedSeconds = Math.max(existing?.videoPositionSeconds ?? 0, dto.videoPositionSeconds ?? 0);
      this.assertEngagementForCompletion(lesson.currentVersion?.estimatedMinutes ?? null, engagedSeconds);
    }
    const completed = requestsCompletion || alreadyCompleted;
    return this.prisma.lessonProgress.upsert({
      where: { studentId_lessonId: { studentId: userId, lessonId } },
      update: {
        status: completed ? 'COMPLETED' : 'IN_PROGRESS',
        videoPositionSeconds: dto.videoPositionSeconds ?? undefined,
        percentComplete: dto.percentComplete ?? undefined,
        completedAt: completed ? (existing?.completedAt ?? new Date()) : null,
        lastAccessedAt: new Date(),
      },
      create: {
        studentId: userId,
        lessonId,
        status: completed ? 'COMPLETED' : 'IN_PROGRESS',
        videoPositionSeconds: dto.videoPositionSeconds ?? 0,
        percentComplete: dto.percentComplete ?? 0,
        completedAt: completed ? new Date() : null,
      },
    });
  }

  async toggleBookmark(p: Principal, lessonId: string) {
    const userId = this.studentId(p);
    const existing = await this.prisma.bookmark.findUnique({
      where: { studentId_lessonId: { studentId: userId, lessonId } },
    });
    if (existing) {
      await this.prisma.bookmark.delete({ where: { id: existing.id } });
      return { bookmarked: false };
    }
    await this.prisma.bookmark.create({ data: { studentId: userId, lessonId } });
    return { bookmarked: true };
  }

  async revision(p: Principal) {
    const userId = this.studentId(p);
    const [bookmarks, inProgress, dueRetests] = await Promise.all([
      this.prisma.bookmark.findMany({
        where: { studentId: userId, lesson: visibleLesson(p) },
        include: { lesson: { include: { currentVersion: true } } },
        take: 50,
      }),
      this.prisma.lessonProgress.findMany({
        where: { studentId: userId, status: 'IN_PROGRESS', lesson: visibleLesson(p) },
        include: { lesson: { include: { currentVersion: true } } },
        take: 50,
      }),
      // AT-07 — same source the tutor's get_due_retests tool reads, so the
      // revision page and the tutor always show the same due re-tests.
      this.features.isOn('topic_sessions', p).then((on) => this.mistakeRetests.dueForStudent(p, on)),
    ]);
    return {
      bookmarked: bookmarks.map((b) => ({ lessonId: b.lessonId, titleHi: b.lesson.currentVersion?.titleHi ?? '', titleEn: b.lesson.currentVersion?.titleEn ?? '' })),
      inProgress: inProgress.map((pr) => ({ lessonId: pr.lessonId, titleHi: pr.lesson.currentVersion?.titleHi ?? '', titleEn: pr.lesson.currentVersion?.titleEn ?? '', percentComplete: pr.percentComplete })),
      dueRetests,
    };
  }

  async currentAffairs() {
    const items = await this.prisma.currentAffair.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: { dateFor: 'desc' },
      take: 30,
    });
    const createdByIds = [...new Set(items.map((a) => a.createdBy).filter((id): id is string => !!id))];
    const orgNameByCreator = new Map<string, string>();
    if (createdByIds.length > 0) {
      const users = await this.prisma.user.findMany({ where: { id: { in: createdByIds } }, select: { id: true, org: { select: { name: true } } } });
      for (const u of users) if (u.org?.name) orgNameByCreator.set(u.id, u.org.name);
    }
    return items.map((a) => ({
      id: a.id,
      dateFor: a.dateFor.toISOString(),
      titleHi: a.titleHi,
      titleEn: a.titleEn,
      bodyHi: a.bodyHi,
      bodyEn: a.bodyEn,
      category: a.category,
      scope: a.scope,
      publishedAt: a.publishedAt?.toISOString() ?? null,
      orgName: (a.createdBy && orgNameByCreator.get(a.createdBy)) ?? null,
    }));
  }

  /** Published official notices for the student's own target exam only —
   *  unlike currentAffairs() above (global, no principal needed), this is
   *  genuinely exam-scoped: a notice about one exam is irrelevant noise to a
   *  student targeting a different one. */
  async examNotices(p: Principal) {
    const userId = this.studentId(p);
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId } });
    if (!profile?.targetExamId) return [];
    const items = await this.prisma.officialNotice.findMany({
      where: { status: 'PUBLISHED', examId: profile.targetExamId },
      orderBy: { publishedDate: 'desc' },
      take: 30,
    });
    return items.map((n) => ({
      id: n.id,
      noticeNumber: n.noticeNumber,
      publishedDate: n.publishedDate.toISOString(),
      // The date a staff checker approved/published this notice internally
      // (maker-checker, see the Current Affairs workflow) — truthfully
      // labelled "checked" on the Learn page's Updates list, distinct from
      // publishedDate above (the notice's own official date on the source).
      checkedAt: n.publishedAt?.toISOString() ?? null,
      sourceUrl: n.sourceUrl,
      titleHi: n.titleHi,
      titleEn: n.titleEn,
      bodyHi: n.bodyHi,
      bodyEn: n.bodyEn,
    }));
  }

  /** "Am I eligible?" — plain rule-based match against the notice's
   *  human-entered eligibility fields, never an LLM call (see
   *  OfficialNotice.minAge's doc comment). UNKNOWN on a criterion means the
   *  student's own profile is missing the fact needed to decide — never
   *  guessed as a MATCH or MISMATCH. */
  async checkNoticeEligibility(p: Principal, noticeId: string): Promise<EligibilityCheckResult> {
    const userId = this.studentId(p);
    const notice = await this.prisma.officialNotice.findFirst({ where: { id: noticeId, status: 'PUBLISHED' } });
    if (!notice) throw AppError.notFound('Official notice not found.');
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId } });

    const asOf = notice.proposedApplicationDeadline ?? new Date();
    let studentAge: number | null = null;
    if (profile?.dateOfBirth) {
      studentAge = asOf.getFullYear() - profile.dateOfBirth.getFullYear();
      const hadBirthdayYet =
        asOf.getMonth() > profile.dateOfBirth.getMonth() ||
        (asOf.getMonth() === profile.dateOfBirth.getMonth() && asOf.getDate() >= profile.dateOfBirth.getDate());
      if (!hadBirthdayYet) studentAge -= 1;
    }

    let ageVerdict: EligibilityVerdict;
    if (notice.minAge == null && notice.maxAge == null) ageVerdict = 'NOT_APPLICABLE';
    else if (studentAge == null) ageVerdict = 'UNKNOWN';
    else if ((notice.minAge != null && studentAge < notice.minAge) || (notice.maxAge != null && studentAge > notice.maxAge)) ageVerdict = 'MISMATCH';
    else ageVerdict = 'MATCH';

    const qualificationVerdict: EligibilityVerdict = !notice.eligibleQualifications.length
      ? 'NOT_APPLICABLE'
      : !profile?.qualification
        ? 'UNKNOWN'
        : notice.eligibleQualifications.includes(profile.qualification)
          ? 'MATCH'
          : 'MISMATCH';

    const categoryVerdict: EligibilityVerdict = !notice.eligibleCategories.length
      ? 'NOT_APPLICABLE'
      : !profile?.category
        ? 'UNKNOWN'
        : notice.eligibleCategories.includes(profile.category)
          ? 'MATCH'
          : 'MISMATCH';

    const verdicts = [ageVerdict, qualificationVerdict, categoryVerdict];
    const overall = verdicts.includes('MISMATCH') ? 'NOT_ELIGIBLE' : verdicts.includes('UNKNOWN') ? 'UNKNOWN' : 'ELIGIBLE';

    return {
      overall,
      age: { verdict: ageVerdict, minAge: notice.minAge, maxAge: notice.maxAge, studentAge },
      qualification: { verdict: qualificationVerdict, eligible: notice.eligibleQualifications, studentQualification: profile?.qualification ?? null },
      category: { verdict: categoryVerdict, eligible: notice.eligibleCategories, studentCategory: profile?.category ?? null },
    };
  }

  /** Require engagedSeconds to cover most of the lesson's staff-estimated
   *  length before a completion claim is honored; when no estimate exists,
   *  fall back to a flat floor so a 0-second click still can't complete. */
  private assertEngagementForCompletion(estimatedMinutes: number | null, engagedSeconds: number) {
    const requiredSeconds = estimatedMinutes
      ? Math.round(estimatedMinutes * 60 * MIN_COMPLETION_ENGAGEMENT_RATIO)
      : MIN_COMPLETION_ENGAGEMENT_SECONDS_FLOOR;
    if (engagedSeconds < requiredSeconds) {
      throw AppError.lessonEngagementInsufficient();
    }
  }

  private async loadPublishedLesson(p: Principal, lessonId: string) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, deletedAt: null, ...visibleLesson(p) },
      include: { currentVersion: true },
    });
    if (!lesson || !lesson.currentVersion || lesson.currentVersion.status !== 'PUBLISHED') {
      throw AppError.notFound('Lesson is not available.');
    }
    return lesson;
  }

  /** Live entitlement check for this lesson — a direct individual purchase
   *  of this exact lesson (or a pack that included it), OR the lesson's
   *  whole course (direct purchase or a covering subscription). Either one
   *  suffices; checked lesson-first since it's a single indexed lookup with
   *  no course traversal, cheaper than hasCourseAccess's. */
  private async hasAccess(userId: string, lessonId: string): Promise<boolean> {
    if (await this.entitlements.hasLessonAccess(userId, lessonId)) return true;
    const courseId = await this.courseIdForLesson(lessonId);
    if (!courseId) return false;
    return this.entitlements.hasCourseAccess(userId, courseId);
  }

  private async courseIdForLesson(lessonId: string): Promise<string | null> {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      select: { topic: { select: { chapter: { select: { subject: { select: { courseId: true } } } } } } },
    });
    return lesson?.topic.chapter.subject.courseId ?? null;
  }
}

/** Last-7-calendar-days activity flags (oldest first) — shared with
 *  ReadinessService's "Consistency" dimension so both read the exact same
 *  definition of an "active day". */
export function computeStreakWeek(progress: { lastAccessedAt: Date }[]): boolean[] {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const today = startOfDay(new Date());
  const dayKeys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    dayKeys.push(d.toISOString().slice(0, 10));
  }
  const activeDays = new Set(progress.map((pr) => startOfDay(pr.lastAccessedAt).toISOString().slice(0, 10)));
  return dayKeys.map((k) => activeDays.has(k));
}

/** Consecutive days (ending today or yesterday) with any learning activity. */
function streakDays(dates: Date[]): number {
  if (dates.length === 0) return 0;
  const days = new Set(dates.map((d) => d.toISOString().slice(0, 10)));
  let streak = 0;
  const cursor = new Date();
  // Allow the streak to count from today or yesterday.
  if (!days.has(cursor.toISOString().slice(0, 10))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function maskId(value: string): string {
  return value.length > 4 ? `••••${value.slice(-4)}` : '••••';
}
