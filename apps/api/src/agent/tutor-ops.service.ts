import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type Anthropic from '@anthropic-ai/sdk';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { TutorHealthView } from '@rajyarank/contracts';
import { ENV } from '../config/config.module';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { NotifierService } from '../notifications/notifier.service';
import { costUsd, createClaudeClient, describeClaudeError } from './claude-client';
import { modelFor } from './models';
import { AccuracySetService } from './accuracy-set.service';

const TICK_MS = 60_000;
/** A little under 15 minutes, so a tick that comes slightly early still counts. */
const CHECK_EVERY_MS = 14.5 * 60_000;
const ROW = { id: 'default' };

/** Days run 6 AM to 6 AM Indian time (00:30 UTC), which is when "resting until
 *  6 AM" ends. */
export function spendDay(now = new Date()): string {
  return new Date(now.getTime() - 30 * 60_000).toISOString().slice(0, 10);
}

interface Alert { subjectHi: string; subjectEn: string; bodyHi: string; bodyEn: string }

/** Keeps the tutor's cost and health in view (OL-06): counts what Claude costs,
 *  stops Free students at the daily limit, and emails Super Admins. */
@Injectable()
export class TutorOpsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('TutorOps');
  private readonly client: Anthropic | null;
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly features: FeatureFlagsService,
    private readonly notifier: NotifierService,
    private readonly accuracySet: AccuracySetService,
  ) {
    this.client = createClaudeClient(env);
  }

  onModuleInit() {
    this.timer = setInterval(() => void this.checkHealthIfDue().catch((e: Error) => this.logger.error(`Health check did not run: ${e.message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Not upsert(): several API copies start together, and Prisma's can then
   *  fail on the row another copy has just made. */
  private async settings() {
    const row = await this.prisma.tutorOps.findUnique({ where: ROW });
    if (row) return row;
    await this.prisma.tutorOps.createMany({ data: [ROW], skipDuplicates: true });
    return this.prisma.tutorOps.findUniqueOrThrow({ where: ROW });
  }

  private async spentToday(): Promise<number> {
    return (await this.prisma.aiSpendDay.findUnique({ where: { day: spendDay() } }))?.spentUsd ?? 0;
  }

  /** True once today's spending has reached the limit. */
  async isResting(): Promise<boolean> {
    if (!(await this.features.isOn('tutor_spend_guard'))) return false;
    const [spent, { dailyLimitUsd }] = await Promise.all([this.spentToday(), this.settings()]);
    return spent >= dailyLimitUsd;
  }

  /** Counts one answer from Claude, for the day and for the student who asked.
   *  Never throws: the student already has a paid-for answer on the way. */
  async recordUsage(usage: Anthropic.Usage | undefined, model: string, asker?: Pick<Principal, 'kind' | 'userId'>): Promise<void> {
    if (!usage) return;
    try {
      const cost = costUsd(model, usage);
      const day = spendDay();
      const { spentUsd } = await this.prisma.aiSpendDay.upsert({
        where: { day },
        create: { day, spentUsd: cost, calls: 1 },
        update: { spentUsd: { increment: cost }, calls: { increment: 1 } },
      });
      await this.addUsage(asker, day, { questions: 0, costUsd: cost });
      await this.alertOnSpend(day, spentUsd);
    } catch (err) {
      this.logger.error(`Could not record AI spending: ${(err as Error).message}`);
    }
  }

  /** One question the student got an answer to. */
  async countQuestion(asker: Pick<Principal, 'kind' | 'userId'>): Promise<void> {
    try {
      await this.addUsage(asker, spendDay(), { questions: 1, costUsd: 0 });
    } catch (err) {
      this.logger.error(`Could not count a tutor question: ${(err as Error).message}`);
    }
  }

  /** One or more practice/check questions shown without the second-pass
   *  answer check actually running (FX-03) — so a broken checker is noticed
   *  from the admin screen, not only from the student-facing label. Never
   *  throws: the student already has their (unchecked) questions. */
  async recordAnswerCheckMiss(count: number): Promise<void> {
    try {
      await this.settings();
      await this.prisma.tutorOps.update({ where: ROW, data: { answerCheckMisses: { increment: count } } });
    } catch (err) {
      this.logger.error(`Could not record an answer-check miss: ${(err as Error).message}`);
    }
  }

  private async addUsage(asker: Pick<Principal, 'kind' | 'userId'> | undefined, day: string, add: { questions: number; costUsd: number }) {
    if (asker?.kind !== 'STUDENT') return;
    const { userId } = asker;
    await this.prisma.tutorUsageDay.upsert({
      where: { userId_day: { userId, day } },
      create: { userId, day, ...add },
      update: { questions: { increment: add.questions }, costUsd: { increment: add.costUsd } },
    });
  }

  private async alertOnSpend(day: string, spent: number): Promise<void> {
    if (!(await this.features.isOn('tutor_spend_guard'))) return;
    const { dailyLimitUsd: limit } = await this.settings();
    if (spent < limit * 0.8) return;
    const full = spent >= limit;
    // Whoever sets the time sends the email, so many answers at once send one.
    const now = new Date();
    const claimed = full
      ? await this.prisma.aiSpendDay.updateMany({ where: { day, alert100At: null }, data: { alert100At: now, alert80At: now } })
      : await this.prisma.aiSpendDay.updateMany({ where: { day, alert80At: null }, data: { alert80At: now } });
    if (claimed.count === 0) return;
    await this.emailSuperAdmins(
      full
        ? {
            subjectHi: 'RajyaRank AI ट्यूटर आज की खर्च सीमा तक पहुँच गया', subjectEn: 'RajyaRank AI Tutor has reached today’s spending limit',
            bodyHi: `आज AI पर $${spent.toFixed(2)} खर्च हुए। सीमा $${limit} है। मुफ़्त छात्रों के लिए ट्यूटर सुबह 6 बजे तक रुका है। पेड छात्र और संस्थान के क्रेडिट वाले छात्र पूछते रह सकते हैं।`,
            bodyEn: `AI has cost $${spent.toFixed(2)} today. The limit is $${limit}. The tutor is resting for Free students until 6 AM. Paid students, and students using their institute’s credits, can keep asking.`,
          }
        : {
            subjectHi: 'RajyaRank AI ट्यूटर ने आज की खर्च सीमा का 80% इस्तेमाल किया', subjectEn: 'RajyaRank AI Tutor has used 80% of today’s spending limit',
            bodyHi: `आज AI पर $${spent.toFixed(2)} खर्च हुए। सीमा $${limit} है। सीमा पूरी होने पर मुफ़्त छात्रों के लिए ट्यूटर सुबह 6 बजे तक रुकेगा।`,
            bodyEn: `AI has cost $${spent.toFixed(2)} today. The limit is $${limit}. When it’s reached, the tutor rests for Free students until 6 AM.`,
          },
    );
  }

  /** Runs on every API copy each minute. The one that claims the slot asks. */
  async checkHealthIfDue(): Promise<void> {
    if (!this.client || !(await this.features.isOn('tutor_health_check'))) return;
    await this.settings();
    const now = new Date();
    const claimed = await this.prisma.tutorOps.updateMany({
      where: { ...ROW, OR: [{ healthClaimedAt: null }, { healthClaimedAt: { lt: new Date(now.getTime() - CHECK_EVERY_MS) } }] },
      data: { healthClaimedAt: now },
    });
    if (claimed.count === 1) await this.checkHealth(this.client);
  }

  private async checkHealth(client: Anthropic): Promise<void> {
    let error: string | null = null;
    try {
      // A fixed question with no student, chat or tools behind it.
      const model = modelFor(this.env, 'health_check');
      const res = await client.messages.create({ model, max_tokens: 200, messages: [{ role: 'user', content: 'What is 7 + 5? Reply with the number only.' }] });
      await this.recordUsage(res.usage, model);
    } catch (err) {
      error = describeClaudeError(err);
      this.logger.error(`Tutor health check failed: ${error}`);
    }
    await this.prisma.tutorOps.update({ where: ROW, data: { healthCheckedAt: new Date(), healthOk: !error, healthError: error } });

    // One email when it breaks and one when it works again, not one every 15 minutes.
    const changed = await this.prisma.tutorOps.updateMany({
      where: { ...ROW, failAlertedAt: error ? null : { not: null } },
      data: { failAlertedAt: error ? new Date() : null },
    });
    if (changed.count === 0) return;
    await this.emailSuperAdmins(
      error
        ? {
            subjectHi: 'RajyaRank AI ट्यूटर जवाब नहीं दे रहा', subjectEn: 'RajyaRank AI Tutor isn’t answering',
            bodyHi: `जाँच का सवाल विफल रहा (${error})। API key, Anthropic खाते का बैलेंस और status.claude.com देखें। ठीक होने पर हम फिर ईमेल करेंगे।`,
            bodyEn: `The test question failed (${error}). Check the API key, the Anthropic account balance and status.claude.com. We’ll email again when it works.`,
          }
        : { subjectHi: 'RajyaRank AI ट्यूटर फिर से काम कर रहा है', subjectEn: 'RajyaRank AI Tutor is working again', bodyHi: 'जाँच के सवाल का जवाब मिल गया।', bodyEn: 'The test question was answered.' },
    );
  }

  private async emailSuperAdmins(a: Alert): Promise<void> {
    const admins = await this.prisma.user.findMany({
      where: { kind: 'STAFF', status: 'ACTIVE', deletedAt: null, roles: { some: { role: { key: 'SUPER_ADMIN' } } } },
      select: { email: true, locale: true },
    });
    for (const { email, locale } of admins) {
      if (!email) continue;
      const hi = locale === 'hi';
      const where = hi ? 'एडमिन पोर्टल → फ़ीचर स्विच → ट्यूटर की स्थिति' : 'Admin portal → Feature Switches → Tutor health';
      await this.notifier.sendEmail({ to: email, subject: hi ? a.subjectHi : a.subjectEn, html: `<p>${hi ? a.bodyHi : a.bodyEn}</p><p>${where}</p>`, locale: hi ? 'hi' : 'en' });
    }
  }

  async health(): Promise<TutorHealthView> {
    const [flags, spentTodayUsd, s, lastAccuracyRun] = await Promise.all([this.features.list(), this.spentToday(), this.settings(), this.accuracySet.latestRun()]);
    const on = (key: string) => flags.find((f) => f.key === key)?.enabled ?? false;
    return {
      tutorOn: on('student_tutor'),
      keyPresent: this.client !== null,
      guardOn: on('tutor_spend_guard'),
      healthCheckOn: on('tutor_health_check'),
      spentTodayUsd,
      dailyLimitUsd: s.dailyLimitUsd,
      lastCheck: s.healthCheckedAt ? { at: s.healthCheckedAt.toISOString(), ok: s.healthOk ?? false, error: s.healthError } : null,
      lastAccuracyRun,
      answerCheckMisses: s.answerCheckMisses,
    };
  }

  async setDailyLimit(actor: Principal, dailyLimitUsd: number): Promise<TutorHealthView> {
    const before = await this.settings();
    await this.prisma.tutorOps.update({ where: ROW, data: { dailyLimitUsd } });
    // A new limit gets its own 80% and 100% emails.
    await this.prisma.aiSpendDay.updateMany({ where: { day: spendDay() }, data: { alert80At: null, alert100At: null } });
    await this.audit.record({
      actorUserId: actor.userId, action: 'tutor.daily_limit_updated', targetType: 'TutorOps', targetId: ROW.id, result: 'SUCCESS',
      before: { dailyLimitUsd: before.dailyLimitUsd }, after: { dailyLimitUsd },
    });
    return this.health();
  }
}
