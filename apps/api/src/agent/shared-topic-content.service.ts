import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type { AgeMode, TopicSessionView } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { Question, Teaching } from './topic-session.service';

type Locale = 'hi' | 'en';
type LessonRef = TopicSessionView['lesson'];

/** Bumped only when PROMPTS.lesson/PROMPTS.questions in topic-session.service.ts
 *  change in a way that makes an old cached answer no longer representative —
 *  a stale cache under the old key is simply never read again, not deleted. */
export const SHARED_CONTENT_PROMPT_VERSION = 1;

/** Postgres treats two SQL NULLs as distinct in a unique index, which would
 *  let "no lesson" rows for the same key pile up instead of being reused —
 *  so "no lesson" is this literal string, never a column NULL. */
const NO_LESSON = 'NONE';

/** Up to this many checked question sets are cached per topic+lesson — past
 *  that, a fresh write isn't kept (keeps enough variety that one student
 *  reusing sets across sessions rarely repeats, without unbounded growth). */
const MAX_QUESTION_SETS = 3;

/** Rows older than this are no longer read, though expiry here only means
 *  "stop offering it" — a periodic cleanup job is not part of this change,
 *  mirroring SyllabusLibrary's own call to not add one either. */
const EXPIRY_MS = 180 * 86_400_000;

export interface ShareKey {
  topicId: string;
  locale: Locale;
  ageMode: AgeMode;
  level: string | null;
  lesson: LessonRef;
}

/** For the Super Admin moderation list — the topic's name, subject and
 *  (school-track only) class level, so the panel can show a human name
 *  instead of a raw topicId. Both models hold a required, cascading FK to
 *  Topic, so this is never null in practice; the view type still allows
 *  null for the viewer's own fallback-to-id safety net. */
const TOPIC_INCLUDE = { topic: { select: { nameHi: true, nameEn: true, chapter: { select: { subject: { select: { nameHi: true, nameEn: true, course: { select: { classLevel: true } } } } } } } } } as const;

const lessonId = (lesson: LessonRef): string => lesson?.id ?? NO_LESSON;
const lessonHash = (lesson: LessonRef): string | null => (lesson ? createHash('sha256').update(`${lesson.title}\n${lesson.summary ?? ''}`).digest('hex') : null);
const fresh = (builtAt: Date): boolean => builtAt.getTime() > Date.now() - EXPIRY_MS;
const where = (key: ShareKey) => ({ topicId: key.topicId, locale: key.locale, ageMode: key.ageMode, level: key.level ?? '', lessonId: lessonId(key.lesson), promptVersion: SHARED_CONTENT_PROMPT_VERSION });
/** `where(key)` plus "still current": not expired, and the lesson (if any)
 *  hasn't been edited since. Used to filter question-set rows at the query
 *  itself, so a stale row is never fetched or counted in the first place. */
const current = (key: ShareKey) => ({ ...where(key), lessonHash: lessonHash(key.lesson), createdAt: { gt: new Date(Date.now() - EXPIRY_MS) } });

/** Shared topic-session content (OL shared-content reuse): Learn/Examples
 *  and checked Practice/Check question sets, written once for an official
 *  topic and reused by other students who reach the same lesson (or no
 *  lesson). A cache, holding nothing about any student — see
 *  TopicSessionService#ask for where these are read and written, and
 *  the SharedTopicLesson/SharedTopicQuestionSet models for the key shape.
 *  A read or write failure here logs and the caller falls back to writing
 *  fresh content, exactly as if the switch were off. */
@Injectable()
export class SharedTopicContentService {
  private readonly logger = new Logger('SharedTopicContent');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async lessonFor(key: ShareKey): Promise<Teaching | null> {
    try {
      const row = await this.prisma.sharedTopicLesson.findUnique({ where: { topicId_locale_ageMode_level_lessonId_promptVersion: where(key) } });
      if (!row || !fresh(row.createdAt) || row.lessonHash !== lessonHash(key.lesson)) return null;
      this.prisma.sharedTopicLesson.update({ where: { id: row.id }, data: { timesUsed: { increment: 1 }, lastUsedAt: new Date() } }).catch((e: Error) => this.logger.error(`Could not record shared-lesson use: ${e.message}`));
      return { ...(row.content as unknown as Omit<Teaching, 'fromLesson'>), fromLesson: !!key.lesson };
    } catch (e) {
      this.logger.error(`Could not read a shared lesson: ${(e as Error).message}`);
      return null;
    }
  }

  /** `p.orgId` set means an institute student — never written to the shared
   *  store, same exclusion as AU-03's own shared question bank (feedBank). */
  async saveLessonFor(p: Principal, key: ShareKey, teaching: Teaching): Promise<void> {
    if (p.orgId) return;
    const { fromLesson: _fromLesson, ...content } = teaching;
    const data = { ...where(key), lessonHash: lessonHash(key.lesson), content: content as unknown as object, createdAt: new Date(), timesUsed: 0, lastUsedAt: null };
    try {
      await this.prisma.sharedTopicLesson.upsert({ where: { topicId_locale_ageMode_level_lessonId_promptVersion: where(key) }, create: data, update: data });
    } catch (e) {
      this.logger.error(`Could not save a shared lesson: ${(e as Error).message}`);
    }
  }

  /** Picks the least-used set, among up to 3 CURRENT ones (fresh and matching
   *  the lesson's current hash — an expired or lesson-edited row is excluded
   *  at the query itself, never merely skipped after being fetched, so a
   *  stale row can never occupy one of the 3 slots and starve a current
   *  one), that repeats none of `avoid` (texts the student has already been
   *  asked this session, same "- text" key shape as topic-session.service.ts's
   *  own `usable()`). A fresh copy with new question ids — never the shared
   *  row's own ids, so a student's answer is always recorded against their
   *  own copy. */
  async questionsFor(kind: 'practice' | 'check', key: ShareKey, avoid: ReadonlySet<string>): Promise<Question[] | null> {
    try {
      const rows = await this.prisma.sharedTopicQuestionSet.findMany({ where: { ...current(key), kind }, orderBy: { timesUsed: 'asc' }, take: MAX_QUESTION_SETS });
      for (const row of rows) {
        const questions = row.questions as unknown as Question[];
        if (questions.some((q) => avoid.has(`- ${q.text}`))) continue;
        this.prisma.sharedTopicQuestionSet.update({ where: { id: row.id }, data: { timesUsed: { increment: 1 }, lastUsedAt: new Date() } }).catch((e: Error) => this.logger.error(`Could not record shared-question-set use: ${e.message}`));
        return questions.map((q) => ({ ...q, id: randomUUID() }));
      }
      return null;
    } catch (e) {
      this.logger.error(`Could not read shared ${kind} questions: ${(e as Error).message}`);
      return null;
    }
  }

  /** Only ever called with every question checked === true (the caller's
   *  job, per OL's own rule — this just caps how many sets pile up).
   *  `p.orgId` set means an institute student — never written to the shared
   *  store, same exclusion as AU-03's own shared question bank (feedBank).
   *  Stale rows for this exact key+kind (expired, or an old lesson hash from
   *  before the lesson was edited) are deleted first, so they can never
   *  permanently use up the limit of 3 — sharing resumes as soon as a fresh
   *  one is written, rather than being stuck forever once 3 rows pile up,
   *  however old. */
  async saveQuestionsFor(p: Principal, kind: 'practice' | 'check', key: ShareKey, questions: Question[]): Promise<void> {
    if (p.orgId) return;
    try {
      const keyWhere = { ...where(key), kind };
      await this.prisma.sharedTopicQuestionSet.deleteMany({ where: { ...keyWhere, OR: [{ lessonHash: { not: lessonHash(key.lesson) } }, { createdAt: { lte: new Date(Date.now() - EXPIRY_MS) } }] } });
      const count = await this.prisma.sharedTopicQuestionSet.count({ where: keyWhere });
      if (count >= MAX_QUESTION_SETS) return;
      const strip = questions.map(({ id: _id, given: _given, checked: _checked, ...q }) => ({ ...q, checked: true }));
      await this.prisma.sharedTopicQuestionSet.create({ data: { ...where(key), lessonHash: lessonHash(key.lesson), kind, questions: strip as unknown as object } });
    } catch (e) {
      this.logger.error(`Could not save shared ${kind} questions: ${(e as Error).message}`);
    }
  }

  // --- Super Admin moderation (platform-wide, see permissions.ts's
  // shared_content.moderate — same shape as SyllabusLibraryController). ---

  async listLessons() {
    return this.prisma.sharedTopicLesson.findMany({ orderBy: { createdAt: 'desc' }, take: 200, include: TOPIC_INCLUDE });
  }

  async removeLesson(p: Principal, id: string): Promise<void> {
    const row = await this.prisma.sharedTopicLesson.findUnique({ where: { id } });
    if (!row) throw AppError.notFound('Shared lesson not found.');
    await this.prisma.sharedTopicLesson.delete({ where: { id } });
    await this.audit.record({ actorUserId: p.userId, action: 'shared_topic_lesson.removed', targetType: 'SharedTopicLesson', targetId: row.id, result: 'SUCCESS', after: { topicId: row.topicId, locale: row.locale } });
  }

  async listQuestionSets() {
    return this.prisma.sharedTopicQuestionSet.findMany({ orderBy: { createdAt: 'desc' }, take: 200, include: TOPIC_INCLUDE });
  }

  async removeQuestionSet(p: Principal, id: string): Promise<void> {
    const row = await this.prisma.sharedTopicQuestionSet.findUnique({ where: { id } });
    if (!row) throw AppError.notFound('Shared question set not found.');
    await this.prisma.sharedTopicQuestionSet.delete({ where: { id } });
    await this.audit.record({ actorUserId: p.userId, action: 'shared_topic_question_set.removed', targetType: 'SharedTopicQuestionSet', targetId: row.id, result: 'SUCCESS', after: { topicId: row.topicId, locale: row.locale, kind: row.kind } });
  }
}
