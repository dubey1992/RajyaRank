import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { NotificationService } from '../notifications/notification.service';
import { NotifierService } from '../notifications/notifier.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { renderEmailLayout } from '../notifications/email-templates/layout';
import { startOfDay } from './study-plan.service';

const SWEEP_MS = 3_600_000;
/** IST hours a "morning" nudge is allowed to go out in — the sweep ticks
 *  hourly and dedupes per student per IST calendar day, so it only actually
 *  sends once, the first tick that lands in this window. */
const MORNING_START_HOUR = 6;
const MORNING_END_HOUR = 10;
const DAY_MS = 86_400_000;
const DEDUPE_TTL_SECONDS = 2 * 86_400;

function istDateKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function istHour(d: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(d));
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY_MS);
}

/**
 * AU-10 "Daily coach": a morning nudge with today's plan, a reminder before a
 * re-test comes due, and a weekly report to the student (and, for a child
 * with verified parent consent, to the parent too). Lives in the API, not
 * apps/worker, for the same reason LiveClassReminderScheduler does — it needs
 * NotificationService.emit() for in-app + email + push in one call, honouring
 * each student's own NotificationPreference. The one exception is the
 * parent's own copy of the weekly report: a parent is never a RajyaRank
 * User, so that leg goes straight through NotifierService instead.
 *
 * Deliberately excludes a self-learning minor's parent from the weekly
 * report's parent leg — apps/worker's sweepParentWeeklySummary already sends
 * that parent a purpose-built self-learning digest every Sunday; sending a
 * second, differently-shaped summary for the same week would be confusing,
 * not helpful.
 */
@Injectable()
export class DailyCoachScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('DailyCoach');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly notifications: NotificationService,
    private readonly notifier: NotifierService,
    private readonly features: FeatureFlagsService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep().catch((e: Error) => this.logger.error(`Daily coach did not run: ${e.message}`)), SWEEP_MS);
    this.timer.unref();
    void this.sweep();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sweep(): Promise<void> {
    if (!(await this.features.isOn('daily_coach'))) return;
    const now = new Date();
    const hour = istHour(now);
    if (hour >= MORNING_START_HOUR && hour < MORNING_END_HOUR) {
      await this.morningNudges(now);
      await this.retestReminders(now);
    }
    // Sunday, UTC day-of-week — same convention apps/worker's own
    // sweepParentWeeklySummary already uses for its weekly cadence.
    if (now.getUTCDay() === 0) await this.weeklyReports(now);
  }

  /** Today's plan, once a day, only once it's actually morning in India. */
  private async morningNudges(now: Date): Promise<void> {
    const dateKey = istDateKey(now);
    const today = startOfDay(now);
    const plans = await this.prisma.studyPlan.findMany({ where: { status: 'ACTIVE' }, select: { id: true, studentId: true } });
    for (const plan of plans) {
      const claimed = await this.redis.client.set(`rr:coach:nudge:${plan.id}:${dateKey}`, '1', 'EX', DEDUPE_TTL_SECONDS, 'NX');
      if (!claimed) continue;
      const items = await this.prisma.planItem.findMany({ where: { planId: plan.id, scheduledFor: today, status: 'PENDING' }, select: { estimatedMinutes: true } });
      if (!items.length) continue;
      const minutes = items.reduce((sum, i) => sum + i.estimatedMinutes, 0);
      await this.notifications.emit({
        userId: plan.studentId,
        category: 'DAILY_PLAN',
        titleHi: 'आज की पढ़ाई तैयार है',
        titleEn: "Today's study plan is ready",
        bodyHi: `आज ${items.length} आइटम, लगभग ${minutes} मिनट।`,
        bodyEn: `${items.length} item(s) today, about ${minutes} minute(s).`,
      });
    }
  }

  /** A heads-up the morning before a mistake-retest checkpoint comes due —
   *  distinct from the revision page's own "due now" list (MistakeRetestService
   *  .dueForStudent), which only ever shows what's due AT or past nextDueAt. */
  private async retestReminders(now: Date): Promise<void> {
    const dateKey = istDateKey(now);
    const tomorrow = addDays(now, 1);
    const due = await this.prisma.mistakeRetest.findMany({
      where: { stage: { not: 'DONE' }, nextDueAt: { gt: now, lte: tomorrow } },
      select: { studentId: true },
    });
    if (!due.length) return;
    const countByStudent = new Map<string, number>();
    for (const row of due) countByStudent.set(row.studentId, (countByStudent.get(row.studentId) ?? 0) + 1);
    for (const [studentId, count] of countByStudent) {
      const claimed = await this.redis.client.set(`rr:coach:retest:${studentId}:${dateKey}`, '1', 'EX', DEDUPE_TTL_SECONDS, 'NX');
      if (!claimed) continue;
      await this.notifications.emit({
        userId: studentId,
        category: 'TEST_REMINDER',
        titleHi: 'कल एक दोहराई जाँच है',
        titleEn: "You have a re-test coming up tomorrow",
        bodyHi: `${count} विषय फिर से जाँचे जाएँगे। आज रिवीज़न कर लें।`,
        bodyEn: `${count} topic(s) will be checked again. Revise today to be ready.`,
      });
    }
  }

  /** Once a week: what the student did, sent to the student — and, for an
   *  under-18 student (not on the self-learning track, see class doc
   *  comment) with a verified parent contact, the same summary to the parent. */
  private async weeklyReports(now: Date): Promise<void> {
    const dateKey = istDateKey(now);
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const plans = await this.prisma.studyPlan.findMany({ where: { status: 'ACTIVE' }, select: { id: true, studentId: true } });
    for (const plan of plans) {
      const claimed = await this.redis.client.set(`rr:coach:weekly:${plan.studentId}:${dateKey}`, '1', 'EX', 10 * 86_400, 'NX');
      if (!claimed) continue;

      const [topicsCompleted, attempts] = await Promise.all([
        this.prisma.planItem.count({ where: { planId: plan.id, status: 'DONE', completedAt: { gte: weekAgo } } }),
        this.prisma.attempt.findMany({
          where: { studentId: plan.studentId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] }, submittedAt: { gte: weekAgo }, maxScore: { gt: 0 } },
          select: { score: true, maxScore: true },
        }),
      ]);
      if (!topicsCompleted && !attempts.length) continue; // nothing to report

      const avgScorePercent = attempts.length
        ? Math.round(attempts.reduce((sum, a) => sum + ((a.score ?? 0) / a.maxScore) * 100, 0) / attempts.length)
        : null;

      await this.notifications.emit({
        userId: plan.studentId,
        category: 'WEEKLY_REPORT',
        titleHi: 'आपकी इस हफ़्ते की रिपोर्ट',
        titleEn: 'Your week in learning',
        bodyHi: `इस हफ़्ते ${topicsCompleted} आइटम पूरे किए${avgScorePercent !== null ? `, ${attempts.length} टेस्ट, औसत स्कोर ${avgScorePercent}%` : ''}।`,
        bodyEn: `Completed ${topicsCompleted} item(s) this week${avgScorePercent !== null ? `, took ${attempts.length} test(s), average score ${avgScorePercent}%` : ''}.`,
      });

      await this.emailParentIfEligibleChild(plan.studentId, topicsCompleted, attempts.length, avgScorePercent);
    }
  }

  private async emailParentIfEligibleChild(studentId: string, topicsCompleted: number, testsAttempted: number, avgScorePercent: number | null): Promise<void> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId: studentId },
      select: { isMinor: true, fullName: true, learningGoal: true, user: { select: { locale: true } } },
    });
    // Self-learning minors are covered by apps/worker's own weekly summary —
    // see this class's doc comment for why that isn't duplicated here.
    if (!profile?.isMinor || profile.learningGoal === 'SELF_LEARNING') return;
    const consent = await this.prisma.parentConsent.findFirst({
      where: { student: { userId: studentId }, otpVerifiedAt: { not: null }, revokedAt: null },
      select: { parentEmail: true, parentPhone: true, verifiedBy: true },
    });
    if (!consent) return;

    const locale: 'hi' | 'en' = profile.user.locale === 'hi' ? 'hi' : 'en';
    const studentName = profile.fullName || (locale === 'hi' ? 'आपका बच्चा' : 'your child');
    const hi = locale === 'hi';
    const heading = hi ? `${studentName} की इस हफ़्ते की प्रगति` : `${studentName}'s week in learning`;
    const statsLine = hi
      ? `इस हफ़्ते <strong>${topicsCompleted}</strong> आइटम पूरे किए${avgScorePercent !== null ? `, <strong>${testsAttempted}</strong> टेस्ट दिए, औसत स्कोर <strong>${avgScorePercent}%</strong>` : ''}।`
      : `Completed <strong>${topicsCompleted}</strong> item(s) this week${avgScorePercent !== null ? `, took <strong>${testsAttempted}</strong> test(s), average score <strong>${avgScorePercent}%</strong>` : ''}.`;
    const smsText = hi
      ? `RajyaRank: ${studentName} ने इस हफ़्ते ${topicsCompleted} आइटम पूरे किए।`
      : `RajyaRank: ${studentName} completed ${topicsCompleted} item(s) this week.`;

    if (consent.parentEmail) {
      await this.notifier.sendEmail({
        to: consent.parentEmail,
        subject: hi ? `RajyaRank — साप्ताहिक सारांश: ${studentName}` : `RajyaRank — weekly summary for ${studentName}`,
        html: renderEmailLayout({ locale, heading, bodyHtml: `<p style="margin:0;">${statsLine}</p>` }),
        locale,
      });
    }
    // Same proof rule as apps/worker's parent summary: consent given by email
    // doesn't prove the phone, so an unproven number never gets texted.
    if (consent.verifiedBy !== 'EMAIL' && consent.parentPhone) {
      await this.notifier.sendSms(consent.parentPhone, smsText);
    }
  }
}
