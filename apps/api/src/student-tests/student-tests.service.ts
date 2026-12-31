import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { AttemptResult, MistakeType, SaveAnswer, StartAttemptResponse, StudentTestListItem } from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { assertPlanOpen, planEnded } from '../billing/student-plan-access';
import { opensExam } from '../billing/student-plan.util';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { EntitlementService } from '../payments/entitlement.service';
import { AppError } from '../common/errors/app-error';
import { isResponseCorrect } from '../question-bank/answer-shape';
import { classifyMistake } from './mistake-classifier';
import { LEGACY_RETEST_STAGES, LEGACY_RETEST_GAPS_MS, RETEST_STAGES, RETEST_GAPS_MS } from './mistake-retest.service';

const FULL_VERSION_INCLUDE = Prisma.validator<Prisma.TestVersionDefaultArgs>()({
  include: {
    test: { select: { orgId: true, examId: true, courseId: true, freeDemo: true } },
    sections: {
      orderBy: { sequence: 'asc' },
      include: {
        questions: {
          orderBy: { sequence: 'asc' },
          include: { questionVersion: { include: { question: { include: { subject: true, concepts: true } } } } },
        },
      },
    },
  },
});
type FullVersion = Prisma.TestVersionGetPayload<typeof FULL_VERSION_INCLUDE>;

@Injectable()
export class StudentTestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly features: FeatureFlagsService,
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  /** A test's owning institute (Test.orgId, set from the creator's org at
   *  creation time) determines who can see/attempt it once published: an
   *  org-owned test is "assigned" to that institute's own enrolled students
   *  only, never to unaffiliated students or a different institute's — the
   *  same tenant-isolation rule already applied to institute course pricing
   *  (courses.service.ts's qualifiesForInstitute). A platform-owned test
   *  (orgId null, e.g. Content Admin's own tests) stays visible to everyone,
   *  same as a platform-owned course. */
  private orgScopeFilter(p: Principal) {
    return p.orgId ? { OR: [{ orgId: null }, { orgId: p.orgId }] } : { orgId: null };
  }

  async listTests(p: Principal): Promise<StudentTestListItem[]> {
    const studentId = this.studentId(p);
    const tests = await this.prisma.testVersion.findMany({
      where: { status: 'PUBLISHED', test: this.orgScopeFilter(p) },
      include: {
        test: { select: { titleHi: true, titleEn: true, type: true, examId: true, courseId: true, orgId: true, freeDemo: true } },
        sections: { select: { _count: { select: { questions: true } } } },
      },
      orderBy: { publishedAt: 'desc' },
      take: 100,
    });

    // Single-attempt policy (see startAttempt()): once completed, a test can
    // never be restarted, so the list needs to know which ones already have a
    // finished attempt to show "View results" instead of "Start test".
    const completedAttempts = await this.prisma.attempt.findMany({
      where: {
        studentId,
        testVersionId: { in: tests.map((tv) => tv.id) },
        status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] },
      },
      orderBy: { submittedAt: 'desc' },
      select: { id: true, testVersionId: true },
    });
    const completedByVersion = new Map<string, string>();
    for (const a of completedAttempts) {
      if (!completedByVersion.has(a.testVersionId)) completedByVersion.set(a.testVersionId, a.id);
    }

    // Batch access check: one entitlements fetch covers every test in the
    // list, instead of a per-test round trip (there could be up to 100
    // here). Mirrors the direct-course-or-subscription duality in
    // EntitlementService.hasCourseAccess/hasExamAccess, just computed
    // in-memory across the whole batch instead of per call.
    const now = new Date();
    const activeEntitlements = await this.prisma.entitlement.findMany({
      where: { userId: studentId, status: 'ACTIVE', OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      select: { courseId: true, testId: true, product: { select: { kind: true, examId: true } } },
    });
    const directCourseIds = new Set(activeEntitlements.filter((e) => e.courseId).map((e) => e.courseId as string));
    const directTestIds = new Set(activeEntitlements.filter((e) => e.testId).map((e) => e.testId as string));
    const hasProSubscription = activeEntitlements.some((e) => e.product.kind === 'SUBSCRIPTION' && e.product.examId === null);
    const plusExamIds = new Set(
      activeEntitlements.filter((e) => e.product.kind === 'SUBSCRIPTION' && e.product.examId !== null).map((e) => e.product.examId as string),
    );
    const plan = await this.entitlements.planExams(studentId);
    const ended = await planEnded(this.prisma, this.features, studentId);
    const inPlanSubject = await this.entitlements.testsOfPlanSubject(studentId, tests.map((tv) => tv.id));
    const isAccessible = (test: { id: string; courseId: string | null; examId: string; orgId: string | null; freeDemo: boolean }) =>
      (test.freeDemo && !ended) ||
      directTestIds.has(test.id) ||
      (test.courseId !== null && directCourseIds.has(test.courseId)) ||
      hasProSubscription ||
      plusExamIds.has(test.examId) ||
      (test.orgId === null && opensExam(plan, test.examId));

    return tests
      // A test with no questions can't actually be taken — never offer it
      // to a student (the admin side still shows it, with why it's hidden).
      .filter((tv) => tv.sections.reduce((n, s) => n + s._count.questions, 0) > 0)
      .map((tv) => ({
        testVersionId: tv.id,
        titleHi: tv.test.titleHi,
        titleEn: tv.test.titleEn,
        type: tv.test.type,
        durationMinutes: tv.durationMinutes,
        questionCount: tv.sections.reduce((n, s) => n + s._count.questions, 0),
        completedAttemptId: completedByVersion.get(tv.id) ?? null,
        accessible: inPlanSubject.has(tv.id) || isAccessible({ id: tv.testId, courseId: tv.test.courseId, examId: tv.test.examId, orgId: tv.test.orgId, freeDemo: tv.test.freeDemo }),
        dueAt: tv.availableTo ? tv.availableTo.toISOString() : null,
        fromInstitute: tv.test.orgId !== null,
      }));
  }

  async startAttempt(p: Principal, testVersionId: string): Promise<StartAttemptResponse> {
    const studentId = this.studentId(p);
    const tv = await this.loadFullVersion(testVersionId);
    if (tv.status !== 'PUBLISHED') throw AppError.notFound('Test is not available.');
    // Same tenant-isolation rule as listTests() — not just hidden from the
    // list, actually unattemptable by a student outside the owning institute
    // (or with no institute at all), even if they already have the id.
    if (tv.test.orgId && tv.test.orgId !== p.orgId) throw AppError.notFound('Test is not available.');

    // Free-tier gate: freeDemo tests are attemptable with zero entitlements;
    // everything else needs a direct purchase of the linked course (if any)
    // or a Plus/Pro subscription covering this test's exam. Same pattern as
    // the lesson-playback gate in student.service.ts.
    const hasAccess =
      (await this.entitlements.hasTestAccess(studentId, tv.testId)) ||
      (tv.test.courseId !== null && (await this.entitlements.hasCourseAccess(studentId, tv.test.courseId))) ||
      (await this.entitlements.hasExamAccess(studentId, tv.test.examId, tv.test.orgId)) ||
      (await this.entitlements.testsOfPlanSubject(studentId, [testVersionId])).has(testVersionId);
    if (!hasAccess) {
      // A test already running can be finished.
      const running = await this.prisma.attempt.count({ where: { studentId, testVersionId, status: 'IN_PROGRESS', expiresAt: { gt: new Date() } } });
      if (!running) await assertPlanOpen(this.prisma, this.features, studentId);
      if (!tv.test.freeDemo) throw AppError.entitlementRequired();
    }

    const now = Date.now();
    if (tv.availableFrom && tv.availableFrom.getTime() > now) throw AppError.conflict('Test has not opened yet.');
    if (tv.availableTo && tv.availableTo.getTime() < now) throw AppError.conflict('Test window has closed.');

    const attempt = await this.resolveAttempt(studentId, testVersionId, tv, now);

    const sections = tv.sections.map((s) => ({
      id: s.id,
      nameHi: s.nameHi,
      nameEn: s.nameEn,
      questions: maybeShuffle(s.questions, tv.randomizeQuestions).map((tq) => ({
        questionVersionId: tq.questionVersionId,
        type: tq.questionVersion.type,
        textHi: tq.questionVersion.textHi,
        textEn: tq.questionVersion.textEn,
        // options WITHOUT correctAnswer/explanation — never leaked before release
        options: sanitizeOptions(tq.questionVersion.options, tv.randomizeOptions),
        marks: tq.marks ?? tq.questionVersion.marks,
        negativeMarks: tv.negativeMarking ? (tq.negativeMarks ?? tq.questionVersion.negativeMarks) : 0,
      })),
    }));

    return { attemptId: attempt.id, expiresAt: attempt.expiresAt.toISOString(), durationMinutes: tv.durationMinutes, sections };
  }

  async saveAnswer(p: Principal, attemptId: string, questionVersionId: string, dto: SaveAnswer) {
    const studentId = this.studentId(p);
    const attempt = await this.prisma.attempt.findFirst({ where: { id: attemptId, studentId } });
    if (!attempt) throw AppError.notFound('Attempt not found.');
    if (attempt.status !== 'IN_PROGRESS') throw AppError.conflict('Attempt already submitted.');
    if (attempt.expiresAt.getTime() < Date.now()) throw AppError.conflict('Time is up.');

    await this.prisma.attemptAnswer.upsert({
      where: { attemptId_questionVersionId: { attemptId, questionVersionId } },
      update: { response: dto.response as object, markedForReview: dto.markedForReview ?? false, sequenceNo: dto.sequenceNo, timeSpentMs: dto.timeSpentMs },
      create: { attemptId, questionVersionId, response: dto.response as object, markedForReview: dto.markedForReview ?? false, sequenceNo: dto.sequenceNo, timeSpentMs: dto.timeSpentMs },
    });
    return { saved: true };
  }

  async submit(p: Principal, attemptId: string): Promise<AttemptResult> {
    const studentId = this.studentId(p);
    const attempt = await this.prisma.attempt.findFirst({ where: { id: attemptId, studentId } });
    if (!attempt) throw AppError.notFound('Attempt not found.');
    if (attempt.status !== 'IN_PROGRESS') return this.result(p, attemptId);

    const tv = await this.loadFullVersion(attempt.testVersionId);
    const answers = await this.prisma.attemptAnswer.findMany({ where: { attemptId } });
    const answerByQ = new Map(answers.map((a) => [a.questionVersionId, a]));

    // Pre-submission concept mastery (Mistake Coach) — read BEFORE this
    // submission's own mastery upserts below mutate it, so "usually strong/
    // weak on this concept" reflects history prior to this attempt, not
    // including it.
    const allConceptIds = new Set<string>();
    for (const section of tv.sections) for (const tq of section.questions) for (const qc of tq.questionVersion.question.concepts) allConceptIds.add(qc.conceptId);
    const preMasteries = allConceptIds.size
      ? await this.prisma.studentConceptMastery.findMany({ where: { studentId, conceptId: { in: [...allConceptIds] } } })
      : [];
    const preMasteryByConcept = new Map(preMasteries.map((m) => [m.conceptId, m]));
    const totalQuestions = tv.sections.reduce((n, s) => n + s.questions.length, 0);
    const parTimeMs = totalQuestions > 0 ? Math.round((tv.durationMinutes * 60_000) / totalQuestions) : 0;

    let score = 0;
    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;
    const perAnswerUpdates: { id: string; isCorrect: boolean; awarded: number; mistakeType: MistakeType | null; conceptIds: string[] }[] = [];
    // Concept-mastery signal (Exam Readiness OS): one row per answered
    // question's linked concept(s) — a question can map to multiple concepts.
    const conceptUpdates: { conceptId: string; isCorrect: boolean }[] = [];
    // Per-subject rollup for the Reports feature — same per-answered-question
    // grain as conceptUpdates above, aggregated by subjectId before writing
    // (a test can have many questions in the same subject; one upsert per
    // subject, not one per question).
    const subjectDeltas = new Map<string, { attempts: number; correct: number }>();

    for (const section of tv.sections) {
      for (const tq of section.questions) {
        const qv = tq.questionVersion;
        const marks = tq.marks ?? qv.marks;
        const neg = tv.negativeMarking ? (tq.negativeMarks ?? qv.negativeMarks) : 0;
        const ans = answerByQ.get(qv.id);
        const responded = ans && ans.response !== null && ans.response !== undefined;
        if (!responded) {
          unanswered += 1;
          continue;
        }
        const ok = isResponseCorrect(qv.type, qv.correctAnswer, ans!.response);
        const awarded = ok ? marks : -neg;
        score += awarded;
        if (ok) correct += 1;
        else incorrect += 1;
        const mistakeType = ok
          ? null
          : classifyMistake({
              timeSpentMs: ans!.timeSpentMs,
              concepts: qv.question.concepts.map((c) => c.conceptId),
              preMasteryByConcept,
              parTimeMs,
            });
        perAnswerUpdates.push({ id: ans!.id, isCorrect: ok, awarded, mistakeType, conceptIds: qv.question.concepts.map((c) => c.conceptId) });
        for (const qc of qv.question.concepts) conceptUpdates.push({ conceptId: qc.conceptId, isCorrect: ok });
        const subjectDelta = subjectDeltas.get(qv.question.subjectId) ?? { attempts: 0, correct: 0 };
        subjectDelta.attempts += 1;
        if (ok) subjectDelta.correct += 1;
        subjectDeltas.set(qv.question.subjectId, subjectDelta);
      }
    }

    const answeredTotal = correct + incorrect;
    const accuracy = answeredTotal ? Math.round((correct / answeredTotal) * 100) : 0;
    const autoSubmitted = attempt.expiresAt.getTime() < Date.now();
    const now = new Date();
    const adaptiveMastery = await this.features.isOn('adaptive_mastery', p);
    const firstRetestStage = adaptiveMastery ? RETEST_STAGES[0]! : LEGACY_RETEST_STAGES[0]!;
    const firstRetestGapMs = adaptiveMastery ? RETEST_GAPS_MS[0]! : LEGACY_RETEST_GAPS_MS[0]!;

    // Concept-mastery upserts run in the SAME transaction as the score write.
    // submit() short-circuits to a cached result for any non-IN_PROGRESS
    // attempt (see the early return above), so once the attempt is marked
    // SUBMITTED there is no later retry path that could redo a mastery update
    // dropped by a partial failure — it must all commit atomically or not at all.
    await this.prisma.$transaction([
      this.prisma.attempt.update({
        where: { id: attemptId },
        data: {
          status: autoSubmitted ? 'AUTO_SUBMITTED' : 'SUBMITTED',
          submittedAt: new Date(),
          score,
          correctCount: correct,
          incorrectCount: incorrect,
          unansweredCount: unanswered,
          accuracy,
        },
      }),
      ...perAnswerUpdates.map((u) =>
        this.prisma.attemptAnswer.update({ where: { id: u.id }, data: { isCorrect: u.isCorrect, awarded: u.awarded, mistakeType: u.mistakeType } }),
      ),
      // Each linked concept gets its own upsert (not batched into one write) —
      // a question can map to several concepts, and each needs an independent
      // attemptsCount/correctCount increment.
      ...conceptUpdates.map((cu) =>
        this.prisma.studentConceptMastery.upsert({
          where: { studentId_conceptId: { studentId, conceptId: cu.conceptId } },
          create: { studentId, conceptId: cu.conceptId, attemptsCount: 1, correctCount: cu.isCorrect ? 1 : 0, lastPracticedAt: now },
          update: { attemptsCount: { increment: 1 }, correctCount: { increment: cu.isCorrect ? 1 : 0 }, lastPracticedAt: now },
        }),
      ),
      // AT-07/AU-04 — schedule the ladder's first re-test checkpoint for
      // every classified wrong answer that names at least one concept
      // (nothing to re-test against otherwise). The tutor's get_due_retests
      // tool reads these later.
      ...perAnswerUpdates
        .filter((u) => u.mistakeType && u.conceptIds.length > 0)
        .map((u) =>
          this.prisma.mistakeRetest.create({
            data: {
              studentId,
              attemptAnswerId: u.id,
              conceptIds: u.conceptIds,
              mistakeType: u.mistakeType!,
              wrongAt: now,
              stage: firstRetestStage,
              nextDueAt: new Date(now.getTime() + firstRetestGapMs),
            },
          }),
        ),
      // Reports feature rollups — lifetime snapshot (one row/student) and
      // per-subject accuracy (one row/student/subject), both incrementally
      // upserted here so institution/platform reports are cheap groupBy
      // queries over these small tables, never a live loop over attempts.
      // orgId is the STUDENT's own org (p.orgId), not the test's org —
      // matches institutionOverview/atRiskStudents' existing User.orgId scope.
      this.prisma.studentPerformanceSnapshot.upsert({
        where: { studentId },
        create: {
          studentId,
          orgId: p.orgId ?? null,
          totalAttempts: 1,
          totalQuestionsAnswered: correct + incorrect,
          totalCorrect: correct,
          totalScore: score,
          totalMaxScore: attempt.maxScore,
          lastAttemptAt: now,
        },
        update: {
          orgId: p.orgId ?? null,
          totalAttempts: { increment: 1 },
          totalQuestionsAnswered: { increment: correct + incorrect },
          totalCorrect: { increment: correct },
          totalScore: { increment: score },
          totalMaxScore: { increment: attempt.maxScore },
          lastAttemptAt: now,
        },
      }),
      ...Array.from(subjectDeltas, ([subjectId, d]) =>
        this.prisma.studentSubjectPerformance.upsert({
          where: { studentId_subjectId: { studentId, subjectId } },
          create: { studentId, subjectId, orgId: p.orgId ?? null, attemptsCount: d.attempts, correctCount: d.correct },
          update: { orgId: p.orgId ?? null, attemptsCount: { increment: d.attempts }, correctCount: { increment: d.correct } },
        }),
      ),
    ]);

    return this.result(p, attemptId);
  }

  async result(p: Principal, attemptId: string): Promise<AttemptResult> {
    const studentId = this.studentId(p);
    const attempt = await this.prisma.attempt.findFirst({ where: { id: attemptId, studentId } });
    if (!attempt) throw AppError.notFound('Attempt not found.');
    const tv = await this.loadFullVersion(attempt.testVersionId);
    if (p.suspendedOrgId && tv.test.orgId === p.suspendedOrgId) throw AppError.notFound('Attempt not found.');
    const released = this.isReleased(tv.resultRelease, tv.availableTo, attempt.status);

    // subject-wise analysis
    const answers = await this.prisma.attemptAnswer.findMany({ where: { attemptId } });
    const answerByQ = new Map(answers.map((a) => [a.questionVersionId, a]));
    const bySubject = new Map<string, { correct: number; total: number }>();
    const questions: NonNullable<AttemptResult['questions']> = [];

    for (const section of tv.sections) {
      for (const tq of section.questions) {
        const qv = tq.questionVersion;
        const subject = qv.question.subject.nameEn;
        const agg = bySubject.get(subject) ?? { correct: 0, total: 0 };
        agg.total += 1;
        const ans = answerByQ.get(qv.id);
        if (ans?.isCorrect) agg.correct += 1;
        bySubject.set(subject, agg);
        if (released) {
          questions.push({
            questionVersionId: qv.id,
            type: qv.type,
            textHi: qv.textHi,
            textEn: qv.textEn,
            // Same deterministic shuffle as startAttempt() showed, so the
            // review's option order matches what the student actually saw.
            options: sanitizeOptions(qv.options, tv.randomizeOptions),
            response: ans?.response ?? null,
            isCorrect: ans?.isCorrect ?? null,
            awarded: ans?.awarded ?? null,
            mistakeType: ans?.mistakeType ?? null,
            correctAnswer: qv.correctAnswer,
            explanationHi: qv.explanationHi,
            explanationEn: qv.explanationEn,
          });
        }
      }
    }

    // Rank + percentile across all submitted attempts for this test version.
    const submitted = attempt.status !== 'IN_PROGRESS';
    const myScore = attempt.score ?? 0;
    let rank: number | null = null;
    let percentile: number | null = null;
    let totalAttempts = 0;
    if (submitted) {
      const peers = await this.prisma.attempt.findMany({
        where: { testVersionId: attempt.testVersionId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] } },
        select: { score: true },
      });
      totalAttempts = peers.length;
      const higher = peers.filter((pr) => (pr.score ?? 0) > myScore).length;
      const lower = peers.filter((pr) => (pr.score ?? 0) < myScore).length;
      rank = higher + 1;
      percentile = totalAttempts > 1 ? Math.round((lower / totalAttempts) * 100) : null;
    }

    // Pass/fail against the configured passing score (% of maxScore).
    const passingScore = tv.passingScore ?? null;
    const passed =
      passingScore != null && attempt.maxScore > 0 && submitted
        ? (myScore / attempt.maxScore) * 100 >= passingScore
        : null;

    return {
      status: attempt.status,
      score: attempt.score ?? 0,
      maxScore: attempt.maxScore,
      correctCount: attempt.correctCount,
      incorrectCount: attempt.incorrectCount,
      unansweredCount: attempt.unansweredCount,
      accuracy: attempt.accuracy ?? 0,
      released,
      passingScore,
      passed,
      rank,
      percentile,
      totalAttempts,
      subjectAnalysis: [...bySubject.entries()].map(([subject, v]) => ({ subject, correct: v.correct, total: v.total })),
      questions: released ? questions : undefined,
    };
  }

  /** Resolve (resume-or-create) the attempt to serve, atomically enough that
   *  two concurrent start calls for the same student+test — e.g. React
   *  StrictMode's double-effect in dev, a double-click, or a duplicate tab —
   *  can never both create a fresh attempt. Without Serializable isolation,
   *  two transactions can each read "no active/completed attempt yet" before
   *  either commits its INSERT, producing two IN_PROGRESS rows — one of
   *  which then silently bypasses the single-attempt policy the next time the
   *  student opens the test. On a serialization failure we simply retry once:
   *  the losing transaction's INSERT can just re-read the winner's now-committed
   *  row and resume it. */
  private async resolveAttempt(studentId: string, testVersionId: string, tv: FullVersion, now: number, retried = false): Promise<{ id: string; expiresAt: Date }> {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const active = await tx.attempt.findFirst({
            where: { studentId, testVersionId, status: 'IN_PROGRESS', expiresAt: { gt: new Date() } },
          });
          if (active) return active;

          // Single-attempt policy: once a test has been submitted, it can
          // never be restarted — the student can only view their result from
          // here on. This takes priority over (and effectively supersedes)
          // attemptLimit, which only bounded *retries* under the old
          // multi-attempt model.
          const completed = await tx.attempt.findFirst({
            where: { studentId, testVersionId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] } },
          });
          if (completed) throw AppError.conflict('You have already completed this test — it cannot be retaken.');
          if (tv.attemptLimit) {
            const used = await tx.attempt.count({ where: { studentId, testVersionId } });
            if (used >= tv.attemptLimit) throw AppError.conflict('Attempt limit reached.');
          }
          return tx.attempt.create({
            data: {
              studentId,
              testVersionId,
              status: 'IN_PROGRESS',
              expiresAt: new Date(now + tv.durationMinutes * 60_000),
              maxScore: this.computeMaxScore(tv),
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (e) {
      if (!retried && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034') {
        return this.resolveAttempt(studentId, testVersionId, tv, now, true);
      }
      throw e;
    }
  }

  private isReleased(policy: string, availableTo: Date | null, status: string): boolean {
    if (status === 'IN_PROGRESS') return false;
    if (policy === 'IMMEDIATE') return true;
    if (policy === 'AFTER_WINDOW') return availableTo ? availableTo.getTime() < Date.now() : true;
    return false; // MANUAL
  }

  private computeMaxScore(tv: FullVersion): number {
    let total = 0;
    for (const s of tv.sections) for (const tq of s.questions) total += tq.marks ?? tq.questionVersion.marks;
    return total;
  }

  private async loadFullVersion(testVersionId: string): Promise<FullVersion> {
    const tv = await this.prisma.testVersion.findUnique({ where: { id: testVersionId }, ...FULL_VERSION_INCLUDE });
    if (!tv) throw AppError.notFound('Test not found.');
    return tv;
  }
}

function maybeShuffle<T>(arr: T[], shuffle: boolean): T[] {
  if (!shuffle) return arr;
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(((i + 1) * hashByIndex(i)) % (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
// Deterministic pseudo-shuffle offset (avoids Math.random per env constraints in workers/tests).
function hashByIndex(i: number): number {
  const x = Math.sin(i + 1) * 10000;
  return Math.abs(x - Math.floor(x));
}

function sanitizeOptions(options: unknown, shuffle: boolean): { key: string; hi?: string; en?: string }[] {
  const opts = Array.isArray(options) ? (options as { key: string; hi?: string; en?: string }[]) : [];
  const mapped = opts.map((o) => ({ key: o.key, hi: o.hi, en: o.en }));
  return maybeShuffle(mapped, shuffle);
}
