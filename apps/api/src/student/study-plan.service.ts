import type { Prisma } from '@prisma/client';
import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type {
  BuiltPlan,
  BuiltPlanPreview,
  BuiltPlanWeek,
  BulkCustomTopics,
  CustomTopicInput,
  CustomTopicView,
  MistakeType,
  PlanItemView,
  StudyPlanAccessStatus,
  StudyPlanDay,
  UpdateCustomTopic,
  WeakTopic,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/errors/app-error';
import { visibleLesson } from '../common/suspended-org.util';
import type { PlanExams } from '../billing/student-plan.util';
import { EntitlementService } from '../payments/entitlement.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { layOutPlan, type PlanSlot, type PlanTest, type PlanUnit } from './built-plan';
import { openTopics, topicMatcher } from './topic-match';

const DEFAULT_HORIZON_DAYS = 14;
/** Flat per-topic session length for a self-learner's path — the prototype's
 *  own "15 minutes a day" framing, not derived from dailyStudyMinutes (that
 *  field belongs to the job-exam onboarding flow; see generate()'s
 *  learningGoal branch). */
const SELF_LEARNING_SESSION_MINUTES = 15;
const DEFAULT_LESSON_MINUTES = 20;
/** A plan up to a date is laid out in full but saved four weeks at a time, and
 *  carried on after three. That keeps it in step with what was really done. */
const BUILT_SAVED_DAYS = 28;
const BUILT_REFRESH_DAYS = 21;
const MISTAKE_DRILL_MIN_EVIDENCE = 3;
/** Free-tier cap on student-authored topics — the independent-study-plan
 *  feature itself stays reachable with zero entitlement (see generate()'s own
 *  comments), but using it beyond a one-module-sized trial requires the same
 *  platform SUBSCRIPTION Product every other "allAccess" check already reads
 *  (EntitlementService.accessibleExamIds) rather than a new billing concept. */
const FREE_CUSTOM_TOPIC_LIMIT = 3;
/** Shared with MistakeDnaService so both read the same "recent" window. */
export const MISTAKE_LOOKBACK_DAYS = 14;
/** Tie-break order when two mistake types are equally common. */
const MISTAKE_TYPE_PRIORITY: MistakeType[] = ['CONCEPT_GAP', 'SLOW_CALCULATION', 'GUESSING', 'MISREAD'];

/** The plan's day boundary follows the student's own calendar day in
 *  Asia/Kolkata (matching the dashboard's `Intl.DateTimeFormat(...,
 *  {timeZone: 'Asia/Kolkata'})` reading of "today"), not UTC's — UTC and IST
 *  disagree on the calendar date for over five hours a day (UTC 18:30-24:00,
 *  i.e. IST past midnight), which used to make "today" here and on the
 *  dashboard point at different days during that window. */
export function startOfDay(d: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = Number(parts.find((p) => p.type === 'year')!.value);
  const m = Number(parts.find((p) => p.type === 'month')!.value);
  const day = Number(parts.find((p) => p.type === 'day')!.value);
  return new Date(Date.UTC(y, m - 1, day));
}
function addDays(d: Date, n: number): Date {
  const copy = new Date(d);
  copy.setUTCDate(copy.getUTCDate() + n);
  return copy;
}

/**
 * The persisted, trackable study plan — replaces the dashboard's previous
 * ad-hoc "next 5 incomplete lessons" query with a real entity: day-by-day
 * items with completion state and history. One ACTIVE plan per student;
 * regenerating abandons the old plan rather than deleting it, so "planned vs.
 * actually done" stays queryable forever.
 */
@Injectable()
export class StudyPlanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly features: FeatureFlagsService,
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  /** Same "allAccess" signal every other platform-subscription check already
   *  reads — a course-only entitlement does NOT set this, only a SUBSCRIPTION
   *  Product with examId: null does, so an institute student who merely
   *  bought one course is still gated here same as anyone else; this feature
   *  is sold separately from any single course. */
  private async hasActiveSubscription(studentId: string): Promise<boolean> {
    const { allAccess, plan } = await this.entitlements.accessibleExamIds(studentId);
    return allAccess || plan.all;
  }

  /** With `my_subjects` on, a student's own topics are free and unlimited. */
  private async ownTopicsUnlocked(p: Principal): Promise<boolean> {
    return (await this.features.isOn('my_subjects', p)) || this.hasActiveSubscription(p.userId);
  }

  /** Gates the interactive actions (mark done/skipped, reschedule) on a
   *  CUSTOM item once the student has used their full free topic allowance —
   *  the schedule itself stays visible either way (see generate()), only
   *  acting on it is paywalled, so the free tier proves the value before
   *  asking to pay rather than hiding it. */
  private async assertCustomActionAllowed(p: Principal): Promise<void> {
    const [count, unlocked] = await Promise.all([
      this.prisma.customTopic.count({ where: { studentId: p.userId, deletedAt: null } }),
      this.ownTopicsUnlocked(p),
    ]);
    if (count >= FREE_CUSTOM_TOPIC_LIMIT && !unlocked) {
      throw AppError.subscriptionRequired('Subscribe to track progress on your own study plan.');
    }
  }

  /** Android apps already installed show their limit and lock unless
   *  hasActiveSubscription is true, so it also means "no limit here". */
  async accessStatus(p: Principal): Promise<StudyPlanAccessStatus> {
    const studentId = this.studentId(p);
    const [customTopicCount, hasActiveSubscription] = await Promise.all([
      this.prisma.customTopic.count({ where: { studentId, deletedAt: null } }),
      this.ownTopicsUnlocked(p),
    ]);
    return { hasActiveSubscription, freeTopicLimit: FREE_CUSTOM_TOPIC_LIMIT, customTopicCount };
  }

  async today(p: Principal): Promise<StudyPlanDay> {
    const studentId = this.studentId(p);
    const plan = await this.activeOrGenerate(studentId);
    return this.dayView(plan.id, startOfDay(new Date()), p);
  }

  async week(p: Principal): Promise<StudyPlanDay[]> {
    const studentId = this.studentId(p);
    const plan = await this.activeOrGenerate(studentId);
    const today = startOfDay(new Date());
    const days: StudyPlanDay[] = [];
    for (let i = 0; i < 7; i++) days.push(await this.dayView(plan.id, addDays(today, i), p));
    return days;
  }

  async markItem(p: Principal, itemId: string, status: 'DONE' | 'SKIPPED'): Promise<PlanItemView> {
    const studentId = this.studentId(p);
    const item = await this.prisma.planItem.findUnique({ where: { id: itemId }, include: { plan: true } });
    if (!item || item.plan.studentId !== studentId) throw AppError.notFound('Plan item not found.');
    if (item.kind === 'CUSTOM') await this.assertCustomActionAllowed(p);
    await this.prisma.planItem.update({
      where: { id: itemId },
      data: { status, completedAt: status === 'DONE' ? new Date() : null },
    });
    // A self-learner's WEAK_TOPIC_DRILL item IS their personal path's entry
    // for this topic (see generate()'s learningGoal branch) — mark the
    // durable LearningPathTopic row done too, so a later regenerate doesn't
    // re-schedule it. No-op for every job-exam student: they have no
    // LearningPathTopic rows, so this matches zero.
    if (status === 'DONE' && item.kind === 'WEAK_TOPIC_DRILL' && item.topicId) {
      await this.prisma.learningPathTopic.updateMany({ where: { studentId, topicId: item.topicId }, data: { status: 'COMPLETED' } });
    }
    const day = await this.dayView(item.planId, item.scheduledFor, p);
    const view = day.items.find((i) => i.id === itemId);
    if (!view) throw AppError.notFound('Plan item not found.');
    return view;
  }

  /** Moves a PENDING item to a new date: creates a fresh PENDING item there
   *  (linked back via rescheduledFromId) and marks the source RESCHEDULED —
   *  keeps the source as real history rather than mutating it in place. */
  async reschedule(p: Principal, itemId: string, toDate: string): Promise<PlanItemView> {
    const studentId = this.studentId(p);
    const item = await this.prisma.planItem.findUnique({ where: { id: itemId }, include: { plan: true } });
    if (!item || item.plan.studentId !== studentId) throw AppError.notFound('Plan item not found.');
    if (item.status !== 'PENDING') throw AppError.conflict('Only a pending item can be rescheduled.');
    if (item.kind === 'CUSTOM') await this.assertCustomActionAllowed(p);

    const scheduledFor = startOfDay(new Date(toDate));
    const created = await this.prisma.$transaction(async (tx) => {
      const next = await tx.planItem.create({
        data: {
          planId: item.planId,
          scheduledFor,
          sequence: 0,
          lessonId: item.lessonId,
          topicId: item.topicId,
          conceptId: item.conceptId,
          customTopicId: item.customTopicId,
          testId: item.testId,
          revision: item.revision,
          triggerMistakeType: item.triggerMistakeType,
          kind: item.kind,
          estimatedMinutes: item.estimatedMinutes,
          rescheduledFromId: item.id,
        },
      });
      await tx.planItem.update({ where: { id: item.id }, data: { status: 'RESCHEDULED' } });
      return next;
    });
    const day = await this.dayView(item.planId, scheduledFor, p);
    const view = day.items.find((i) => i.id === created.id);
    if (!view) throw AppError.notFound('Plan item not found.');
    return view;
  }

  /** Manual regenerate — abandons the current plan and builds a fresh one
   *  from the student's latest goals/progress/weak-topics. Also the trigger
   *  used right after a goal edit, so a changed goal reflects immediately. */
  async regenerate(p: Principal): Promise<StudyPlanDay> {
    const studentId = this.studentId(p);
    await this.generate(studentId);
    return this.today(p);
  }

  /** Revision linking: auto-schedules one extra CUSTOM slot for a topic a
   *  student just got a question wrong on in a personal quiz — the same
   *  self-correcting loop WEAK_TOPIC_DRILL already gives catalog content
   *  (see generate()'s own doc comment), extended to a student's own
   *  topics. Called from PersonalQuizzesService.submitAttempt(), not a
   *  student-facing endpoint of its own. Deduplicates against an
   *  already-pending REVISION slot specifically (scheduled 3+ days out)
   *  so repeated wrong attempts don't pile up duplicates. Deliberately does
   *  NOT look at [today, 3) — that range is where the topic's own normal
   *  first-time occurrence from generate()'s regular bin-packing already
   *  lives, and a naive "any pending slot in the next N days" check matched
   *  that real occurrence and skipped revision-scheduling on every first
   *  wrong answer (caught live: a fresh topic + an immediate wrong quiz
   *  attempt produced revisionScheduledFor: null every time). Returns the
   *  date it scheduled for, or null if skipped (topic deleted, or a
   *  revision slot already exists). */
  async scheduleRevision(studentId: string, customTopicId: string): Promise<string | null> {
    const topic = await this.prisma.customTopic.findFirst({ where: { id: customTopicId, studentId, deletedAt: null } });
    if (!topic) return null;

    const plan = await this.activeOrGenerate(studentId);
    const today = startOfDay(new Date());
    const scheduledFor = addDays(today, 3);
    const horizon = addDays(today, 10);
    const existing = await this.prisma.planItem.findFirst({
      where: { planId: plan.id, customTopicId, status: 'PENDING', scheduledFor: { gte: scheduledFor, lte: horizon } },
    });
    if (existing) return null;

    const last = await this.prisma.planItem.findFirst({ where: { planId: plan.id, scheduledFor }, orderBy: { sequence: 'desc' }, select: { sequence: true } });
    await this.prisma.planItem.create({
      data: {
        planId: plan.id,
        scheduledFor,
        sequence: (last?.sequence ?? -1) + 1,
        lessonId: null,
        topicId: null,
        conceptId: null,
        customTopicId: topic.id,
        triggerMistakeType: null,
        kind: 'CUSTOM',
        estimatedMinutes: topic.estimatedMinutes,
      },
    });
    return scheduledFor.toISOString().slice(0, 10);
  }

  /** Which CustomTopic ids currently have a PENDING/DONE item on the active
   *  plan, or a DONE item on any past plan (completed history survives a
   *  regenerate — see generate()'s own completed-filter comment). Shared by
   *  listCustomTopics()'s `scheduled` flag and generate()'s re-pack filter. */
  private async scheduledCustomTopicIds(studentId: string): Promise<Set<string>> {
    const rows = await this.prisma.planItem.findMany({
      where: { customTopicId: { not: null }, plan: { studentId }, status: { not: 'RESCHEDULED' } },
      select: { customTopicId: true },
    });
    return new Set(rows.map((r) => r.customTopicId!));
  }

  async listCustomTopics(p: Principal): Promise<CustomTopicView[]> {
    const studentId = this.studentId(p);
    const [topics, scheduled] = await Promise.all([
      this.prisma.customTopic.findMany({ where: { studentId, deletedAt: null }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] }),
      this.scheduledCustomTopicIds(studentId),
    ]);
    return topics.map((t) => this.toCustomTopicView(t, scheduled.has(t.id)));
  }

  private toCustomTopicView(t: { id: string; name: string; moduleName: string | null; subject: string | null; noteText: string | null; resourceUrl: string | null; resourceLabel: string | null; estimatedMinutes: number; sequence: number; createdAt: Date }, scheduled: boolean): CustomTopicView {
    return {
      id: t.id,
      name: t.name,
      moduleName: t.moduleName,
      subject: t.subject,
      noteText: t.noteText,
      resourceUrl: t.resourceUrl,
      resourceLabel: t.resourceLabel,
      estimatedMinutes: t.estimatedMinutes,
      sequence: t.sequence,
      scheduled,
      createdAt: t.createdAt.toISOString(),
    };
  }

  /** Class, board and matching RajyaRank topic for a topic being saved.
   *  Nothing while `my_subjects` is off. */
  private async rajyaRankLink(p: Principal) {
    if (!(await this.features.isOn('my_subjects', p))) return () => ({});
    const { classLevel, board, find } = await topicMatcher(this.prisma, p);
    return (name: string, subject?: string | null) => ({ classLevel, board, topicId: find(name, subject)?.topicId ?? null });
  }

  /** Create + immediately regenerate, so a newly-added topic shows up in
   *  Today's Study without a separate "Regenerate" click — same immediacy
   *  precedent as updateGoals(). */
  async createCustomTopic(p: Principal, dto: CustomTopicInput): Promise<CustomTopicView> {
    const studentId = this.studentId(p);
    const count = await this.prisma.customTopic.count({ where: { studentId, deletedAt: null } });
    if (count >= FREE_CUSTOM_TOPIC_LIMIT && !(await this.ownTopicsUnlocked(p))) {
      throw AppError.subscriptionRequired(`Free plan allows up to ${FREE_CUSTOM_TOPIC_LIMIT} topics. Subscribe to add more.`);
    }
    const link = await this.rajyaRankLink(p);
    const topic = await this.prisma.customTopic.create({
      data: {
        studentId,
        name: dto.name,
        moduleName: dto.moduleName ?? null,
        subject: dto.subject || null,
        ...link(dto.name, dto.subject),
        noteText: dto.noteText ?? null,
        resourceUrl: dto.resourceUrl ?? null,
        resourceLabel: dto.resourceLabel ?? null,
        estimatedMinutes: dto.estimatedMinutes ?? 30,
        sequence: count,
      },
    });
    await this.generate(studentId);
    // Bug caught by a live browser walkthrough: hardcoding false here showed
    // "Not yet scheduled" on a topic that generate() just placed in today's
    // plan a moment earlier — recompute for real, same as updateCustomTopic().
    const scheduled = await this.scheduledCustomTopicIds(studentId);
    return this.toCustomTopicView(topic, scheduled.has(topic.id));
  }

  /** Bulk variant for a pasted syllabus list — one topic per line, all under
   *  the same optional module label, one regenerate at the end rather than
   *  per-row. */
  async bulkCreateCustomTopics(p: Principal, dto: BulkCustomTopics): Promise<CustomTopicView[]> {
    const studentId = this.studentId(p);
    const count = await this.prisma.customTopic.count({ where: { studentId, deletedAt: null } });
    if (count + dto.names.length > FREE_CUSTOM_TOPIC_LIMIT && !(await this.ownTopicsUnlocked(p))) {
      throw AppError.subscriptionRequired(`Free plan allows up to ${FREE_CUSTOM_TOPIC_LIMIT} topics total. Subscribe to add more.`);
    }
    const link = await this.rajyaRankLink(p);
    const rows = dto.names.map((name, i) => ({
      studentId,
      name,
      moduleName: dto.moduleName ?? null,
      ...link(name),
      sequence: count + i,
    }));
    await this.prisma.customTopic.createMany({ data: rows });
    await this.generate(studentId);
    return this.listCustomTopics(p);
  }

  async updateCustomTopic(p: Principal, id: string, dto: UpdateCustomTopic): Promise<CustomTopicView> {
    const studentId = this.studentId(p);
    const existing = await this.prisma.customTopic.findFirst({ where: { id, studentId, deletedAt: null } });
    if (!existing) throw AppError.notFound('Topic not found.');
    // A renamed topic can belong to a different RajyaRank topic, or none.
    const renamed = (dto.name !== undefined && dto.name !== existing.name) || (dto.subject !== undefined && (dto.subject || null) !== existing.subject);
    const topicId = renamed ? { topicId: null, ...(await this.rajyaRankLink(p))(dto.name ?? existing.name, dto.subject ?? existing.subject) } : {};
    const topic = await this.prisma.customTopic.update({
      where: { id },
      data: {
        ...topicId,
        ...(dto.subject !== undefined ? { subject: dto.subject || null } : {}),
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.moduleName !== undefined ? { moduleName: dto.moduleName } : {}),
        ...(dto.noteText !== undefined ? { noteText: dto.noteText } : {}),
        ...(dto.resourceUrl !== undefined ? { resourceUrl: dto.resourceUrl } : {}),
        ...(dto.resourceLabel !== undefined ? { resourceLabel: dto.resourceLabel } : {}),
        ...(dto.estimatedMinutes !== undefined ? { estimatedMinutes: dto.estimatedMinutes } : {}),
      },
    });
    // A changed title/minutes should be reflected in any still-PENDING slot
    // immediately, same as a goal edit — but don't touch already-DONE history.
    await this.generate(studentId);
    const scheduled = await this.scheduledCustomTopicIds(studentId);
    return this.toCustomTopicView(topic, scheduled.has(topic.id));
  }

  /** Soft delete only — a hard delete would null out customTopicId on any
   *  historical DONE PlanItem (see the FK's onDelete: SetNull) and silently
   *  blank that day's title forever. deletedAt keeps the row (and its title)
   *  resolvable for history while excluding it from future scheduling. */
  async deleteCustomTopic(p: Principal, id: string): Promise<{ deleted: true }> {
    const studentId = this.studentId(p);
    const existing = await this.prisma.customTopic.findFirst({ where: { id, studentId, deletedAt: null } });
    if (!existing) throw AppError.notFound('Topic not found.');
    await this.prisma.customTopic.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.generate(studentId);
    return { deleted: true };
  }

  /** Deterministic weak-area recommendations (§13.3): per-topic accuracy
   *  across the student's submitted attempts, weakest first, with a
   *  subject-level fallback for questions that were never linked to a topic
   *  (e.g. bulk-CSV-imported ones) — otherwise those answers would silently
   *  vanish from weak-area analysis instead of surfacing at a coarser
   *  grain. Pure aggregation, no ML. This is the public read endpoint; plan
   *  generation uses the narrower `weakTopicsForStudent()` below instead
   *  (see its own doc comment for why). */
  async weakTopics(p: Principal): Promise<WeakTopic[]> {
    return this.weakGroupsForStudent(this.studentId(p));
  }

  /** Topic-only aggregation (no subject fallback) — used exclusively by
   *  `generate()` to pick a topic for a WEAK_TOPIC_DRILL plan item.
   *  PlanItem.topicId always names a real Topic elsewhere in this app (it's
   *  looked up via `prisma.topic.findMany` in `dayView()`), so a subject id
   *  can never be substituted in here — that's what makes this a separate,
   *  narrower method from the public-facing `weakGroupsForStudent()` rather
   *  than the same list filtered by `kind === 'topic'`. */
  private async weakTopicsForStudent(studentId: string): Promise<{ topicId: string; nameHi: string; nameEn: string; correct: number; total: number; accuracy: number }[]> {
    const attempts = await this.prisma.attempt.findMany({
      where: { studentId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] } },
      select: { id: true },
    });
    if (!attempts.length) return [];

    const answers = await this.prisma.attemptAnswer.findMany({
      where: { attemptId: { in: attempts.map((a) => a.id) } },
      select: { questionVersionId: true, isCorrect: true },
    });
    if (!answers.length) return [];

    const qvIds = [...new Set(answers.map((a) => a.questionVersionId))];
    const qvs = await this.prisma.questionVersion.findMany({
      where: { id: { in: qvIds } },
      select: { id: true, question: { select: { topicId: true } } },
    });
    const topicByQv = new Map(qvs.map((q) => [q.id, q.question.topicId] as const));

    const agg = new Map<string, { correct: number; total: number }>();
    for (const a of answers) {
      const topicId = topicByQv.get(a.questionVersionId);
      if (!topicId) continue;
      const g = agg.get(topicId) ?? { correct: 0, total: 0 };
      g.total += 1;
      if (a.isCorrect) g.correct += 1;
      agg.set(topicId, g);
    }
    const topicIds = [...agg.keys()];
    if (!topicIds.length) return [];

    const topics = await this.prisma.topic.findMany({
      where: { id: { in: topicIds } },
      select: { id: true, nameHi: true, nameEn: true },
    });
    const byId = new Map(topics.map((t) => [t.id, t]));

    return topicIds
      .map((id) => {
        const g = agg.get(id)!;
        const t = byId.get(id);
        return {
          topicId: id,
          nameHi: t?.nameHi ?? '',
          nameEn: t?.nameEn ?? '',
          correct: g.correct,
          total: g.total,
          accuracy: g.total ? Math.round((g.correct / g.total) * 100) : 0,
        };
      })
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 10);
  }

  /** Mistake Coach's drill target: over the last MISTAKE_LOOKBACK_DAYS, finds
   *  the single most common mistake type across this student's classified
   *  wrong answers, then the concept with the most occurrences of that type
   *  (fan out per linked concept, same precedent as submit()'s mastery
   *  updates). Requires at least MISTAKE_DRILL_MIN_EVIDENCE occurrences of
   *  that exact (type, concept) pair before returning anything — below that,
   *  there's no reliable signal yet and generate() falls back to its existing
   *  WEAK_TOPIC_DRILL-only behavior. */
  private async topMistakeConceptForStudent(studentId: string): Promise<{ conceptId: string; mistakeType: MistakeType } | null> {
    const cutoff = new Date(Date.now() - MISTAKE_LOOKBACK_DAYS * 86_400_000);
    const attempts = await this.prisma.attempt.findMany({
      where: { studentId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] }, submittedAt: { gte: cutoff } },
      select: { id: true },
    });
    if (!attempts.length) return null;

    const wrong = await this.prisma.attemptAnswer.findMany({
      where: { attemptId: { in: attempts.map((a) => a.id) }, mistakeType: { not: null } },
      select: { questionVersionId: true, mistakeType: true },
    });
    if (!wrong.length) return null;

    const qvIds = [...new Set(wrong.map((w) => w.questionVersionId))];
    const qvs = await this.prisma.questionVersion.findMany({
      where: { id: { in: qvIds } },
      select: { id: true, question: { select: { concepts: { select: { conceptId: true } } } } },
    });
    const conceptsByQv = new Map(qvs.map((q) => [q.id, q.question.concepts.map((c) => c.conceptId)]));

    const typeCounts = new Map<MistakeType, number>();
    const pairCounts = new Map<string, number>(); // `${type}:${conceptId}` -> count
    for (const w of wrong) {
      const type = w.mistakeType!;
      for (const conceptId of conceptsByQv.get(w.questionVersionId) ?? []) {
        typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1);
        const key = `${type}:${conceptId}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
    if (!typeCounts.size) return null;
    const sortedTypes = [...typeCounts.entries()].sort(
      (a, b) => b[1] - a[1] || MISTAKE_TYPE_PRIORITY.indexOf(a[0]) - MISTAKE_TYPE_PRIORITY.indexOf(b[0]),
    );
    const topType = sortedTypes[0]![0];

    let best: { conceptId: string; count: number } | null = null;
    for (const [key, count] of pairCounts) {
      const [type, conceptId] = key.split(':') as [MistakeType, string];
      if (type !== topType) continue;
      if (!best || count > best.count) best = { conceptId, count };
    }
    if (!best || best.count < MISTAKE_DRILL_MIN_EVIDENCE) return null;
    return { conceptId: best.conceptId, mistakeType: topType };
  }

  /** Public-facing weak-area list: topic-level accuracy where the question
   *  has a topic, PLUS a subject-level fallback (`kind: 'subject'`) for
   *  questions that don't — see weakTopics()'s doc comment. */
  private async weakGroupsForStudent(studentId: string): Promise<WeakTopic[]> {
    const attempts = await this.prisma.attempt.findMany({
      where: { studentId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] } },
      select: { id: true },
    });
    if (!attempts.length) return [];

    const answers = await this.prisma.attemptAnswer.findMany({
      where: { attemptId: { in: attempts.map((a) => a.id) } },
      select: { questionVersionId: true, isCorrect: true },
    });
    if (!answers.length) return [];

    const qvIds = [...new Set(answers.map((a) => a.questionVersionId))];
    const qvs = await this.prisma.questionVersion.findMany({
      where: { id: { in: qvIds } },
      select: { id: true, question: { select: { topicId: true, subjectId: true } } },
    });
    const groupByQv = new Map(
      qvs.map((q) => [
        q.id,
        q.question.topicId ? ({ kind: 'topic', id: q.question.topicId } as const) : ({ kind: 'subject', id: q.question.subjectId } as const),
      ]),
    );

    const agg = new Map<string, { kind: 'topic' | 'subject'; id: string; correct: number; total: number }>();
    for (const a of answers) {
      const group = groupByQv.get(a.questionVersionId);
      if (!group) continue;
      const key = `${group.kind}:${group.id}`;
      const g = agg.get(key) ?? { kind: group.kind, id: group.id, correct: 0, total: 0 };
      g.total += 1;
      if (a.isCorrect) g.correct += 1;
      agg.set(key, g);
    }
    if (!agg.size) return [];

    const groups = [...agg.values()];
    const topicIds = groups.filter((g) => g.kind === 'topic').map((g) => g.id);
    const subjectIds = groups.filter((g) => g.kind === 'subject').map((g) => g.id);
    const [topics, subjects] = await Promise.all([
      topicIds.length ? this.prisma.topic.findMany({ where: { id: { in: topicIds } }, select: { id: true, nameHi: true, nameEn: true } }) : Promise.resolve([]),
      subjectIds.length ? this.prisma.subject.findMany({ where: { id: { in: subjectIds } }, select: { id: true, nameHi: true, nameEn: true } }) : Promise.resolve([]),
    ]);
    const topicById = new Map(topics.map((t) => [t.id, t]));
    const subjectById = new Map(subjects.map((s) => [s.id, s]));

    return groups
      .map((g) => {
        const meta = g.kind === 'topic' ? topicById.get(g.id) : subjectById.get(g.id);
        return {
          id: g.id,
          kind: g.kind,
          nameHi: meta?.nameHi ?? '',
          nameEn: meta?.nameEn ?? '',
          correct: g.correct,
          total: g.total,
          accuracy: g.total ? Math.round((g.correct / g.total) * 100) : 0,
        };
      })
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 10);
  }

  /** A topic was passed in its session (OL-05): its next slot in the plan is
   *  done, or a done one is added if it wasn't planned. */
  async completeTopic(studentId: string, topic: { customTopicId: string } | { topicId: string }): Promise<void> {
    if ('topicId' in topic) await this.prisma.learningPathTopic.updateMany({ where: { studentId, ...topic }, data: { status: 'COMPLETED' } });
    const plan = await this.activeOrGenerate(studentId);
    const kind = 'topicId' in topic ? ('WEAK_TOPIC_DRILL' as const) : ('CUSTOM' as const);
    const done = { status: 'DONE' as const, completedAt: new Date() };
    const next = await this.prisma.planItem.findFirst({ where: { planId: plan.id, ...topic, kind, status: 'PENDING', revision: false }, orderBy: [{ scheduledFor: 'asc' }, { sequence: 'asc' }] });
    if (next) await this.prisma.planItem.update({ where: { id: next.id }, data: done });
    else if ('customTopicId' in topic && !(await this.prisma.planItem.count({ where: { ...topic, status: 'DONE', plan: { studentId } } }))) {
      await this.prisma.planItem.create({ data: { planId: plan.id, ...topic, kind, scheduledFor: startOfDay(new Date()), sequence: 1000, ...done } });
    }
  }

  private async activeOrGenerate(studentId: string) {
    const existing = await this.prisma.studyPlan.findFirst({ where: { studentId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
    const runningOut = existing?.builtUntil && existing.builtUntil > new Date() && existing.createdAt < addDays(startOfDay(new Date()), -BUILT_REFRESH_DAYS);
    if (existing && !runningOut) return existing;
    return this.generate(studentId);
  }

  /** Fills each day's `dailyMinutesGoal` budget with not-yet-completed lessons
   *  in course-sequence order for the student's target exam, interleaving a
   *  WEAK_TOPIC_DRILL for the single weakest topic every ~3rd lesson slot
   *  (roughly 20% of the daily budget) rather than appending drills at the
   *  end — computed once at generation time, not re-scored per day, to avoid
   *  thrashing. The remainder rolls to the next day; horizon caps at the
   *  target date when it's sooner.
   *
   *  Lesson eligibility is scoped by exam, but "Set Goal"'s targetExamId is
   *  NOT the only source of that scope: a student can purchase a course (or
   *  subscription) for an exam without ever setting/matching that as their
   *  goal, and their plan must still include what they paid for — otherwise
   *  regenerate() "succeeds" but silently returns an empty plan. */
  async generate(studentId: string, opts?: { horizonDays?: number; builtUntil?: Date }): Promise<{ id: string }> {
    const builtUntil = opts?.builtUntil ?? (await this.agreedUntil(studentId));
    if (builtUntil) return this.generateBuilt(studentId, builtUntil);

    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId: studentId },
      include: { user: { select: { orgId: true, org: { select: { status: true } } } } },
    });
    const suspendedOrgId = profile?.user.org?.status === 'SUSPENDED' ? (profile.user.orgId ?? undefined) : undefined;
    const dailyMinutesGoal = profile?.dailyStudyMinutes ?? 120;
    const targetExamId = profile?.targetExamId ?? null;
    const targetDate = profile?.targetDate ?? null;

    const ownTopicsOn = await this.features.isOn('my_subjects', { userId: studentId, orgId: profile?.user.orgId, kind: 'STUDENT' });

    let horizonDays = opts?.horizonDays ?? DEFAULT_HORIZON_DAYS;
    if (targetDate) {
      const daysUntilTarget = Math.max(1, Math.ceil((targetDate.getTime() - Date.now()) / 86_400_000));
      horizonDays = Math.min(horizonDays, daysUntilTarget);
    }

    await this.prisma.studyPlan.updateMany({ where: { studentId, status: 'ACTIVE' }, data: { status: 'ABANDONED' } });
    const plan = await this.prisma.studyPlan.create({
      data: { studentId, targetExamId, dailyMinutesGoal, targetDate, status: 'ACTIVE' },
    });

    // Self-learning (Phase 10): the plan is the placement engine's computed
    // LearningPathTopic queue, not lesson-sequence/weak-topic logic below —
    // the two tracks only share this StudyPlan/PlanItem shell. See
    // self-learning.service.ts for how the queue itself gets built.
    if (profile?.learningGoal === 'SELF_LEARNING') {
      await this.generateSelfLearningPlanItems(plan.id, studentId);
      if (ownTopicsOn) await this.scheduleOwnTopicsAfterPath(plan.id, studentId, dailyMinutesGoal, horizonDays);
      return { id: plan.id };
    }

    const { allAccess, examIds: entitledExamIds, plan: planExams } = await this.entitlements.accessibleExamIds(studentId);
    const examIds = new Set(entitledExamIds);
    if (targetExamId) examIds.add(targetExamId);

    const [lessons, weakTopics, topMistake] = await Promise.all([
      allAccess || examIds.size || planExams.all || planExams.examIds.length
        ? this.prisma.lesson.findMany({
            where: {
              deletedAt: null,
              currentVersion: { status: 'PUBLISHED' },
              AND: visibleLesson({ suspendedOrgId }),
              // With a plan for every exam, a chosen target exam still decides
              // what goes in; without one, every RajyaRank exam course does.
              ...(allAccess ? {} : { topic: { chapter: { subject: { course: { OR: [{ examId: { in: [...examIds] } }, ...ownCourses(planExams, Boolean(targetExamId))] } } } } }),
            },
            orderBy: { sequence: 'asc' },
            include: { currentVersion: { select: { estimatedMinutes: true } } },
            take: 300,
          })
        : Promise.resolve([]),
      this.weakTopicsForStudent(studentId),
      this.topMistakeConceptForStudent(studentId),
    ]);
    const completed = await this.prisma.lessonProgress.findMany({ where: { studentId, status: 'COMPLETED' }, select: { lessonId: true } });
    const completedIds = new Set(completed.map((c) => c.lessonId));
    const remaining = lessons.filter((l) => !completedIds.has(l.id));
    const topWeakTopic = weakTopics[0] ?? null;
    const drillMinutes = Math.max(10, Math.round(dailyMinutesGoal * 0.2));

    // Student-authored topics (empty array when the student has none — a
    // no-op for every existing institute-affiliated student's plan). Packed
    // into the SAME day/budget state as catalog lessons below, right after
    // them, so a student with both sees one coherent calendar rather than two.
    // A topic already marked DONE on any past plan stays done (never
    // re-inserted) — same non-destructive-history treatment as completedIds
    // above for lessons.
    const remainingCustom = await this.remainingOwnTopics(studentId);

    const today = startOfDay(new Date());
    const rows: {
      planId: string;
      scheduledFor: Date;
      sequence: number;
      lessonId: string | null;
      topicId: string | null;
      conceptId: string | null;
      customTopicId: string | null;
      triggerMistakeType: MistakeType | null;
      kind: 'LESSON' | 'WEAK_TOPIC_DRILL' | 'MISTAKE_DRILL' | 'CUSTOM';
      estimatedMinutes: number;
    }[] = [];
    let dayIndex = 0;
    let minutesUsedToday = 0;
    let sequence = 0;
    let lessonsSinceDrill = 0;
    // Alternates which drill kind fills the recurring "every 3rd lesson" slot
    // when BOTH a weak topic and a mistake-concept are available — this is
    // still the single existing gate, never two drills in the same slot.
    let drillSlotIndex = 0;
    // Only with `my_subjects` on: one lesson, then one own topic. Otherwise a
    // full course fills every day and the student's own syllabus never shows.
    const nextOwn = remainingCustom[Symbol.iterator]();
    const packOwn = (topic: (typeof remainingCustom)[number]): boolean => {
      if (minutesUsedToday > 0 && minutesUsedToday + topic.estimatedMinutes > dailyMinutesGoal) {
        dayIndex += 1;
        minutesUsedToday = 0;
        sequence = 0;
        lessonsSinceDrill = 0;
        if (dayIndex >= horizonDays) return false;
      }
      rows.push({ planId: plan.id, scheduledFor: addDays(today, dayIndex), sequence: sequence++, lessonId: null, topicId: null, conceptId: null, customTopicId: topic.id, triggerMistakeType: null, kind: 'CUSTOM', estimatedMinutes: topic.estimatedMinutes });
      minutesUsedToday += topic.estimatedMinutes;
      return true;
    };
    for (const lesson of remaining) {
      const estimatedMinutes = lesson.currentVersion?.estimatedMinutes ?? DEFAULT_LESSON_MINUTES;
      if (minutesUsedToday > 0 && minutesUsedToday + estimatedMinutes > dailyMinutesGoal) {
        dayIndex += 1;
        minutesUsedToday = 0;
        sequence = 0;
        lessonsSinceDrill = 0;
        if (dayIndex >= horizonDays) break; // remainder picked up on the next regeneration
      }
      if (lessonsSinceDrill >= 3 && minutesUsedToday + drillMinutes <= dailyMinutesGoal) {
        let drillKind: 'WEAK_TOPIC_DRILL' | 'MISTAKE_DRILL' | null = null;
        if (topWeakTopic && topMistake) {
          drillKind = drillSlotIndex % 2 === 0 ? 'WEAK_TOPIC_DRILL' : 'MISTAKE_DRILL';
          drillSlotIndex += 1;
        } else if (topMistake) {
          drillKind = 'MISTAKE_DRILL';
        } else if (topWeakTopic) {
          drillKind = 'WEAK_TOPIC_DRILL';
        }
        if (drillKind === 'WEAK_TOPIC_DRILL') {
          rows.push({ planId: plan.id, scheduledFor: addDays(today, dayIndex), sequence: sequence++, lessonId: null, topicId: topWeakTopic!.topicId, conceptId: null, customTopicId: null, triggerMistakeType: null, kind: 'WEAK_TOPIC_DRILL', estimatedMinutes: drillMinutes });
        } else if (drillKind === 'MISTAKE_DRILL') {
          rows.push({ planId: plan.id, scheduledFor: addDays(today, dayIndex), sequence: sequence++, lessonId: null, topicId: null, conceptId: topMistake!.conceptId, customTopicId: null, triggerMistakeType: topMistake!.mistakeType, kind: 'MISTAKE_DRILL', estimatedMinutes: drillMinutes });
        }
        if (drillKind) {
          minutesUsedToday += drillMinutes;
          lessonsSinceDrill = 0;
        }
      }
      rows.push({ planId: plan.id, scheduledFor: addDays(today, dayIndex), sequence: sequence++, lessonId: lesson.id, topicId: null, conceptId: null, customTopicId: null, triggerMistakeType: null, kind: 'LESSON', estimatedMinutes });
      minutesUsedToday += estimatedMinutes;
      lessonsSinceDrill += 1;
      if (ownTopicsOn) {
        const own = nextOwn.next();
        if (!own.done && !packOwn(own.value)) break;
      }
    }
    // Continue packing student-authored topics into the same day/budget
    // state right after catalog lessons — whatever doesn't fit within
    // horizonDays is simply left out (reported back to the student via
    // CustomTopicView.scheduled = false on the topics list, not an error).
    for (const topic of nextOwn) {
      if (dayIndex >= horizonDays || !packOwn(topic)) break;
    }
    if (rows.length) await this.prisma.planItem.createMany({ data: rows });
    return plan;
  }

  /** The last day of the plan the student agreed to in the tutor (OL-12), while
   *  it still runs. Their newest plan decides, whatever its status. */
  private async agreedUntil(studentId: string): Promise<Date | null> {
    const last = await this.prisma.studyPlan.findFirst({ where: { studentId }, orderBy: { createdAt: 'desc' }, select: { builtUntil: true, student: { select: { orgId: true } } } });
    if (!last?.builtUntil || last.builtUntil <= new Date()) return null;
    return (await this.features.isOn('tutor_syllabus', { userId: studentId, orgId: last.student.orgId, kind: 'STUDENT' })) ? last.builtUntil : null;
  }

  private async generateBuilt(studentId: string, until: Date): Promise<{ id: string }> {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId: studentId }, select: { dailyStudyMinutes: true, targetExamId: true, targetDate: true } });
    const minutesPerDay = profile?.dailyStudyMinutes ?? 120;
    const { slots } = await this.layOut(studentId, until, minutesPerDay);
    const today = startOfDay(new Date());
    return this.prisma.$transaction(async (tx) => {
      await tx.studyPlan.updateMany({ where: { studentId, status: 'ACTIVE' }, data: { status: 'ABANDONED' } });
      const plan = await tx.studyPlan.create({
        data: { studentId, targetExamId: profile?.targetExamId ?? null, targetDate: profile?.targetDate ?? null, dailyMinutesGoal: minutesPerDay, builtUntil: until, status: 'ACTIVE' },
      });
      await tx.planItem.createMany({
        data: slots
          .filter((s) => s.day < BUILT_SAVED_DAYS)
          .map((s) => ({
            planId: plan.id,
            scheduledFor: addDays(today, s.day),
            sequence: s.sequence,
            kind: s.kind,
            estimatedMinutes: s.minutes,
            customTopicId: s.customTopicId ?? null,
            lessonId: s.lessonId ?? null,
            topicId: s.topicId ?? null,
            testId: s.testId ?? null,
            revision: s.revision,
          })),
      });
      return plan;
    });
  }

  /** The student's own topics, RajyaRank lessons they can open, and one test a
   *  week, laid out from today to `until`. */
  private async layOut(studentId: string, until: Date, minutesPerDay: number): Promise<{ slots: PlanSlot[]; placed: number; learn: PlanUnit[]; days: number }> {
    const days = Math.max(1, Math.round((startOfDay(until).getTime() - startOfDay(new Date()).getTime()) / 86_400_000) + 1);
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId: studentId },
      select: { targetExamId: true, learningGoal: true, user: { select: { orgId: true, org: { select: { status: true } } } } },
    });
    const orgId = profile?.user.orgId ?? undefined;
    const viewer = { orgId, suspendedOrgId: profile?.user.org?.status === 'SUSPENDED' ? orgId : undefined };
    const selfLearner = profile?.learningGoal === 'SELF_LEARNING';
    const { allAccess, examIds: entitled, plan } = await this.entitlements.accessibleExamIds(studentId);
    const examIds = [...new Set([...entitled, ...plan.examIds, ...(profile?.targetExamId && !selfLearner ? [profile.targetExamId] : [])])];
    const paid: Prisma.CourseWhereInput = allAccess ? {} : { OR: [{ examId: { in: entitled } }, ...ownCourses(plan)] };

    const [own, doneItems, path, lessons, completed, tests] = await Promise.all([
      this.prisma.customTopic.findMany({ where: { studentId, deletedAt: null }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.planItem.findMany({ where: { customTopicId: { not: null }, status: 'DONE', plan: { studentId } }, orderBy: { completedAt: 'asc' }, select: { customTopicId: true } }),
      selfLearner ? this.prisma.learningPathTopic.findMany({ where: { studentId }, orderBy: { sequence: 'asc' }, select: { topicId: true, status: true } }) : [],
      // Only lessons that open: a plan must never lead to a locked page.
      this.prisma.lesson.findMany({
        where: {
          deletedAt: null,
          currentVersion: { status: 'PUBLISHED' },
          AND: [
            visibleLesson(viewer),
            { topic: { chapter: { subject: { course: { examId: { in: examIds } } } } } },
            { OR: [{ topic: { chapter: { subject: { course: paid } } } }, { freePreview: true, topic: openTopics(viewer) }] },
          ],
        },
        orderBy: { sequence: 'asc' },
        select: { id: true, topicId: true, currentVersion: { select: { estimatedMinutes: true } }, topic: { select: { chapter: { select: { subject: { select: { nameEn: true } } } } } } },
        take: 300,
      }),
      this.prisma.lessonProgress.findMany({ where: { studentId, status: 'COMPLETED' }, select: { lessonId: true } }),
      this.openTests(studentId, examIds, allAccess ? null : { examIds: entitled, plan }, viewer.suspendedOrgId ? undefined : orgId),
    ]);
    const finished = new Set(completed.map((c) => c.lessonId));
    const left = lessons.filter((l) => !finished.has(l.id));
    const onPath = new Set(path.map((t) => t.topicId));
    const usedLessons = new Set<string>();
    const ownUnit = (t: (typeof own)[number]): PlanUnit => {
      // The student's topic and RajyaRank's lesson on it are one item.
      const lesson = t.topicId ? left.find((l) => l.topicId === t.topicId) : undefined;
      if (lesson) usedLessons.add(lesson.id);
      return { kind: 'CUSTOM', subject: t.subject ?? '', minutes: t.estimatedMinutes, customTopicId: t.id, lessonId: lesson?.id };
    };
    const lastDone = new Map(doneItems.map((d, i) => [d.customTopicId!, i]));
    const mine = own.filter((t) => !t.topicId || !onPath.has(t.topicId));
    const toLearn = mine.filter((t) => !lastDone.has(t.id)).map(ownUnit);
    const learn: PlanUnit[] = [
      ...path.filter((t) => t.status !== 'COMPLETED').map((t) => ({ kind: 'WEAK_TOPIC_DRILL' as const, subject: 'self-learning path', minutes: SELF_LEARNING_SESSION_MINUTES, topicId: t.topicId })),
      ...toLearn,
      ...left.filter((l) => !usedLessons.has(l.id)).map((l) => ({ kind: 'LESSON' as const, subject: l.topic.chapter.subject.nameEn, minutes: l.currentVersion?.estimatedMinutes ?? DEFAULT_LESSON_MINUTES, lessonId: l.id })),
    ];
    // Longest since studied comes first.
    const studied = mine.filter((t) => lastDone.has(t.id)).sort((a, b) => lastDone.get(a.id)! - lastDone.get(b.id)!);
    return { ...layOutPlan({ learn, revise: [...studied.map(ownUnit), ...toLearn], tests, days, minutesPerDay }), learn, days };
  }

  /** Published tests for these exams that the student can start and hasn't tried. */
  private async openTests(studentId: string, examIds: string[], entitled: { examIds: string[]; plan: PlanExams } | null, orgId: string | undefined): Promise<PlanTest[]> {
    if (!examIds.length) return [];
    const now = new Date();
    const tests = await this.prisma.test.findMany({
      where: {
        deletedAt: null,
        examId: { in: examIds },
        AND: [{ OR: [{ orgId: null }, ...(orgId ? [{ orgId }] : [])] }, entitled ? { OR: [{ freeDemo: true }, { examId: { in: entitled.examIds } }, ...(entitled.plan.all ? [{ orgId: null }] : [{ orgId: null, examId: { in: entitled.plan.examIds } }])] } : {}],
        currentVersion: { status: 'PUBLISHED', AND: [{ OR: [{ availableFrom: null }, { availableFrom: { lte: now } }] }, { OR: [{ availableTo: null }, { availableTo: { gt: now } }] }] },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, currentVersion: { select: { durationMinutes: true } } },
      take: 60,
    });
    const tried = await this.prisma.attempt.findMany({ where: { studentId, testVersion: { testId: { in: tests.map((t) => t.id) } } }, select: { testVersion: { select: { testId: true } } } });
    const triedIds = new Set(tried.map((a) => a.testVersion.testId));
    return tests.filter((t) => !triedIds.has(t.id)).map((t) => ({ testId: t.id, minutes: t.currentVersion!.durationMinutes }));
  }

  /** What the plan would be. Changes nothing. */
  async previewBuilt(p: Principal, dto: BuiltPlan): Promise<BuiltPlanPreview> {
    const studentId = this.studentId(p);
    await this.features.assertOn('tutor_syllabus', p);
    const { slots, placed, learn, days } = await this.layOut(studentId, new Date(dto.until), dto.minutesPerDay);
    const today = startOfDay(new Date());
    const date = (day: number) => addDays(today, day).toISOString().slice(0, 10);
    const weeks: BuiltPlanWeek[] = [];
    for (let from = 0; from < days; from += 7) {
      const week = slots.filter((s) => s.day >= from && s.day < from + 7);
      if (!week.length) continue;
      weeks.push({
        from: date(from),
        subjects: [...new Set(week.filter((s) => s.kind === 'CUSTOM' || s.kind === 'LESSON').map((s) => s.subject).filter(Boolean))],
        topics: week.filter((s) => !s.revision && s.kind !== 'TEST').length,
        revisions: week.filter((s) => s.revision).length,
        tests: week.filter((s) => s.kind === 'TEST').length,
      });
    }
    const total = learn.reduce((sum, u) => sum + u.minutes, 0);
    const lastLearnt = slots.filter((s) => !s.revision && s.kind !== 'TEST').at(-1);
    return {
      ...dto,
      toLearn: learn.length,
      leftOut: learn.length - placed,
      neededMinutesPerDay: Math.ceil(total / days / 5) * 5,
      learntBy: lastLearnt && placed === learn.length ? date(lastLearnt.day) : null,
      weeks,
    };
  }

  /** The student agreed: this plan replaces the one they had. */
  async useBuilt(p: Principal, dto: BuiltPlan): Promise<StudyPlanDay> {
    const studentId = this.studentId(p);
    await this.features.assertOn('tutor_syllabus', p);
    const { learn } = await this.layOut(studentId, new Date(dto.until), dto.minutesPerDay);
    if (!learn.length) {
      const user = await this.prisma.user.findUnique({ where: { id: studentId }, select: { locale: true } });
      throw AppError.conflict(user?.locale === 'hi' ? 'प्लान बनाने से पहले "मेरे विषय" में टॉपिक जोड़ें।' : 'Add topics to My subjects before making a plan.');
    }
    await this.prisma.studentProfile.update({ where: { userId: studentId }, data: { dailyStudyMinutes: dto.minutesPerDay } });
    await this.generate(studentId, { builtUntil: new Date(dto.until) });
    return this.today(p);
  }

  /** Own topics never marked done, on this plan or an earlier one. */
  private async remainingOwnTopics(studentId: string) {
    const [topics, done] = await Promise.all([
      this.prisma.customTopic.findMany({ where: { studentId, deletedAt: null }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] }),
      this.prisma.planItem.findMany({ where: { customTopicId: { not: null }, status: 'DONE', plan: { studentId } }, select: { customTopicId: true } }),
    ]);
    const doneIds = new Set(done.map((d) => d.customTopicId));
    return topics.filter((t) => !doneIds.has(t.id));
  }

  /** A self-learner's own topics, spread over the days left after the path. One
   *  that is already on the path isn't repeated. */
  private async scheduleOwnTopicsAfterPath(planId: string, studentId: string, dailyMinutesGoal: number, horizonDays: number): Promise<void> {
    const [own, path] = await Promise.all([this.remainingOwnTopics(studentId), this.prisma.learningPathTopic.findMany({ where: { studentId }, select: { topicId: true, status: true } })]);
    const onPath = new Set(path.map((t) => t.topicId));
    const pathLeft = path.filter((t) => t.status !== 'COMPLETED').length;
    let day = 0;
    let used = pathLeft * SELF_LEARNING_SESSION_MINUTES;
    let sequence = pathLeft;
    const rows: { planId: string; scheduledFor: Date; sequence: number; customTopicId: string; kind: 'CUSTOM'; estimatedMinutes: number }[] = [];
    for (const { id, estimatedMinutes } of own.filter((t) => !t.topicId || !onPath.has(t.topicId))) {
      if (used > 0 && used + estimatedMinutes > dailyMinutesGoal) {
        day += 1;
        used = 0;
        sequence = 0;
        if (day >= horizonDays) break;
      }
      rows.push({ planId, scheduledFor: addDays(startOfDay(new Date()), day), sequence: sequence++, customTopicId: id, kind: 'CUSTOM', estimatedMinutes });
      used += estimatedMinutes;
    }
    if (rows.length) await this.prisma.planItem.createMany({ data: rows });
  }

  /** All of a self-learner's not-yet-completed path topics, scheduled as
   *  one flat queue on `today` rather than spread across calendar days —
   *  this is a self-paced app with no class schedule, so a student who
   *  finishes 3 topics in one sitting should see a 4th immediately rather
   *  than wait for tomorrow's date. `today()`/`week()`/`markItem()` need no
   *  changes: they already render WEAK_TOPIC_DRILL items generically. */
  private async generateSelfLearningPlanItems(planId: string, studentId: string): Promise<{ id: string }> {
    const pathTopics = await this.prisma.learningPathTopic.findMany({
      where: { studentId, status: { not: 'COMPLETED' } },
      orderBy: { sequence: 'asc' },
    });
    if (pathTopics.length) {
      await this.prisma.planItem.createMany({
        data: pathTopics.map((t, i) => ({
          planId,
          scheduledFor: startOfDay(new Date()),
          sequence: i,
          lessonId: null,
          topicId: t.topicId,
          conceptId: null,
          customTopicId: null,
          triggerMistakeType: null,
          kind: 'WEAK_TOPIC_DRILL' as const,
          estimatedMinutes: SELF_LEARNING_SESSION_MINUTES,
        })),
      });
    }
    return { id: planId };
  }

  private async dayView(planId: string, date: Date, p: Principal): Promise<StudyPlanDay> {
    const allItems = await this.prisma.planItem.findMany({
      where: { planId, scheduledFor: date },
      orderBy: { sequence: 'asc' },
    });
    // A plan made before the student's institute was suspended still holds its lessons.
    const hidden = p.suspendedOrgId
      ? await this.prisma.lesson.findMany({ where: { id: { in: allItems.flatMap((i) => i.lessonId ?? []) }, NOT: visibleLesson(p) }, select: { id: true } })
      : [];
    const items = allItems.filter((i) => !hidden.some((l) => l.id === i.lessonId));
    const lessonIds = items.map((i) => i.lessonId).filter((id): id is string => !!id);
    const topicIds = items.map((i) => i.topicId).filter((id): id is string => !!id);
    const conceptIds = items.map((i) => i.conceptId).filter((id): id is string => !!id);
    const customTopicIds = items.map((i) => i.customTopicId).filter((id): id is string => !!id);
    const testIds = items.map((i) => i.testId).filter((id): id is string => !!id);
    const [lessonTitles, topicNames, conceptNames, customTopics, tests] = await Promise.all([
      lessonIds.length
        ? this.prisma.lesson.findMany({ where: { id: { in: lessonIds } }, select: { id: true, freePreview: true, currentVersion: { select: { titleHi: true, titleEn: true } } } })
        : Promise.resolve([]),
      topicIds.length ? this.prisma.topic.findMany({ where: { id: { in: topicIds } } }) : Promise.resolve([]),
      conceptIds.length ? this.prisma.concept.findMany({ where: { id: { in: conceptIds } } }) : Promise.resolve([]),
      // findMany (not a deletedAt filter) — a historical DONE item must keep
      // resolving its title even after the student soft-deletes the topic.
      customTopicIds.length ? this.prisma.customTopic.findMany({ where: { id: { in: customTopicIds } } }) : Promise.resolve([]),
      testIds.length ? this.prisma.test.findMany({ where: { id: { in: testIds } }, select: { id: true, titleHi: true, titleEn: true, currentVersionId: true } }) : Promise.resolve([]),
    ]);
    const lessonById = new Map(lessonTitles.map((l) => [l.id, l]));
    const topicById = new Map(topicNames.map((t) => [t.id, t]));
    const conceptById = new Map(conceptNames.map((c) => [c.id, c]));
    const customTopicById = new Map(customTopics.map((t) => [t.id, t]));
    const testById = new Map(tests.map((t) => [t.id, t]));

    return {
      date: date.toISOString().slice(0, 10),
      items: items.map((i) => {
        const lesson = i.lessonId ? lessonById.get(i.lessonId) : undefined;
        const topic = i.topicId ? topicById.get(i.topicId) : undefined;
        const concept = i.conceptId ? conceptById.get(i.conceptId) : undefined;
        // No hi/en split on a student's own text — same string serves both.
        const custom = i.customTopicId ? customTopicById.get(i.customTopicId) : undefined;
        const test = i.testId ? testById.get(i.testId) : undefined;
        return {
          id: i.id,
          kind: i.kind,
          status: i.status,
          titleHi: lesson?.currentVersion?.titleHi ?? topic?.nameHi ?? concept?.nameHi ?? custom?.name ?? test?.titleHi ?? '',
          titleEn: lesson?.currentVersion?.titleEn ?? topic?.nameEn ?? concept?.nameEn ?? custom?.name ?? test?.titleEn ?? '',
          lessonId: i.lessonId,
          topicId: i.topicId,
          conceptId: i.conceptId,
          customTopicId: i.customTopicId,
          testVersionId: test?.currentVersionId ?? null,
          revision: i.revision,
          noteText: custom?.noteText ?? null,
          resourceUrl: custom?.resourceUrl ?? null,
          resourceLabel: custom?.resourceLabel ?? null,
          triggerMistakeType: i.triggerMistakeType,
          estimatedMinutes: i.estimatedMinutes,
          freePreview: lesson?.freePreview ?? false,
        };
      }),
    };
  }
}

/** RajyaRank's own courses a student plan opens, for a course filter. */
function ownCourses(plan: PlanExams, targetChosen = false): Prisma.CourseWhereInput[] {
  if (plan.all) return targetChosen ? [] : [{ orgId: null, classLevel: null }];
  return plan.examIds.length ? [{ orgId: null, examId: { in: plan.examIds } }] : [];
}
