import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { ApiEnv } from '@rajyarank/config/env';
import type { PlanAccessView } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { ENV } from '../config/config.module';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { NotificationService } from '../notifications/notification.service';
import { PrismaService } from '../prisma/prisma.service';
import { daysUntil, freeReminder, planReminder, reminderEmail, reminderText, type ReminderKind } from './plan-reminder.util';
import { DAY_MS, startFreeDays, studentPlanAccess } from './student-plan-access';
import { PLAN_GRACE_MS, startWaitingPlan } from './student-plan.util';

const SWEEP_MS = 3_600_000;
const BATCH = 500;
/** An end longer ago than this is old news, for example after an outage. */
const LATE_MS = 3 * DAY_MS;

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
      const users = await this.prisma.user.findMany({ where: { kind: 'STUDENT', orgId: null, deletedAt: null, studentFreeDays: null }, select: { id: true }, take: BATCH });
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
      select: { userId: true, currentPeriodEnd: true, razorpaySubscriptionId: true, plan: { select: { nameHi: true, nameEn: true } } },
    });
    for (const { userId, currentPeriodEnd, razorpaySubscriptionId, plan } of subs) {
      const endsAt = currentPeriodEnd!;
      await this.one(userId, async () => {
        const days = daysUntil(endsAt);
        const access = await studentPlanAccess(this.prisma, this.features, userId);
        if (endsAt > new Date()) {
          const kind = planReminder(days);
          const goesOn = razorpaySubscriptionId || (await this.prisma.studentPlanPurchase.count({ where: { userId, queuedAt: { not: null }, appliedAt: null, refundedAt: null } }));
          if (kind && !goesOn && !(await this.sent(userId, kind, endsAt))) await this.send(userId, kind, { endsAt, days, access, plan });
          return;
        }
        const kind = access?.state === 'GRACE' ? 'GRACE' : access?.state === 'ENDED' ? 'PAUSED' : null;
        if (!kind || (await this.sent(userId, kind, endsAt))) return;
        await this.send(userId, kind, { endsAt, days, access, plan });
        await this.audit.record({ action: kind === 'GRACE' ? 'student_plan.grace_started' : 'student_plan.paused', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { planEndedAt: endsAt } });
      });
    }
  }

  private async send(userId: string, kind: ReminderKind, about: { endsAt: Date; days: number; access: PlanAccessView | null; plan?: { nameHi: string; nameEn: string } }) {
    if (!(await this.claim(userId, kind, about.endsAt))) return;
    const profile = await this.prisma.studentProfile.findUnique({ where: { userId }, select: { isMinor: true } });
    const facts = {
      kind, endsAt: about.endsAt, days: about.days, plan: about.plan, graceEndsAt: new Date(about.endsAt.getTime() + PLAN_GRACE_MS),
      pauses: Boolean(about.access) && !(about.access?.freeUntil && new Date(about.access.freeUntil) > new Date(about.endsAt.getTime() + PLAN_GRACE_MS)),
      isMinor: profile?.isMinor ?? false,
    };
    const [hi, en] = [reminderText(facts, 'hi'), reminderText(facts, 'en')];
    const result = await this.notifications.emit({
      userId, category: 'EXPIRY', titleHi: hi.title, titleEn: en.title, bodyHi: hi.body, bodyEn: en.body,
      email: (locale) => reminderEmail(facts, locale, this.env.WEB_PUBLIC_URL),
      track: { planReminder: { userId, kind } },
    });
    await this.audit.record({ action: 'student_plan.reminder_sent', targetType: 'User', targetId: userId, result: 'SUCCESS', after: { kind, endsAt: about.endsAt, inApp: result.inApp, email: result.email } });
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
