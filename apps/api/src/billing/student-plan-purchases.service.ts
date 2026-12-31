import { Injectable } from '@nestjs/common';
import type { Exam, StudentPlanPurchase, StudentSubscriptionPlan } from '@prisma/client';
import { planPriceMinor, type PlanChoice, type PlanExamChoice, type PlanMonths } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { PrismaService } from '../prisma/prisma.service';
import { ensureFamily, isFamily, managerEmailOf } from './family-plan.util';
import { FamilyMailService } from './family-mail.service';
import { hasTimeLeft, lockStudent, readOwnPlan, readPlan, refreshStudyPlan, startPurchase, addMonths, cycleOf } from './student-plan.util';
import { studentPlanAccess } from './student-plan-access';
import { StudentSubscriptionsService } from './student-subscriptions.service';

export interface PlanQuote {
  plan: StudentSubscriptionPlan;
  months: PlanMonths;
  amountMinor: number;
  exam: Pick<Exam, 'id' | 'nameHi' | 'nameEn'> | null;
  subject: string | null;
}

/**
 * Student plans paid once for 1, 3 or 12 months ("one student plan"). The money
 * side is an ordinary Order; this service says what may be bought and what a
 * paid order gives. See docs/student-plans.md.
 */
@Injectable()
export class StudentPlanPurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly subscriptions: StudentSubscriptionsService,
    private readonly familyMail: FamilyMailService,
  ) {}

  /** Exams with something of RajyaRank's own to open. */
  choices(): Promise<PlanExamChoice[]> {
    return this.prisma.exam.findMany({
      where: {
        orgId: null,
        OR: [
          { courses: { some: { orgId: null, classLevel: null, deletedAt: null, status: 'ACTIVE' } } },
          { tests: { some: { orgId: null, deletedAt: null, currentVersion: { status: 'PUBLISHED' } } } },
        ],
      },
      orderBy: { nameEn: 'asc' },
      select: { id: true, nameHi: true, nameEn: true },
    });
  }

  /** The price of a choice, or why this student can't buy it now. */
  async quote(userId: string, choice: PlanChoice, autopay = false): Promise<PlanQuote> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { locale: true } });
    const say = (hi: string, en: string) => (user?.locale === 'hi' ? hi : en);
    if (!(await this.features.isOn('one_student_plan'))) throw AppError.conflict(say('प्लान बदल गए हैं। पेज को फिर से लोड करें।', 'The plans have changed. Reload the page.'));

    const plan = await this.prisma.studentSubscriptionPlan.findUnique({ where: { id: choice.planId } });
    if (!plan?.active || plan.priceMonthlyMinor === 0 || (isFamily(plan) && !(await this.features.isOn('family_plan')))) throw AppError.notFound(say('यह प्लान अभी नहीं मिल रहा।', 'This plan isn’t on sale.'));
    const amountMinor = planPriceMinor(plan, choice.months);
    if (!amountMinor) throw AppError.conflict(say('यह प्लान इतने समय के लिए नहीं मिलता।', 'This plan isn’t sold for that long.'));
    this.subscriptions.assertPaymentsWork();

    if (isFamily(plan) && !(await managerEmailOf(this.prisma, userId))) {
      const child = await this.prisma.studentProfile.count({ where: { userId, isMinor: true } });
      if (child) throw AppError.parentConsentRequired(user?.locale === 'hi');
      throw AppError.conflict(say('परिवार प्लान लेने से पहले अपने खाते में ईमेल जोड़ें और उसी से साइन इन करें। परिवार का पेज उसी ईमेल से खुलता है।', 'Add an email to your account and sign in with it before you buy Family. That email opens your family’s page.'));
    }

    let exam: PlanQuote['exam'] = null;
    if (plan.examAccess === 'ONE_EXAM') {
      if (Boolean(choice.examId) === Boolean(choice.subject)) throw AppError.conflict(say('एक परीक्षा या एक विषय चुनें।', 'Choose one exam or one school subject.'));
      if (choice.examId) {
        exam = (await this.choices()).find((e) => e.id === choice.examId) ?? null;
        if (!exam) throw AppError.conflict(say('इस परीक्षा के लिए अभी प्लान नहीं है। दूसरी परीक्षा चुनें।', 'There is no plan for this exam yet. Choose another one.'));
      }
    }

    // Also starts the free days of someone who hasn't used them yet, so that a
    // plan bought now is counted after them.
    const access = await studentPlanAccess(this.prisma, this.features, userId);
    const [current, waiting] = await Promise.all([
      readPlan(this.prisma, userId),
      this.prisma.studentPlanPurchase.findFirst({ where: { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null }, select: { id: true } }),
    ]);
    if (current && current.userId !== userId && hasTimeLeft(current)) throw AppError.conflict(say('आप पहले से परिवार प्लान पर हैं। उसे वही बढ़ा सकते हैं जिन्होंने उसका भुगतान किया है।', 'You’re already on a Family plan. The person who pays for it can renew it.'));
    if (waiting) throw AppError.conflict(say('आपका अगला प्लान पहले ही लिया जा चुका है।', 'Your next plan is already paid for.'));
    const live = current && current.plan.priceMonthlyMinor > 0 && hasTimeLeft(current);
    if (live && current.razorpaySubscriptionId && current.planId === plan.id) {
      throw AppError.conflict(say('यह प्लान ऑटोपे से अपने आप बढ़ता है। खुद भुगतान करने के लिए पहले ऑटोपे बंद करें।', 'This plan renews by itself. Turn autopay off first to pay yourself.'));
    }
    if (autopay && choice.months === 3) throw AppError.conflict(say('ऑटोपे 1 या 12 महीने के प्लान पर मिलता है।', 'Autopay works with 1 or 12 months.'));
    if (autopay && live) throw AppError.conflict(say('मौजूदा प्लान रहते नए प्लान पर ऑटोपे नहीं मिलता। ऑटोपे मेरा प्लान में चालू करें।', 'Autopay isn’t offered on a new plan while you have one. Turn it on in My plan.'));
    // Razorpay would charge today and renew a month from today, so the free
    // days would be lost.
    if (autopay && access?.freeUntil) throw AppError.conflict(say('मुफ़्त दिन बाकी रहते ऑटोपे नहीं मिलता। एक बार भुगतान करें, फिर मेरा प्लान में ऑटोपे चालू करें।', 'Autopay isn’t offered while you have free days left. Pay once, then turn autopay on in My plan.'));
    return { plan, months: choice.months, amountMinor, exam, subject: plan.examAccess === 'ONE_EXAM' ? (choice.subject ?? null) : null };
  }

  /** What a paid order gives. Safe to call again for the same order. */
  async paid(orderId: string): Promise<StudentPlanPurchase | null> {
    const bought = await this.prisma.studentPlanPurchase.findUnique({ where: { orderId }, include: { plan: true, order: true } });
    if (!bought) return null;
    const { userId } = bought;
    await readOwnPlan(this.prisma, userId); // a plan that was waiting starts first
    const done = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, userId);
      const p = await tx.studentPlanPurchase.findUniqueOrThrow({ where: { orderId } });
      if (p.appliedAt || p.queuedAt || p.refundedAt) return null;
      const now = new Date();
      if (isFamily(bought.plan)) await ensureFamily(tx, userId, bought.plan.maxChildren!);
      const sub = await tx.studentSubscription.findUnique({ where: { userId }, include: { plan: true } });
      const live = sub?.currentPeriodEnd && sub.plan.priceMonthlyMinor > 0 && hasTimeLeft(sub, now) ? sub : null;
      // Paying by hand replaces autopay, or both would be charged.
      const autopay = sub?.razorpaySubscriptionId && sub.status !== 'CANCELED' ? sub.razorpaySubscriptionId : null;
      if (!live) return { p: await startPurchase(tx, p, now), autopay };

      const same = live.months !== null && live.planId === p.planId && live.examAccess === p.examAccess && live.examId === p.examId && live.subject === p.subject;
      if (!same) {
        await tx.studentSubscription.update({ where: { userId }, data: { razorpaySubscriptionId: null } });
        return { p: await tx.studentPlanPurchase.update({ where: { id: p.id }, data: { queuedAt: now, startsAt: live.currentPeriodEnd, endsAt: addMonths(live.currentPeriodEnd!, p.months) } }), autopay };
      }
      const endsAt = addMonths(live.currentPeriodEnd!, p.months);
      await tx.studentSubscription.update({ where: { userId }, data: { status: 'ACTIVE', months: p.months, billingCycle: cycleOf(p.months), currentPeriodEnd: endsAt, razorpaySubscriptionId: null } });
      return { p: await tx.studentPlanPurchase.update({ where: { id: p.id }, data: { appliedAt: now, startsAt: live.currentPeriodEnd, endsAt } }), autopay };
    });
    if (!done) return bought;
    const { p, autopay } = done;
    await this.audit.record({
      actorUserId: userId, action: 'self_learning.plan_paid', targetType: 'StudentPlanPurchase', targetId: p.id, result: 'SUCCESS',
      after: { planCode: bought.plan.code, months: p.months, amountMinor: bought.order.amountMinor, startsAt: p.startsAt, endsAt: p.endsAt, waiting: Boolean(p.queuedAt), byParent: Boolean(p.parentLinkId) },
    });
    if (autopay) await this.subscriptions.cancelAtRazorpay(userId, autopay);
    if (p.appliedAt) await refreshStudyPlan(this.prisma, p);
    if (isFamily(bought.plan)) await this.familyMail.paid(userId);
    return p;
  }

  /** A full refund takes back the time this order paid for, and no more. */
  async refunded(orderId: string): Promise<void> {
    const bought = await this.prisma.studentPlanPurchase.findUnique({ where: { orderId } });
    if (!bought) return;
    const { userId } = bought;
    const done = await this.prisma.$transaction(async (tx) => {
      await lockStudent(tx, userId);
      const p = await tx.studentPlanPurchase.findUniqueOrThrow({ where: { orderId } });
      if (p.refundedAt) return false;
      const now = new Date();
      await tx.studentPlanPurchase.update({ where: { id: p.id }, data: { refundedAt: now } });
      const sub = await tx.studentSubscription.findUnique({ where: { userId } });
      // A later plan has a later start. The plan itself and its end date can differ:
      // staff may have changed them, or another refund may have shortened it.
      const partOfPlan = p.appliedAt && p.startsAt && p.endsAt && sub?.currentPeriodStart && sub.currentPeriodEnd && sub.currentPeriodStart <= p.startsAt;
      if (!partOfPlan) return true;
      const free = await tx.studentFreeDays.findUnique({ where: { userId } });
      const end = new Date(sub.currentPeriodEnd!.getTime() - (p.endsAt!.getTime() - p.startsAt!.getTime()));
      await tx.studentSubscription.update({ where: { userId }, data: end > now && !(free && end <= free.endsAt) ? { currentPeriodEnd: end } : { status: 'CANCELED', currentPeriodEnd: now } });
      return true;
    });
    if (done) await this.audit.record({ actorUserId: null, action: 'self_learning.plan_refunded', targetType: 'StudentPlanPurchase', targetId: bought.id, result: 'SUCCESS', after: { orderId } });
  }
}
