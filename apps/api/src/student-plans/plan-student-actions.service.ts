import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { AddFreeDays, ChangeStudentPlan, RefundStudentPlan, RemoveFamilyChild, ResendPlanReminder, ResendPlanReminderResult } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { ensureFamily, isFamily, managerEmailOf } from '../billing/family-plan.util';
import { FamilyPlansService } from '../billing/family-plans.service';
import { PlanRemindersService } from '../billing/plan-reminders.service';
import { daysUntil, istDate } from '../billing/plan-reminder.util';
import { DAY_MS, studentPlanAccess } from '../billing/student-plan-access';
import { StudentPlanPurchasesService } from '../billing/student-plan-purchases.service';
import { addMonths, cycleOf, hasTimeLeft, lockStudent, readOwnPlan, refreshStudyPlan } from '../billing/student-plan.util';
import { StudentSubscriptionsService } from '../billing/student-subscriptions.service';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { PLAN_PRODUCTS } from './plan-students.service';

const HOUR_MS = 3_600_000;
const YEARS_AHEAD = 2;
type Log = { action: string; reason: string; before?: object; after: object };

/** What a Super Admin can do for one student. Every action has a reason and
 *  leaves an audit row with who, when, and what it was before and after. */
@Injectable()
export class PlanStudentActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly notifications: NotificationService,
    private readonly payments: PaymentsService,
    private readonly purchases: StudentPlanPurchasesService,
    private readonly subscriptions: StudentSubscriptionsService,
    private readonly reminders: PlanRemindersService,
    private readonly families: FamilyPlansService,
  ) {}

  async addFreeDays(actor: Principal, userId: string, dto: AddFreeDays): Promise<{ endsAt: string }> {
    const access = await this.standing(userId);
    if (access.state === 'ACTIVE') throw AppError.conflict('This student has a plan now, so free days would not be used. Change the plan’s end date instead.');
    const { was, endsAt } = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, userId);
      const free = await tx.studentFreeDays.findUnique({ where: { userId } });
      if (!free) throw AppError.conflict('Free days have no limit now, so there is nothing to add.');
      const now = new Date();
      const endsAt = new Date(Math.max(free.endsAt.getTime(), now.getTime()) + dto.days * DAY_MS);
      await tx.studentFreeDays.update({ where: { userId }, data: { endsAt } });
      return { was: free.endsAt, endsAt };
    });
    await this.log(actor, userId, { action: 'student_plan.admin_free_days', reason: dto.reason, before: { endsAt: was }, after: { days: dto.days, endsAt } });
    await this.tell(userId, {
      titleHi: `आपको ${dto.days} और मुफ़्त दिन मिले हैं`, titleEn: `You have ${dto.days} more free ${dto.days === 1 ? 'day' : 'days'}`,
      bodyHi: `पाठ, टेस्ट और RajyaRank AI ट्यूटर ${istDate(endsAt, 'hi')} तक खुले हैं।`, bodyEn: `Lessons, tests and RajyaRank AI Tutor are open until ${istDate(endsAt, 'en')}.`,
    });
    return { endsAt: endsAt.toISOString() };
  }

  /** Gives the student this plan until this day. No money moves. Autopay is
   *  turned off, because it would charge for the plan they had. */
  async changePlan(actor: Principal, userId: string, dto: ChangeStudentPlan): Promise<{ endsAt: string }> {
    await this.standing(userId);
    const plan = await this.prisma.studentSubscriptionPlan.findUnique({ where: { id: dto.planId } });
    if (!plan?.active || plan.priceMonthlyMinor === 0) throw AppError.conflict('Choose a plan that is on sale.');
    if (isFamily(plan) && !(await this.features.isOn('family_plan'))) {
      // A family that has already paid can still have its end date moved.
      const has = await readOwnPlan(this.prisma, userId);
      if (has?.planId !== plan.id || !has.months) throw AppError.conflict('Choose a plan that is on sale.');
    }
    if (isFamily(plan) && !(await managerEmailOf(this.prisma, userId))) throw AppError.conflict('This student needs a parent’s confirmed email, or their own if they are an adult, before they can have a Family plan.');
    const oneExam = plan.examAccess === 'ONE_EXAM';
    if (oneExam && Boolean(dto.examId) === Boolean(dto.subject)) throw AppError.conflict('Choose one exam or one school subject.');
    if (oneExam && dto.examId && !(await this.purchases.choices()).some((e) => e.id === dto.examId)) throw AppError.conflict('There is no plan for this exam yet. Choose another one.');
    const endsAt = new Date(`${dto.endsOn}T23:59:59.999+05:30`);
    if (daysUntil(endsAt) < 1) throw AppError.conflict('Choose an end date after today.');
    if (endsAt > addMonths(new Date(), YEARS_AHEAD * 12)) throw AppError.conflict(`Choose an end date within ${YEARS_AHEAD} years.`);
    const choice = { examId: oneExam ? (dto.examId ?? null) : null, subject: oneExam ? (dto.subject ?? null) : null };

    await readOwnPlan(this.prisma, userId); // a plan that was waiting starts first
    const { before, autopay } = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, userId);
      const now = new Date();
      if (isFamily(plan)) await ensureFamily(tx, userId, plan.maxChildren!);
      const sub = await tx.studentSubscription.findUnique({ where: { userId }, include: { plan: true } });
      const paid = sub && sub.plan.priceMonthlyMinor > 0 ? sub : null;
      const live = paid?.currentPeriodEnd && hasTimeLeft(paid, now) ? paid : null;
      if (live && live.planId === plan.id && live.examId === choice.examId && live.subject === choice.subject && live.currentPeriodEnd!.getTime() === endsAt.getTime()) throw AppError.conflict('That is the plan and end date the student has now.');
      const months = paid?.months ?? 1;
      const data = {
        planId: plan.id, months, billingCycle: cycleOf(months), examAccess: plan.examAccess, ...choice,
        status: 'ACTIVE' as const, razorpaySubscriptionId: null, trialEndsAt: null, currentPeriodStart: live?.currentPeriodStart ?? now, currentPeriodEnd: endsAt,
      };
      await tx.studentSubscription.upsert({ where: { userId }, update: data, create: { userId, ...data } });
      // A plan already paid for still starts when this one ends.
      const next = await tx.studentPlanPurchase.findFirst({ where: { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null } });
      if (next) await tx.studentPlanPurchase.update({ where: { id: next.id }, data: { startsAt: endsAt, endsAt: addMonths(endsAt, next.months) } });
      return {
        before: paid ? { planCode: paid.plan.code, examId: paid.examId, subject: paid.subject, endsAt: paid.currentPeriodEnd, autopay: Boolean(paid.razorpaySubscriptionId) } : {},
        autopay: paid && paid.status !== 'CANCELED' ? paid.razorpaySubscriptionId : null,
      };
    });
    await this.log(actor, userId, { action: 'student_plan.admin_plan_changed', reason: dto.reason, before, after: { planCode: plan.code, ...choice, endsAt, autopay: false } });
    if (autopay) await this.subscriptions.cancelAtRazorpay(userId, autopay);
    await refreshStudyPlan(this.prisma, { userId, examAccess: plan.examAccess });
    if (isFamily(plan) && before.planCode !== plan.code) await this.families.tellManager(userId);
    await this.tell(userId, {
      titleHi: 'RajyaRank ने आपका प्लान बदला है', titleEn: 'RajyaRank changed your plan',
      bodyHi: `अब आपके पास ${plan.nameHi} प्लान है, ${istDate(endsAt, 'hi')} तक।${autopay ? ' ऑटोपे बंद कर दिया गया है।' : ''}`,
      bodyEn: `You now have the ${plan.nameEn} plan until ${istDate(endsAt, 'en')}.${autopay ? ' Autopay is off.' : ''}`,
    });
    return { endsAt: endsAt.toISOString() };
  }

  /** Takes a child off a Family plan. Works while the switches are off too. */
  async removeFamilyChild(actor: Principal, userId: string, dto: RemoveFamilyChild): Promise<{ removed: true }> {
    const place = await this.prisma.studentFamilyMember.findFirst({ where: { userId, removedAt: null }, select: { familyId: true } });
    if (!place) throw AppError.notFound('This student isn’t on a Family plan.');
    await this.families.remove(place.familyId, dto.memberId, { as: 'STAFF', actor, reason: dto.reason }, 'en');
    return { removed: true };
  }

  async resendReminder(actor: Principal, userId: string, dto: ResendPlanReminder): Promise<ResendPlanReminderResult> {
    await this.standing(userId);
    const action = 'student_plan.admin_reminder';
    if (await this.prisma.auditLog.count({ where: { action, targetType: 'User', targetId: userId, createdAt: { gt: new Date(Date.now() - HOUR_MS) } } })) throw AppError.conflict('A reminder was sent less than an hour ago. Wait before sending another.');
    const { kind, endsAt, inApp, email } = await this.reminders.resend(userId);
    await this.log(actor, userId, { action, reason: dto.reason, after: { kind, endsAt, inApp, email } });
    return { inApp, email };
  }

  /** Records the refund, as Refund Management does. The money is still sent by
   *  hand in Razorpay. Works while the switch is off too. */
  async refund(actor: Principal, userId: string, dto: RefundStudentPlan): Promise<{ full: boolean }> {
    const payment = await this.prisma.payment.findFirst({ where: { id: dto.paymentId, order: { userId, product: { kind: { in: [...PLAN_PRODUCTS] } } } }, select: { status: true } });
    if (!payment) throw AppError.notFound('Payment not found.');
    const { id, full } = await this.payments.refund(actor, dto);
    const refund = await this.prisma.refund.findUniqueOrThrow({ where: { id }, select: { amountMinor: true } });
    await this.log(actor, userId, { action: 'student_plan.admin_refund', reason: dto.reason, before: { status: payment.status }, after: { refundId: id, paymentId: dto.paymentId, amountMinor: refund.amountMinor, full } });
    return { full };
  }

  private async standing(userId: string) {
    const student = await this.prisma.user.findFirst({ where: { id: userId, kind: 'STUDENT', orgId: null, deletedAt: null }, select: { id: true } });
    if (!student) throw AppError.notFound('Student not found.');
    const access = await studentPlanAccess(this.prisma, this.features, userId);
    if (!access) throw AppError.conflict('Turn on the one student plan switch first.');
    return access;
  }

  private log(actor: Principal, userId: string, { action, reason, before, after }: Log) {
    return this.audit.record({ actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action, targetType: 'User', targetId: userId, result: 'SUCCESS', before, after: { ...after, reason } });
  }

  private tell(userId: string, text: { titleHi: string; titleEn: string; bodyHi: string; bodyEn: string }) {
    return this.notifications.emit({ userId, category: 'COURSE_ACCESS', ...text });
  }
}
