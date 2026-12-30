import { createHash } from 'node:crypto';
import type { Principal } from '@rajyarank/auth';
import { SHARED_CONTENT_PROMPT_VERSION, SharedTopicContentService, type ShareKey } from './shared-topic-content.service';

const lessonHashOf = (lesson: { title: string; summary: string | null }) => createHash('sha256').update(`${lesson.title}\n${lesson.summary ?? ''}`).digest('hex');

/** OL shared-content reuse: the cache itself, independent of
 *  TopicSessionService (see topic-session.service.spec.ts's own
 *  "shared topic-session content reuse" block for the caller-side rules —
 *  mastery-hint gating, the official-topic-only gate, and the save guard). */

function studentPrincipal(orgId: string | null = null): Principal {
  return { userId: 'student-1', kind: 'STUDENT', orgId, status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

const KEY: ShareKey = { topicId: 'topic-1', locale: 'en', ageMode: 'standard', level: 'Class 8', lesson: { id: 'lesson-1', title: 'Fractions', summary: 'A summary' } };
const WHERE = { topicId: 'topic-1', locale: 'en', ageMode: 'standard', level: 'Class 8', lessonId: 'lesson-1', promptVersion: SHARED_CONTENT_PROMPT_VERSION };

function buildService() {
  const sharedTopicLesson = { findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}), upsert: jest.fn().mockResolvedValue({}), findMany: jest.fn(), delete: jest.fn() };
  const sharedTopicQuestionSet = { findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn().mockResolvedValue({}), count: jest.fn(), create: jest.fn().mockResolvedValue({}), delete: jest.fn(), deleteMany: jest.fn().mockResolvedValue({ count: 0 }) };
  const prisma = { sharedTopicLesson, sharedTopicQuestionSet };
  const audit = { record: jest.fn() };
  const service = new SharedTopicContentService(prisma as never, audit as never);
  return { service, prisma, audit };
}

const FRESH = new Date();
const STALE = new Date(Date.now() - 200 * 86_400_000);

describe('SharedTopicContentService — lessonFor/saveLessonFor', () => {
  it('a matching, fresh, same-hash row is returned, fromLesson set true for a lesson-backed key', async () => {
    const { service, prisma } = buildService();
    // Compute the real hash the service itself would use, so the row "matches".
    const hash = lessonHashOf(KEY.lesson!);
    prisma.sharedTopicLesson.findUnique.mockResolvedValueOnce({ id: 'row-1', createdAt: FRESH, lessonHash: hash, content: { explanation: 'E', examples: [] } });
    const got = await service.lessonFor(KEY);
    expect(got).toEqual({ explanation: 'E', examples: [], fromLesson: true });
    expect(prisma.sharedTopicLesson.findUnique).toHaveBeenCalledWith({ where: { topicId_locale_ageMode_level_lessonId_promptVersion: WHERE } });
  });

  it('a stale (expired) row is not reused', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.findUnique.mockResolvedValueOnce({ id: 'row-1', createdAt: STALE, lessonHash: null, content: { explanation: 'E', examples: [] } });
    expect(await service.lessonFor({ ...KEY, lesson: null })).toBeNull();
  });

  it("a row whose lesson hash no longer matches the lesson's current title/summary is not reused", async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.findUnique.mockResolvedValueOnce({ id: 'row-1', createdAt: FRESH, lessonHash: 'stale-hash', content: { explanation: 'E', examples: [] } });
    expect(await service.lessonFor(KEY)).toBeNull();
  });

  it('no row at all is a clean miss, not an error', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.findUnique.mockResolvedValueOnce(null);
    expect(await service.lessonFor(KEY)).toBeNull();
  });

  it('a read failure is logged and treated as a miss, never thrown to the caller', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.findUnique.mockRejectedValueOnce(new Error('db down'));
    await expect(service.lessonFor(KEY)).resolves.toBeNull();
  });

  it('a "no lesson" key is looked up with the NONE sentinel, never a SQL NULL', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.findUnique.mockResolvedValueOnce(null);
    await service.lessonFor({ ...KEY, lesson: null });
    expect(prisma.sharedTopicLesson.findUnique).toHaveBeenCalledWith({ where: { topicId_locale_ageMode_level_lessonId_promptVersion: { ...WHERE, lessonId: 'NONE' } } });
  });

  it('a different locale, level or lesson is a different key entirely (never matched)', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.findUnique.mockResolvedValue(null);
    await service.lessonFor({ ...KEY, locale: 'hi' });
    await service.lessonFor({ ...KEY, level: 'Class 10' });
    await service.lessonFor({ ...KEY, lesson: { id: 'lesson-2', title: 'Other', summary: null } });
    const keys = prisma.sharedTopicLesson.findUnique.mock.calls.map((c: unknown[]) => (c[0] as { where: { topicId_locale_ageMode_level_lessonId_promptVersion: unknown } }).where.topicId_locale_ageMode_level_lessonId_promptVersion);
    expect(new Set(keys.map((k: unknown) => JSON.stringify(k))).size).toBe(3);
  });

  it('saveLessonFor upserts under the exact same key, strips fromLesson, and stamps the current lesson hash', async () => {
    const { service, prisma } = buildService();
    await service.saveLessonFor(studentPrincipal(), KEY, { explanation: 'E', examples: [], fromLesson: true });
    const call = prisma.sharedTopicLesson.upsert.mock.calls[0]![0];
    expect(call.where).toEqual({ topicId_locale_ageMode_level_lessonId_promptVersion: WHERE });
    expect(call.create.content).toEqual({ explanation: 'E', examples: [] });
    expect(call.create.lessonHash).toBeTruthy();
  });

  it('an institute student (orgId set) never writes to the shared store', async () => {
    const { service, prisma } = buildService();
    await service.saveLessonFor(studentPrincipal('org-1'), KEY, { explanation: 'E', examples: [], fromLesson: true });
    expect(prisma.sharedTopicLesson.upsert).not.toHaveBeenCalled();
  });

  it('a write failure is logged, never thrown to the caller', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.upsert.mockRejectedValueOnce(new Error('db down'));
    await expect(service.saveLessonFor(studentPrincipal(), KEY, { explanation: 'E', examples: [], fromLesson: true })).resolves.toBeUndefined();
  });
});

const sharedQuestion = (id: string, text: string) => ({ id, text, options: [{ key: 'A', text: 'a' }, { key: 'B', text: 'b' }], correctKey: 'A', explanation: null, checked: true });

describe('SharedTopicContentService — questionsFor/saveQuestionsFor', () => {
  it('the least-used matching set is returned with freshly generated ids, and marked used', async () => {
    const { service, prisma } = buildService();
    const hash = lessonHashOf(KEY.lesson!);
    prisma.sharedTopicQuestionSet.findMany.mockResolvedValueOnce([{ id: 'row-1', createdAt: FRESH, lessonHash: hash, questions: [sharedQuestion('orig-1', 'c1')] }]);
    const got = await service.questionsFor('check', KEY, new Set());
    expect(got).toHaveLength(1);
    expect(got![0]!.text).toBe('c1');
    expect(got![0]!.id).not.toBe('orig-1');
    expect(prisma.sharedTopicQuestionSet.update).toHaveBeenCalledWith({ where: { id: 'row-1' }, data: expect.objectContaining({ timesUsed: { increment: 1 } }) });
  });

  it('a set that repeats a question the student has already been asked is skipped in favour of the next one', async () => {
    const { service, prisma } = buildService();
    const hash = lessonHashOf(KEY.lesson!);
    prisma.sharedTopicQuestionSet.findMany.mockResolvedValueOnce([
      { id: 'row-1', createdAt: FRESH, lessonHash: hash, questions: [sharedQuestion('a', 'already asked')] },
      { id: 'row-2', createdAt: FRESH, lessonHash: hash, questions: [sharedQuestion('b', 'fresh to this student')] },
    ]);
    const got = await service.questionsFor('check', KEY, new Set(['- already asked']));
    expect(got![0]!.text).toBe('fresh to this student');
  });

  it('every candidate repeating something already asked is a clean miss (caller falls back to Claude)', async () => {
    const { service, prisma } = buildService();
    const hash = lessonHashOf(KEY.lesson!);
    prisma.sharedTopicQuestionSet.findMany.mockResolvedValueOnce([{ id: 'row-1', createdAt: FRESH, lessonHash: hash, questions: [sharedQuestion('a', 'already asked')] }]);
    expect(await service.questionsFor('check', KEY, new Set(['- already asked']))).toBeNull();
  });

  it('questionsFor asks the database for only current rows (not expired, matching the lesson\u2019s current hash) — an expired or lesson-edited row can never occupy one of the 3 read slots', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicQuestionSet.findMany.mockResolvedValueOnce([]);
    await service.questionsFor('check', KEY, new Set());
    const call = prisma.sharedTopicQuestionSet.findMany.mock.calls[0]![0];
    expect(call.where).toMatchObject({ ...WHERE, kind: 'check', lessonHash: lessonHashOf(KEY.lesson!) });
    expect(call.where.createdAt.gt).toBeInstanceOf(Date);
    expect(call.take).toBe(3);
  });

  it('saveQuestionsFor keeps only up to 3 sets per key+kind', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicQuestionSet.count.mockResolvedValueOnce(3);
    await service.saveQuestionsFor(studentPrincipal(), 'check', KEY, [sharedQuestion('a', 'c1')]);
    expect(prisma.sharedTopicQuestionSet.create).not.toHaveBeenCalled();
  });

  it('saveQuestionsFor deletes stale rows for this exact key+kind before counting, so 3 old (expired or lesson-edited) rows never block a new one forever', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicQuestionSet.deleteMany.mockResolvedValueOnce({ count: 3 }); // 3 stale rows cleaned up
    prisma.sharedTopicQuestionSet.count.mockResolvedValueOnce(0); // none left that are still current
    await service.saveQuestionsFor(studentPrincipal(), 'check', KEY, [sharedQuestion('a', 'c1')]);
    expect(prisma.sharedTopicQuestionSet.deleteMany).toHaveBeenCalledTimes(1);
    const deleteWhere = prisma.sharedTopicQuestionSet.deleteMany.mock.calls[0]![0].where;
    expect(deleteWhere).toMatchObject({ ...WHERE, kind: 'check' });
    expect(deleteWhere.OR).toEqual([{ lessonHash: { not: lessonHashOf(KEY.lesson!) } }, { createdAt: { lte: expect.any(Date) } }]);
    // The count that decides the cap is taken only after the stale ones are
    // gone, and is never itself re-filtered by hash/expiry (nothing stale
    // remains to filter) — a plain count of what matches the key+kind.
    const countWhere = prisma.sharedTopicQuestionSet.count.mock.calls[0]![0].where;
    expect(countWhere).toEqual({ ...WHERE, kind: 'check' });
    expect(prisma.sharedTopicQuestionSet.create).toHaveBeenCalledTimes(1); // not blocked, even though a naive raw count of 3 existed before cleanup
  });

  it('saveQuestionsFor strips the student-specific id/given before storing, and marks every question checked', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicQuestionSet.count.mockResolvedValueOnce(0);
    await service.saveQuestionsFor(studentPrincipal(), 'check', KEY, [{ ...sharedQuestion('student-copy-id', 'c1'), given: 'A' }]);
    const stored = prisma.sharedTopicQuestionSet.create.mock.calls[0]![0].data.questions;
    expect(stored[0].id).toBeUndefined();
    expect(stored[0].given).toBeUndefined();
    expect(stored[0].checked).toBe(true);
  });

  it('an institute student never writes to the shared store', async () => {
    const { service, prisma } = buildService();
    await service.saveQuestionsFor(studentPrincipal('org-1'), 'check', KEY, [sharedQuestion('a', 'c1')]);
    expect(prisma.sharedTopicQuestionSet.count).not.toHaveBeenCalled();
    expect(prisma.sharedTopicQuestionSet.create).not.toHaveBeenCalled();
  });
});

describe('SharedTopicContentService — Super Admin moderation', () => {
  it('removeLesson deletes the row and records an audit entry', async () => {
    const { service, prisma, audit } = buildService();
    prisma.sharedTopicLesson.findUnique.mockResolvedValueOnce({ id: 'row-1', topicId: 'topic-1', locale: 'en' });
    await service.removeLesson(studentPrincipal(), 'row-1');
    expect(prisma.sharedTopicLesson.delete).toHaveBeenCalledWith({ where: { id: 'row-1' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'shared_topic_lesson.removed', targetId: 'row-1' }));
  });

  it('removing a lesson that does not exist throws not-found rather than deleting nothing silently', async () => {
    const { service, prisma } = buildService();
    prisma.sharedTopicLesson.findUnique.mockResolvedValueOnce(null);
    await expect(service.removeLesson(studentPrincipal(), 'missing')).rejects.toThrow();
    expect(prisma.sharedTopicLesson.delete).not.toHaveBeenCalled();
  });

  it('removeQuestionSet deletes the row and records an audit entry', async () => {
    const { service, prisma, audit } = buildService();
    prisma.sharedTopicQuestionSet.findUnique.mockResolvedValueOnce({ id: 'row-1', topicId: 'topic-1', locale: 'en', kind: 'check' });
    await service.removeQuestionSet(studentPrincipal(), 'row-1');
    expect(prisma.sharedTopicQuestionSet.delete).toHaveBeenCalledWith({ where: { id: 'row-1' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'shared_topic_question_set.removed', targetId: 'row-1' }));
  });
});
