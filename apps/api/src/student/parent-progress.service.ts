import { Injectable, Logger } from '@nestjs/common';
import type { ParentProgressCode, ParentProgressView } from '@rajyarank/contracts';
import { spendDay } from '../agent/tutor-ops.service';
import { AuditService } from '../audit/audit.service';
import { OtpService } from '../auth/otp.service';
import { AppError } from '../common/errors/app-error';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { parentProgressCodeEmail } from '../notifications/email-templates/auth';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { firstNameOf, isUnder18 } from './parent-consent.util';
import { PROGRESS_SELECT, activeMinutes, classOf, parentSees, type Span } from './parent-progress.util';

const DAY_MS = 86_400_000;
const DAYS = 7;
const CODE_TTL_SECONDS = 15 * 60;
const MAX_TOPICS = 20;
const MAX_MESSAGES = 200;

const CHILD_SELECT = {
  ...PROGRESS_SELECT, userId: true, isMinor: true, dateOfBirth: true,
  user: { select: { displayName: true } },
} as const;

/** A parent sees how their child is doing (OL-08). No account and no lasting
 *  sign-in: a code to the email that gave consent opens the page once. */
@Injectable()
export class ParentProgressService {
  private readonly logger = new Logger(ParentProgressService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly otp: OtpService,
    private readonly features: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  /** Only a proven address, a consent that stands, and a child who is still one. */
  private async children(email: string) {
    const profiles = await this.prisma.studentProfile.findMany({
      where: { isMinor: true, user: { status: 'ACTIVE', deletedAt: null }, parentConsent: { parentEmail: email, verifiedBy: 'EMAIL', otpVerifiedAt: { not: null }, revokedAt: null } },
      select: CHILD_SELECT,
      orderBy: { createdAt: 'asc' },
      take: 10,
    });
    return profiles.filter((p) => !p.dateOfBirth || isUnder18(p.dateOfBirth));
  }

  /** The answer, its limits and its timing are the same whether or not we know
   *  the email, so nobody can find out who is a parent here. */
  async sendCode({ email, locale }: ParentProgressCode, ip?: string): Promise<{ sent: true }> {
    await this.features.assertOn('parent_link');
    if (!(await this.redis.allow(`parent-progress:${email}`, 5, 15 * 60))) throw AppError.otpTooManyAttempts();
    const send = async () => {
      if (!(await this.children(email)).length) return;
      await this.otp.request(email, 'EMAIL', 'PARENT_PROGRESS', ip, { ttlSeconds: CODE_TTL_SECONDS, locale, build: (code, minutes) => parentProgressCodeEmail(locale, code, minutes) });
    };
    void send().catch((e: Error) => this.logger.error(`Progress code not sent: ${e.message}`));
    return { sent: true };
  }

  async open(email: string, code: string): Promise<ParentProgressView[]> {
    await this.features.assertOn('parent_link');
    if (!(await this.redis.allow(`parent-progress-try:${email}`, 5, 15 * 60))) throw AppError.otpTooManyAttempts();
    try {
      await this.otp.verify(email, 'PARENT_PROGRESS', code);
    } catch (e) {
      if (e instanceof AppError) throw AppError.otpInvalid(); // an expired code would show the email is known
      throw e;
    }
    const children = await this.children(email);
    for (const c of children) await this.audit.record({ actorUserId: null, action: 'parent_progress.opened', targetType: 'User', targetId: c.userId, result: 'SUCCESS', after: { chats: parentSees(c) === 'CHATS' } });
    return Promise.all(children.map((c) => this.progressOf(c)));
  }

  private async progressOf(child: Awaited<ReturnType<ParentProgressService['children']>>[number]): Promise<ParentProgressView> {
    const studentId = child.userId;
    const from = new Date(Date.now() - DAYS * DAY_MS);
    const now = new Date();
    const taken = { where: { studentId, startedAt: { gte: from } }, select: { startedAt: true, submittedAt: true } };
    const [usage, messages, sessions, items, lessons, ...tests] = await Promise.all([
      this.prisma.tutorUsageDay.findMany({ where: { userId: studentId, day: { gte: spendDay(new Date(now.getTime() - (DAYS - 1) * DAY_MS)) } } }),
      this.prisma.agentChatMessage.findMany({
        where: { createdAt: { gte: from }, chat: { userId: studentId, kind: 'STUDENT_TUTOR' } },
        orderBy: { createdAt: 'desc' }, take: MAX_MESSAGES,
        select: { chatId: true, role: true, bodyText: true, createdAt: true, photoAssetId: true },
      }),
      this.prisma.topicSession.findMany({
        where: { studentId, updatedAt: { gte: from } }, orderBy: { updatedAt: 'desc' },
        select: { updatedAt: true, passedAt: true, customTopicId: true, topicId: true, customTopic: { select: { name: true } }, topic: { select: { nameHi: true, nameEn: true } } },
      }),
      this.prisma.planItem.findMany({
        where: { status: 'DONE', completedAt: { gte: from }, plan: { studentId } }, orderBy: { completedAt: 'desc' },
        select: { completedAt: true, topicId: true, customTopicId: true, customTopic: { select: { name: true } } },
      }),
      this.prisma.lessonProgress.findMany({
        where: { studentId, lastAccessedAt: { gte: from } }, orderBy: { lastAccessedAt: 'desc' },
        select: { lastAccessedAt: true, videoPositionSeconds: true, completedAt: true, lesson: { select: { topicId: true, topic: { select: { nameHi: true, nameEn: true } } } } },
      }),
      this.prisma.attempt.findMany(taken),
      this.prisma.personalQuizAttempt.findMany(taken),
      this.prisma.studentPaperAttempt.findMany(taken),
      this.prisma.placementAttempt.findMany(taken),
    ]);

    const spans: Span[] = [
      ...messages.map((m): Span => [m.createdAt, m.createdAt]),
      ...sessions.map((s): Span => [s.updatedAt, s.updatedAt]),
      ...items.map((i): Span => [i.completedAt!, i.completedAt!]),
      // Where the video had got to is all we know about how long it was open.
      ...lessons.map((l): Span => [new Date(l.lastAccessedAt.getTime() - Math.min(l.videoPositionSeconds, 3600) * 1000), l.lastAccessedAt]),
      ...tests.flat().map((t): Span => [t.startedAt, t.submittedAt ?? t.startedAt]),
    ];

    const planTopicIds = items.flatMap((i) => (i.topicId && !i.customTopicId ? [i.topicId] : []));
    const named = new Map((planTopicIds.length ? await this.prisma.topic.findMany({ where: { id: { in: planTopicIds } }, select: { id: true, nameHi: true, nameEn: true } }) : []).map((t) => [t.id, t]));
    const topics = new Map<string, ParentProgressView['topics'][number]>();
    const add = (id: string | null, name: { nameHi: string; nameEn: string } | null | undefined, done: boolean) => {
      if (!id || !name) return;
      const had = topics.get(id);
      topics.set(id, { nameHi: name.nameHi, nameEn: name.nameEn, done: done || !!had?.done });
    };
    const own = (t: { name: string } | null) => t && { nameHi: t.name, nameEn: t.name };
    for (const s of sessions) add(s.customTopicId ?? s.topicId, own(s.customTopic) ?? s.topic, !!s.passedAt);
    for (const i of items) add(i.customTopicId ?? i.topicId, own(i.customTopic) ?? named.get(i.topicId ?? ''), true);
    for (const l of lessons) add(l.lesson.topicId, l.lesson.topic, !!l.completedAt);

    return {
      childFirstName: firstNameOf(child.user.displayName),
      classLevel: classOf(child),
      minutes: activeMinutes(spans, from),
      activeDays: new Set(spans.map(([, end]) => spendDay(end))).size,
      questions: usage.reduce((n, u) => n + u.questions, 0),
      questionsToday: usage.find((u) => u.day === spendDay(now))?.questions ?? 0,
      topics: [...topics.values()].slice(0, MAX_TOPICS),
      chats: parentSees(child) === 'CHATS' ? chatsOf(messages) : null,
    };
  }
}

function chatsOf(newestFirst: { chatId: string; role: string; bodyText: string; createdAt: Date; photoAssetId: string | null }[]): NonNullable<ParentProgressView['chats']> {
  const chats = new Map<string, NonNullable<ParentProgressView['chats']>[number]>();
  for (const m of newestFirst) {
    const chat = chats.get(m.chatId) ?? { at: m.createdAt.toISOString(), messages: [] };
    chat.messages.unshift({ fromChild: m.role === 'USER', text: m.bodyText, photo: !!m.photoAssetId });
    chats.set(m.chatId, chat);
  }
  return [...chats.values()];
}
