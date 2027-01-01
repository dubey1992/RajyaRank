import { Injectable, Logger } from '@nestjs/common';
import type { LiveClass, Order, Payment, Prisma, Product } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { openExamPlans, opensExam, planExams, planSubject, type PlanExams } from '../billing/student-plan.util';

/** The parts of a live class that decide who it is for. */
export type LiveClassFor = Pick<LiveClass, 'courseId' | 'orgId' | 'batchId' | 'audience'>;

/**
 * Entitlements are the SINGLE source of course access — never a global isPaid
 * flag. An entitlement is granted only from a verified payment (or an authorised
 * admin/scholarship grant), and access checks validate status + expiry.
 */
@Injectable()
export class EntitlementService {
  private readonly logger = new Logger('Entitlements');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
  ) {}

  /** Idempotently grant/refresh an entitlement from a paid order. A BUNDLE
   *  product has no content of its own — it grants one ordinary entitlement
   *  per curated item instead (each item is itself a real LESSON/TEST-kind
   *  Product, so this reuses the exact same single-item path below once per
   *  item, rather than inventing bundle-aware entitlement logic). */
  async grantFromOrder(order: Order, product: Product, payment: Payment | null) {
    if (product.kind === 'BUNDLE') {
      const items = await this.prisma.productBundleItem.findMany({
        where: { bundleProductId: product.id },
        include: { itemProduct: true },
      });
      const granted = [];
      for (const item of items) {
        granted.push(await this.grantSingle(order, item.itemProduct, payment));
      }
      await this.audit.record({
        actorUserId: order.userId,
        action: 'entitlement.granted',
        targetType: 'Entitlement',
        targetId: product.id,
        result: 'SUCCESS',
        after: { source: 'PURCHASE', productId: product.id, bundleItemCount: items.length },
      });
      return granted;
    }
    return this.grantSingle(order, product, payment);
  }

  private async grantSingle(order: Order, product: Product, payment: Payment | null) {
    const endsAt = product.validityDays ? new Date(Date.now() + product.validityDays * 86_400_000) : null;
    const entitlement = await this.prisma.entitlement.upsert({
      where: { userId_productId: { userId: order.userId, productId: product.id } },
      update: { status: 'ACTIVE', endsAt, orderId: order.id, paymentId: payment?.id ?? null, source: 'PURCHASE' },
      create: {
        userId: order.userId,
        productId: product.id,
        courseId: product.courseId,
        lessonId: product.lessonId,
        testId: product.testId,
        source: 'PURCHASE',
        status: 'ACTIVE',
        accessType: product.accessType,
        endsAt,
        orderId: order.id,
        paymentId: payment?.id ?? null,
      },
    });
    await this.audit.record({
      actorUserId: order.userId,
      action: 'entitlement.granted',
      targetType: 'Entitlement',
      targetId: entitlement.id,
      result: 'SUCCESS',
      after: { source: 'PURCHASE', productId: product.id },
    });
    // The student's existing plan was built from whatever they were entitled
    // to before this purchase, so newly-unlocked lessons won't appear in it
    // until it's rebuilt. Abandon it here rather than calling
    // StudyPlanService.generate() directly — that would import StudyPlanService
    // into EntitlementService, which StudyPlanService already depends on
    // (circular). activeOrGenerate() already lazily rebuilds an abandoned plan
    // on the student's next today()/week() read, which is the same machinery
    // the manual "Regenerate" button and a goal edit already use.
    try {
      await this.prisma.studyPlan.updateMany({ where: { studentId: order.userId, status: 'ACTIVE' }, data: { status: 'ABANDONED' } });
    } catch (err) {
      // The entitlement above is already durably granted — a plan-refresh
      // hiccup must never make a paid purchase look like it failed. Worst
      // case, the student's plan just stays as it was until they hit
      // "Regenerate" themselves, same as before this change existed.
      this.logger.error(`Failed to refresh study plan after purchase for user ${order.userId}: ${err instanceof Error ? err.message : String(err)}`);
    }
    return entitlement;
  }

  async grantManual(admin: Principal, dto: { userId: string; productId: string; source: 'ADMIN' | 'SCHOLARSHIP' | 'PROMOTION'; reason?: string; endsAt?: string }) {
    const product = await this.prisma.product.findUnique({ where: { id: dto.productId } });
    if (!product) throw AppError.notFound('Product not found.');
    const entitlement = await this.prisma.entitlement.upsert({
      where: { userId_productId: { userId: dto.userId, productId: dto.productId } },
      update: { status: 'ACTIVE', source: dto.source, reason: dto.reason ?? null, endsAt: dto.endsAt ? new Date(dto.endsAt) : null },
      create: {
        userId: dto.userId,
        productId: dto.productId,
        courseId: product.courseId,
        lessonId: product.lessonId,
        testId: product.testId,
        source: dto.source,
        status: 'ACTIVE',
        accessType: dto.source === 'SCHOLARSHIP' ? 'SCHOLARSHIP' : 'ADMIN_GRANTED',
        reason: dto.reason ?? null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
      },
    });
    await this.audit.record({
      actorUserId: admin.userId,
      actorRole: admin.roleKeys.join(','),
      action: 'entitlement.granted',
      targetType: 'Entitlement',
      targetId: entitlement.id,
      result: 'SUCCESS',
      after: { source: dto.source, userId: dto.userId, productId: dto.productId },
    });
    return entitlement;
  }

  async revoke(admin: Principal, id: string, reason?: string) {
    const ent = await this.prisma.entitlement.findUnique({ where: { id } });
    if (!ent) throw AppError.notFound('Entitlement not found.');
    await this.prisma.entitlement.update({ where: { id }, data: { status: 'REVOKED', reason: reason ?? null } });
    await this.audit.record({
      actorUserId: admin.userId,
      action: 'entitlement.revoked',
      targetType: 'Entitlement',
      targetId: id,
      result: 'SUCCESS',
      before: { status: ent.status },
      after: { status: 'REVOKED', reason: reason ?? null },
    });
    return { id, status: 'REVOKED' };
  }

  /** Does the user have live access to this course? Used by the content gate.
   *  Checks a direct course entitlement first, then falls back to an active
   *  student subscription plan (see student-plans/) covering this course's
   *  exam — either a Pro/all-access plan (Product.examId null) or a Plus plan
   *  scoped to this exact exam. Every existing call site benefits from this
   *  automatically; nothing else needed to change. */
  async hasCourseAccess(userId: string, courseId: string): Promise<boolean> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { examId: true, orgId: true, organization: { select: { status: true, members: { where: { id: userId }, select: { id: true } } } } },
    });
    if (!course) return false;
    // A suspended institute's own students can sign in for their own learning
    // (OL-01), but its courses and live classes stay closed to them.
    if (course.organization?.status === 'SUSPENDED' && course.organization.members.length) return false;

    const direct = await this.prisma.entitlement.findFirst({ where: { userId, courseId, ...this.activeWhere() } });
    if (direct) return true;
    return this.hasExamAccess(userId, course.examId, course.orgId);
  }

  /** Does the user hold a direct, live entitlement to this one lesson —
   *  granted by buying that lesson individually, or it being part of a pack
   *  they bought (see grantFromOrder's BUNDLE branch, which grants one
   *  ordinary entitlement per item). Deliberately does NOT fall back to a
   *  subscription check — a lesson is unlocked by its own course entitlement
   *  or subscription via hasCourseAccess already; this is purely the
   *  individual-purchase path, checked alongside that at the real call site
   *  (student.service.ts#hasAccess). A one-subject student plan counts here
   *  too, because it opens part of a course and not the whole. */
  async hasLessonAccess(userId: string, lessonId: string): Promise<boolean> {
    const direct = await this.prisma.entitlement.findFirst({ where: { userId, lessonId, ...this.activeWhere() } });
    if (direct) return true;
    const subject = await this.planSubject(userId);
    return subject !== null && (await this.prisma.lesson.count({ where: { id: lessonId, topic: { chapter: { subject } } } })) > 0;
  }

  /** The school subject a one-subject plan opens, as a filter, or null. */
  async planSubject(userId: string): Promise<Prisma.SubjectWhereInput | null> {
    return (await this.features.isOn('fair_limits')) ? planSubject(this.prisma, userId) : null;
  }

  /** Which of these tests a one-subject plan opens: RajyaRank's own, with every
   *  question from that subject. A test has no subject of its own. */
  async testsOfPlanSubject(userId: string, testVersionIds: string[]): Promise<Set<string>> {
    const subject = testVersionIds.length ? await this.planSubject(userId) : null;
    if (!subject) return new Set();
    const rows = await this.prisma.testVersion.findMany({
      where: {
        id: { in: testVersionIds },
        test: { orgId: null },
        sections: { some: { questions: { some: {} } }, every: { questions: { every: { questionVersion: { question: { subject } } } } } },
      },
      select: { id: true },
    });
    return new Set(rows.map((r) => r.id));
  }

  /** Same shape as hasLessonAccess, for a standalone test bought on its own. */
  async hasTestAccess(userId: string, testId: string): Promise<boolean> {
    const direct = await this.prisma.entitlement.findFirst({ where: { userId, testId, ...this.activeWhere() } });
    return Boolean(direct);
  }

  /** Does the user have a live Plus (scoped to this exam) or Pro (all-access)
   *  subscription? Used by the test-taking gate — a Test carries its own
   *  `examId` directly (no Course required), so this skips hasCourseAccess's
   *  course lookup and direct-entitlement check (there's no such thing as a
   *  direct per-test purchase in this schema). Callers whose test IS tied to
   *  a course (`Test.courseId` set) should also check hasCourseAccess for
   *  that course — a direct course purchase should unlock that course's own
   *  tests too, not just a subscription. A student plan also counts, but only
   *  for RajyaRank's own courses and tests (`ownerOrgId` null). */
  async hasExamAccess(userId: string, examId: string, ownerOrgId: string | null): Promise<boolean> {
    if (await this.hasSubscriptionAccess(userId, examId)) return true;
    return ownerOrgId === null && opensExam(await this.planExams(userId), examId);
  }

  /** The RajyaRank exams an active student plan opens ("one student plan"). */
  planExams(userId: string): Promise<PlanExams> {
    return planExams(this.prisma, userId);
  }

  private async hasSubscriptionAccess(userId: string, examId: string): Promise<boolean> {
    const subscription = await this.prisma.entitlement.findFirst({
      where: {
        userId,
        ...this.activeWhere(),
        product: { kind: 'SUBSCRIPTION', OR: [{ examId: null }, { examId }] },
      },
    });
    return Boolean(subscription);
  }

  /** Does the user hold ANY currently-active Subscription Plan (Pro or Plus,
   *  regardless of which exam, or a student plan that includes exams) — used by PaymentsService to gate free
   *  (accessType FREE, ₹0) course claims. Those exist as a subscriber perk,
   *  not open enrollment, so a student with no plan at all shouldn't be able
   *  to claim one via the ≤0 instant-checkout path. */
  async hasAnyActiveSubscription(userId: string): Promise<boolean> {
    const subscription = await this.prisma.entitlement.findFirst({
      where: { userId, ...this.activeWhere(), product: { kind: 'SUBSCRIPTION' } },
    });
    if (subscription) return true;
    const plan = await this.planExams(userId);
    return plan.all || plan.examIds.length > 0;
  }

  private activeWhere() {
    const now = new Date();
    return { status: 'ACTIVE' as const, OR: [{ endsAt: null }, { endsAt: { gt: now } }] };
  }

  /** All exam ids a user currently has real content access to — direct
   *  course entitlements' exams, plus subscription-covered exams. `allAccess`
   *  is true under a Pro (all-exam) subscription, in which case `examIds`
   *  should be ignored since everything is in scope. Bulk counterpart to
   *  hasCourseAccess/hasExamAccess, used by StudyPlanService so a student's
   *  plan is built from what they actually bought, not only their separate
   *  "Set Goal" target exam. `plan` is separate because a student plan opens
   *  RajyaRank's own courses only, never an institute's. */
  async accessibleExamIds(userId: string): Promise<{ allAccess: boolean; examIds: string[]; plan: PlanExams }> {
    const [entitlements, plan] = await Promise.all([
      this.prisma.entitlement.findMany({
        where: { userId, ...this.activeWhere() },
        select: { courseId: true, product: { select: { kind: true, examId: true } } },
      }),
      this.planExams(userId),
    ]);
    let allAccess = false;
    const examIds = new Set<string>();
    const courseIds: string[] = [];
    for (const e of entitlements) {
      if (e.product.kind === 'SUBSCRIPTION') {
        if (e.product.examId === null) allAccess = true;
        else examIds.add(e.product.examId);
      } else if (e.courseId) {
        courseIds.push(e.courseId);
      }
    }
    if (courseIds.length) {
      const courses = await this.prisma.course.findMany({ where: { id: { in: courseIds } }, select: { examId: true } });
      for (const c of courses) examIds.add(c.examId);
    }
    return { allAccess, examIds: [...examIds], plan };
  }

  /** Every distinct user with live access to a course — a direct entitlement
   *  on the course, or an active subscription covering its exam (Pro/all-exam,
   *  or Plus scoped to this exact exam). Bulk counterpart to hasCourseAccess,
   *  for call sites that need to notify/reach everyone entitled at once (the
   *  live-class T-15 reminder and reschedule/cancel notifications) rather
   *  than checking one user at a time. */
  async entitledUserIdsForCourse(courseId: string, examId: string | null): Promise<string[]> {
    const entitled = await this.prisma.entitlement.findMany({
      where: {
        ...this.activeWhere(),
        AND: {
          OR: [{ courseId }, { product: { kind: 'SUBSCRIPTION', OR: [{ examId: null }, { examId }] } }],
        },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    const userIds = new Set(entitled.map((e) => e.userId));
    const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { orgId: true } });
    if (course && !course.orgId) {
      const plans = await this.prisma.studentSubscription.findMany({
        where: { ...openExamPlans(), OR: [{ examAccess: 'ALL_EXAMS' }, ...(examId ? [{ examId }] : [])] },
        select: { userId: true, plan: { select: { maxChildren: true } } },
      });
      for (const p of plans) userIds.add(p.userId);
      // The other children on a Family plan. One with a plan of their own uses
      // that first, so each is checked.
      const holders = plans.filter((p) => p.plan.maxChildren).map((p) => p.userId);
      const children = holders.length ? await this.prisma.studentFamilyMember.findMany({ where: { removedAt: null, family: { holderId: { in: holders } }, userId: { notIn: holders } }, select: { userId: true } }) : [];
      for (const { userId } of children) if (!examId || opensExam(await this.planExams(userId), examId)) userIds.add(userId);
    }
    return [...userIds];
  }

  /** Is this live class for this student? An INSTITUTE class is for that
   *  institute's own students and the members of its batch. They need the
   *  course too, like everyone: see hasCourseAccess. */
  async isForStudent(userId: string, lc: LiveClassFor): Promise<boolean> {
    return (await this.forAudience([userId], lc)).length > 0;
  }

  /** Every live class this student may join, as a filter: the same answer as
   *  hasCourseAccess and isForStudent for each class, in a fixed number of
   *  queries. Change those and this together. */
  async liveClassesFor(userId: string): Promise<Prisma.LiveClassWhereInput> {
    const [user, entitlements, plan] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: userId }, select: { orgId: true, org: { select: { status: true } } } }),
      this.prisma.entitlement.findMany({ where: { userId, ...this.activeWhere() }, select: { courseId: true, product: { select: { kind: true, examId: true } } } }),
      this.planExams(userId),
    ]);
    const ownOrg = user?.orgId ?? null;
    const suspended = user?.org?.status === 'SUSPENDED';
    // "Not this institute's", which a plain `not` would also make "not RajyaRank's".
    const notOwnOrg = suspended ? { OR: [{ orgId: null }, { orgId: { not: ownOrg } }] } : {};

    const subscriptions = entitlements.filter((e) => e.product.kind === 'SUBSCRIPTION').map((e) => e.product.examId);
    const course: Prisma.CourseWhereInput = subscriptions.includes(null)
      ? {}
      : {
          OR: [
            { id: { in: entitlements.flatMap((e) => e.courseId ?? []) } },
            { examId: { in: subscriptions.flatMap((id) => id ?? []) } },
            { orgId: null, ...(plan.all ? {} : { examId: { in: plan.examIds } }) },
          ],
        };
    return {
      course: { AND: [notOwnOrg, course] },
      OR: [
        { audience: 'PUBLIC' },
        ...(ownOrg && !suspended ? [{ orgId: ownOrg }] : []),
        { AND: [notOwnOrg, { batch: { memberships: { some: { studentId: userId, status: 'ACTIVE' as const } } } }] },
      ],
    };
  }

  /** Everyone to tell about a live class. */
  async entitledUserIdsForLiveClass(lc: LiveClassFor, examId: string | null): Promise<string[]> {
    return this.forAudience(await this.entitledUserIdsForCourse(lc.courseId, examId), lc);
  }

  private async forAudience(userIds: string[], lc: LiveClassFor): Promise<string[]> {
    if (lc.audience === 'PUBLIC' || !userIds.length) return userIds;
    const rows = await this.prisma.user.findMany({
      where: {
        id: { in: userIds },
        OR: [...(lc.orgId ? [{ orgId: lc.orgId }] : []), ...(lc.batchId ? [{ batchMemberships: { some: { batchId: lc.batchId, status: 'ACTIVE' as const } } }] : [])],
      },
      select: { id: true, orgId: true, org: { select: { status: true } } },
    });
    // While an institute is suspended, its own students can't use what is its.
    return rows.filter((r) => !(r.orgId === lc.orgId && r.org?.status === 'SUSPENDED')).map((r) => r.id);
  }

  async listMine(userId: string) {
    const ents = await this.prisma.entitlement.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, include: { product: true } });
    return ents.map((e) => ({
      id: e.id,
      productId: e.productId,
      productKind: e.product.kind,
      productTitleHi: e.product.titleHi,
      productTitleEn: e.product.titleEn,
      courseId: e.courseId,
      source: e.source,
      status: e.status,
      accessType: e.accessType,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt?.toISOString() ?? null,
    }));
  }
}
