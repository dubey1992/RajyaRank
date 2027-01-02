import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { ApiEnv } from '@rajyarank/config/env';
import type { PlanAccessView } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AppError } from '../common/errors/app-error';
import { NotificationService, type EmitResult } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { FamilyMailService } from './family-mail.service';
import { daysUntil, freeReminder, planReminder, reminderEmail, reminderText, type ReminderKind } from './plan-reminder.util';
import { NOT_APPROVED } from '../sign-up-approval/sign-up-approval.util';
import { DAY_MS, startFreeDays, studentPlanAccess } from './student-plan-access';
import { PLAN_GRACE_MS, readPlan, startWaitingPlan } from './student-plan.util';

const SWEEP_MS = 3_600_000;
const BATCH = 500;
/** An end longer ago than this is old news, for example after an outage. */
const LATE_MS = 3 * DAY_MS;

interface About { endsAt: Date; days: number; access: PlanAccessView | null; plan?: { nameHi: string; nameEn: string }; family?: 'CHILD' }

/** Every hour, while `one_student_plan` is on: starts free days, starts plans
 *  that were waiting, and tells students before something ends. Several API
 *  copies can run it together: StudentPlanReminder lets only one send. */
@Injectable()
export class PlanRemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('PlanReminders');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureFlagsService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly familyMail: FamilyMailService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep().catch((e: Error) => this.logger.error(`Plan reminders did not run: ${e.message}`)), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep(): Promise<void> {
    if (!(await this.features.isOn('one_student_plan'))) return;
    await this.startEveryonesFreeDays();
    await this.startWaitingPlans();
    await this.remindFree();
    await this.remindPaid();
  }

  /** Students already here when the switch goes on, and new ones who haven't
   *  opened a page yet. */
  private async startEveryonesFreeDays() {
    for (;;) {
      const users = await this.prisma.user.findMany({ where: { kind: 'STUDENT', orgId: null, deletedAt: null, studentFreeDays: null, NOT: NOT_APPROVED }, select: { id: true }, take: BATCH });
      const started = await startFreeDays(this.prisma, users.map((u) => u.id));
      if (users.length < BATCH || !started.length) return;
    }
  }

  private async startWaitingPlans() {
    const due = await this.prisma.studentPlanPurchase.findMany({ where: { queuedAt: { not: null }, appliedAt: null, refundedAt: null, startsAt: { lte: new Date() } }, select: { userId: true } });
    for (const { userId } of due) await this.one(userId, async () => void (await startWaitingPlan(this.prisma, userId)));
  }

  private async remindFree() {
    const now = Date.now();
    const rows = await this.prisma.studentFreeDays.findMany({
      where: { heldAt: null, endsAt: { gt: new Date(now - LATE_MS), lt: new Date(now + 4 * DAY_MS) }, user: { orgId: null, deletedAt: null } },
      select: { userId: true, endsAt: true },
    });
    for (const { userId, endsAt } of rows) {
      await this.one(userId, async () => {
        const days = daysUntil(endsAt);
        const kind = freeReminder(days);
        if (!kind || (await this.sent(userId, kind, endsAt))) return;
        const access = await studentPlanAccess(this.prisma, this.features, userId);
        if (access?.state !== 'FREE' && access?.state !== 'FREE_ENDED') return;
        await this.send(userId, kind, { endsAt, days, access });
      });
      // Written down once, whether the last reminder came before or after it.
      await this.one(userId, async () => {
        if (endsAt > new Date() || (await studentPlanAccess(this.prisma, this.features, userId))?.state !== 'FREE_ENDED') return;
        if (await this.claim(userId, 'FREE_ENDED', endsAt)) await this.audit.record({ action: 'student_plan.free_days_ended', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { endsAt } });
      });
    }
  }

  private async remindPaid() {
    const now = Date.now();
    const subs = await this.prisma.studentSubscription.findMany({
      where: {
        plan: { priceMonthlyMinor: { gt: 0 } },
        status: { not: 'CANCELED' },
        currentPeriodEnd: { gt: new Date(now - PLAN_GRACE_MS - LATE_MS), lt: new Date(now + 8 * DAY_MS) },
        user: { deletedAt: null },
      },
      select: { userId: true, currentPeriodEnd: true, razorpaySubscriptionId: true, plan: { select: { nameHi: true, nameEn: true, maxChildren: true } } },
    });
    for (const { userId, currentPeriodEnd, razorpaySubscriptionId, plan } of subs) {
      const endsAt = currentPeriodEnd!;
      const goesOn = Boolean(razorpaySubscriptionId) || (await this.prisma.studentPlanPurchase.count({ where: { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null } })) > 0;
      await this.one(userId, () => this.remindOne(userId, endsAt, goesOn, plan));
      if (plan.maxChildren !== null) await this.one(userId, () => this.remindFamily(userId, endsAt, goesOn, plan));
    }
  }

  private async remindOne(userId: string, endsAt: Date, goesOn: boolean, plan: { nameHi: string; nameEn: string }, family?: 'CHILD') {
    const days = daysUntil(endsAt);
    const access = await studentPlanAccess(this.prisma, this.features, userId);
    if (endsAt > new Date()) {
      const kind = planReminder(days);
      if (kind && !goesOn && !(await this.sent(userId, kind, endsAt))) await this.send(userId, kind, { endsAt, days, access, plan, family });
      return;
    }
    const kind = access?.state === 'GRACE' ? 'GRACE' : access?.state === 'ENDED' ? 'PAUSED' : null;
    if (!kind || (await this.sent(userId, kind, endsAt))) return;
    await this.send(userId, kind, { endsAt, days, access, plan, family });
    await this.audit.record({ action: kind === 'GRACE' ? 'student_plan.grace_started' : 'student_plan.paused', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { planEndedAt: endsAt } });
  }

  /** The other children on a Family plan, and the parent who runs it (SS-03). */
  private async remindFamily(holderId: string, endsAt: Date, goesOn: boolean, plan: { nameHi: string; nameEn: string }) {
    const family = await this.prisma.studentFamily.findUnique({ where: { holderId }, select: { managerEmail: true, holder: { select: { email: true, locale: true } }, members: { where: { removedAt: null, userId: { not: holderId } }, select: { userId: true } } } });
    if (!family) return;
    for (const { userId } of family.members) {
      await this.one(userId, async () => {
        // A child still using their own plan hears about that one instead.
        if ((await readPlan(this.prisma, userId))?.userId === holderId) await this.remindOne(userId, endsAt, goesOn, plan, 'CHILD');
      });
    }
    const { managerEmail, holder } = family;
    if (!managerEmail || managerEmail === holder.email?.toLowerCase()) return;
    const over = endsAt <= new Date();
    const kind = !over ? (goesOn ? null : planReminder(daysUntil(endsAt))) : goesOn ? null : endsAt.getTime() + PLAN_GRACE_MS > Date.now() ? 'GRACE' : 'PAUSED';
    if (!kind || !(await this.claim(holderId, `FAMILY_${kind}`, endsAt))) return;
    const locale = holder.locale === 'hi' ? 'hi' : 'en';
    await this.familyMail.send(managerEmail, locale, reminderEmail({ kind, endsAt, days: daysUntil(endsAt), plan, graceEndsAt: new Date(endsAt.getTime() + PLAN_GRACE_MS), pauses: true, isMinor: false, family: 'MANAGER' }, locale, this.env.WEB_PUBLIC_URL));
  }

  /** A Super Admin sends the reminder that fits where the student stands now,
   *  even if it went out before. The caller writes the audit row. */
  async resend(userId: string): Promise<{ kind: ReminderKind; endsAt: Date } & EmitResult> {
    const access = await studentPlanAccess(this.prisma, this.features, userId);
    if (!access) throw AppError.conflict('Reminders work only while the student plan is switched on, for students without an institute.');
    if (access.renews) throw AppError.conflict('This plan carries on by itself, so there is nothing to remind the student about.');
    if (access.state === 'FREE' || access.state === 'FREE_ENDED') {
      const free = await this.prisma.studentFreeDays.findUnique({ where: { userId } });
      if (!free) throw AppError.conflict('This student’s free days have no end date.');
      const days = daysUntil(free.endsAt);
      return this.sendAgain(userId, freeReminder(days), 'FREE_3', { endsAt: free.endsAt, days, access });
    }
    const sub = access.endsAt ? await readPlan(this.prisma, userId) : null;
    if (!sub?.currentPeriodEnd) throw AppError.conflict('This student’s plan has no end date.');
    const about = { endsAt: sub.currentPeriodEnd, days: daysUntil(sub.currentPeriodEnd), access, plan: sub.plan, family: sub.userId === userId ? undefined : ('CHILD' as const) };
    if (access.state === 'ACTIVE') return this.sendAgain(userId, planReminder(about.days), 'PLAN_7', about);
    return this.sendAgain(userId, access.state === 'GRACE' ? 'GRACE' : 'PAUSED', 'PAUSED', about);
  }

  /** `due` counts as sent, so the hourly check doesn't repeat it. */
  private async sendAgain(userId: string, due: ReminderKind | null, early: ReminderKind, about: About) {
    if (due) await this.claim(userId, due, about.endsAt);
    const kind = due ?? early;
    return { kind, endsAt: about.endsAt, ...(await this.deliver(userId, kind, about)) };
  }

  private async send(userId: string, kind: ReminderKind, about: About) {
    if (!(await this.claim(userId, kind, about.endsAt))) return;
    const result = await this.deliver(userId, kind, about);
    await this.audit.record({ action: 'student_plan.reminder_sent', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { kind, endsAt: about.endsAt, inApp: result.inApp, email: result.email } });
  }

  private async deliver(userId: string, kind: ReminderKind, about: About): Promise<EmitResult> {
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId }, select: { isMinor: true } });
    const facts = {
      kind, endsAt: about.endsAt, days: about.days, plan: about.plan, family: about.family, graceEndsAt: new Date(about.endsAt.getTime() + PLAN_GRACE_MS),
      pauses: Boolean(about.access) && !(about.access?.freeUntil && new Date(about.access.freeUntil) > new Date(about.endsAt.getTime() + PLAN_GRACE_MS)),
      isMinor: profile?.isMinor ?? false,
    };
    const [hi, en] = [reminderText(facts, 'hi'), reminderText(facts, 'en')];
    return this.notifications.emit({
      userId, category: 'EXPIRY', titleHi: hi.title, titleEn: en.title, bodyHi: hi.body, bodyEn: en.body,
      email: (locale) => reminderEmail(facts, locale, this.env.WEB_PUBLIC_URL),
      track: { planReminder: { userId, kind } },
    });
  }

  private async sent(userId: string, kind: string, endsAt: Date): Promise<boolean> {
    return (await this.prisma.studentPlanReminder.count({ where: { userId, kind, endsAt } })) > 0;
  }

  private async claim(userId: string, kind: string, endsAt: Date): Promise<boolean> {
    return (await this.prisma.studentPlanReminder.createMany({ data: [{ userId, kind, endsAt }], skipDuplicates: true })).count === 1;
  }

  /** One student's problem must not stop everyone else's reminders. */
  private async one(userId: string, work: () => Promise<void>) {
    try {
      await work();
    } catch (err) {
      this.logger.error(`Plan reminder for ${userId} failed: ${(err as Error).message}`);
    }
  }
}
