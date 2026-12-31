import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

// Free-tier default from the approved plan ("5 tutor questions a day" on the
// prototype's Free plan card). Phase 11 ties this to the student's actual
// plan; until then every student gets the Free-plan cap. Exported so AT-03's
// tutor-status endpoint can show the same number a student with no plan and
// no Plus/Pro entitlement is actually capped at.
export const DEFAULT_DAILY_STUDENT_MESSAGES = 5;
/** "Check this" uses the costly model, so it has its own small limit (OL-13). */
export const DAILY_CHECKS = 3;
/** Web searches one student can cause in a day. With `fair_limits` on, the
 *  student's plan sets it for questions the plan pays for. */
export const DAILY_LOOKUPS = 6;
/** New syllabuses the strong model writes for one student (OL-12). One already
 *  kept for others, or RajyaRank's own, costs nothing and isn't counted. */
export const DAILY_DRAFTS = 3;
const DAY_SECONDS = 24 * 60 * 60;
const MONTH_SECONDS = 32 * DAY_SECONDS;
const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const monthOf = (at: Date) => at.toISOString().slice(0, 7);
const today = () => dayOf(new Date());
/** When the daily numbers start again: midnight UTC, 5:30 AM in India. */
export const nextReset = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

/** Per-user daily message quota (Phase 9) — a fixed-window Redis counter,
 *  same primitive Analytics/Auth already use for rate limiting
 *  (RedisService.allow), just keyed per calendar day per user. */
@Injectable()
export class AgentQuotaService {
  constructor(private readonly redis: RedisService) {}

  async consume(userId: string, limit = DEFAULT_DAILY_STUDENT_MESSAGES): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10);
    return this.redis.allow(`agent:quota:${userId}:${day}`, limit, DAY_SECONDS);
  }

  /** AT-02 — the Academic Head's own per-student daily cap on
   *  institute-paid STUDENT_TUTOR turns, scoped per org per student so one
   *  institute's limit never shares a counter with another (or with the
   *  student's own personal plan cap above, which is a separate key). */
  async consumeOrgStudentDaily(orgId: string, studentId: string, limit: number): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10);
    return this.redis.allow(`agent:org-quota:${orgId}:${studentId}:${day}`, limit, DAY_SECONDS);
  }

  /** Gives a question back when the tutor never answered it (OL-06). `askedAt`
   *  finds the right day when a turn runs past midnight. */
  async giveBack(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:quota:${userId}:${askedAt.toISOString().slice(0, 10)}`);
  }

  async giveBackOrgStudentDaily(orgId: string, studentId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:org-quota:${orgId}:${studentId}:${askedAt.toISOString().slice(0, 10)}`);
  }

  async orgUsedToday(orgId: string, studentId: string): Promise<number> {
    return this.redis.peek(`agent:org-quota:${orgId}:${studentId}:${new Date().toISOString().slice(0, 10)}`);
  }

  /** AT-03 — today's personal-cap usage so far, for the tutor-status
   *  endpoint. Same key as consume() above; never increments it. */
  async usedToday(userId: string): Promise<number> {
    const day = new Date().toISOString().slice(0, 10);
    return this.redis.peek(`agent:quota:${userId}:${day}`);
  }

  async consumeCheck(userId: string): Promise<boolean> {
    return this.redis.allow(`agent:check:${userId}:${today()}`, DAILY_CHECKS, DAY_SECONDS);
  }

  async giveBackCheck(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:check:${userId}:${askedAt.toISOString().slice(0, 10)}`);
  }

  async consumeDraft(userId: string): Promise<boolean> {
    return this.redis.allow(`agent:draft:${userId}:${today()}`, DAILY_DRAFTS, DAY_SECONDS);
  }

  async giveBackDraft(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:draft:${userId}:${askedAt.toISOString().slice(0, 10)}`);
  }

  /** Counts one use of something a plan limits (OL-07). A refusal isn't
   *  counted, so a bigger plan bought today starts from what was really used. */
  private async take(key: string, limit: number | null, seconds: number): Promise<boolean> {
    if (await this.redis.allow(key, limit ?? Infinity, seconds)) return true;
    await this.redis.giveBack(key);
    return false;
  }

  /** One question of the student's own plan. */
  async takeMessage(userId: string, limit: number | null): Promise<boolean> {
    return this.take(`agent:quota:${userId}:${today()}`, limit, DAY_SECONDS);
  }

  async takePhoto(userId: string, limit: number | null): Promise<boolean> {
    return this.take(`agent:photo:${userId}:${today()}`, limit, DAY_SECONDS);
  }

  async giveBackPhoto(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:photo:${userId}:${dayOf(askedAt)}`);
  }

  async photosUsed(userId: string): Promise<number> {
    return this.redis.peek(`agent:photo:${userId}:${today()}`);
  }

  async takeMonthlyDraft(userId: string, limit: number | null): Promise<boolean> {
    return this.take(`agent:draft-month:${userId}:${monthOf(new Date())}`, limit, MONTH_SECONDS);
  }

  async giveBackMonthlyDraft(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:draft-month:${userId}:${monthOf(askedAt)}`);
  }

  async draftsThisMonth(userId: string): Promise<number> {
    return this.redis.peek(`agent:draft-month:${userId}:${monthOf(new Date())}`);
  }

  async lookupsLeft(userId: string, limit = DAILY_LOOKUPS): Promise<number> {
    return Math.max(0, limit - (await this.redis.peek(`agent:lookup:${userId}:${today()}`)));
  }

  /** Counted after the answer: only Claude knows how many searches it made. */
  async addLookups(userId: string, count: number): Promise<void> {
    for (let i = 0; i < count; i++) await this.redis.allow(`agent:lookup:${userId}:${today()}`, DAILY_LOOKUPS, DAY_SECONDS);
  }

  /** AU-01 — one AI-made test, against the student's plan's own
   *  aiTestsPerDay (a separate counter from the tutor-chat quota above:
   *  making a test never spends one of today's tutor questions). */
  async takeAiTest(userId: string, limit: number | null): Promise<boolean> {
    return this.take(`agent:ai-test:${userId}:${today()}`, limit, DAY_SECONDS);
  }

  async giveBackAiTest(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:ai-test:${userId}:${dayOf(askedAt)}`);
  }

  /** AU-05 fix — one paper marked without an answer key, against the
   *  student's plan's own papersMarkedPerDay (a separate counter from the
   *  tutor-chat quota above, same shape as takeAiTest/aiTestsPerDay). */
  async takePaperMark(userId: string, limit: number | null): Promise<boolean> {
    return this.take(`agent:paper-mark:${userId}:${today()}`, limit, DAY_SECONDS);
  }

  async giveBackPaperMark(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:paper-mark:${userId}:${dayOf(askedAt)}`);
  }

  /** AU-06 fix — one written answer marked, against the student's plan's own
   *  writtenAnswersPerDay. */
  async takeWrittenAnswer(userId: string, limit: number | null): Promise<boolean> {
    return this.take(`agent:written-answer:${userId}:${today()}`, limit, DAY_SECONDS);
  }

  async giveBackWrittenAnswer(userId: string, askedAt: Date): Promise<void> {
    await this.redis.giveBack(`agent:written-answer:${userId}:${dayOf(askedAt)}`);
  }

  async aiTestsUsedToday(userId: string): Promise<number> {
    return this.redis.peek(`agent:ai-test:${userId}:${today()}`);
  }
}
