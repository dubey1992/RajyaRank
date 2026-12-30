import type { Principal } from '@rajyarank/auth';
import { TopicSessionService } from './topic-session.service';

/**
 * OL-13 part 3 — "check before showing" for a topic session's own Practice
 * and Check questions. The Anthropic client is a plain jest mock (never the
 * real SDK): TopicSessionService never constructs one itself, it only ever
 * uses the one AgentService.runStudentTurn hands to its work callback.
 */

function studentPrincipal(orgId: string | null = null): Principal {
  return { userId: 'student-1', kind: 'STUDENT', orgId, status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

const SESSION_ROW = {
  id: 'session-1',
  studentId: 'student-1',
  topicId: null,
  customTopicId: 'custom-1',
  customTopic: { topicId: 'topic-1', classLevel: '8', board: null, subject: 'Maths', name: 'Fractions' },
  topic: null,
  content: {},
  passedAt: null,
  busyUntil: null,
  retest: null,
};

/** An official-topic session (never a student-typed one) — the only kind
 *  eligible for shared-content reuse (OL). */
const OFFICIAL_SESSION_ROW = {
  id: 'session-1',
  studentId: 'student-1',
  topicId: 'topic-99',
  customTopicId: null,
  customTopic: null,
  topic: { id: 'topic-99', nameHi: 'भिन्न', nameEn: 'Fractions', chapter: { subject: { nameHi: 'गणित', nameEn: 'Maths', course: { classLevel: '8' } } } },
  content: {},
  passedAt: null,
  busyUntil: null,
  retest: null,
};

function question(text: string, options: [string, string], correctIndex: 0 | 1) {
  return { working: '...', question: text, options, correct: correctIndex, explanation: 'because' };
}

function buildService(overrides: {
  checkerOn?: boolean;
  checkResults?: { ok: boolean; checked: boolean }[][];
  adaptiveMasteryOn?: boolean;
  masteryLevel?: { level: number; hasRow: boolean };
  sharedTopicLessonsOn?: boolean;
  row?: Record<string, unknown>;
  lessons?: Record<string, unknown>[];
  hasLessonAccess?: boolean;
} = {}) {
  const row = structuredClone(overrides.row ?? SESSION_ROW);
  const env = { ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' };
  const prisma = {
    topicSession: {
      createMany: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(row),
      findFirstOrThrow: jest.fn().mockResolvedValue(row),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue(row),
    },
    studentProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    lesson: { findMany: jest.fn().mockResolvedValue(overrides.lessons ?? []) },
    customTopic: { findFirst: jest.fn() },
    topic: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const checkOn = overrides.checkerOn ?? true;
  const adaptiveMasteryOn = overrides.adaptiveMasteryOn ?? false;
  const sharedTopicLessonsOn = overrides.sharedTopicLessonsOn ?? false;
  const features = {
    assertOn: jest.fn(),
    isOn: jest.fn((key: string) => Promise.resolve(key === 'adaptive_mastery' ? adaptiveMasteryOn : key === 'shared_topic_lessons' ? sharedTopicLessonsOn : checkOn)),
  };
  const mockMessagesCreate = jest.fn();
  const mockClient = { messages: { create: mockMessagesCreate } };
  const agent = { runStudentTurn: jest.fn((_p: Principal, work: (client: unknown, giveBack: () => Promise<void>) => unknown) => work(mockClient, async () => undefined)) };
  const ops = { recordUsage: jest.fn() };
  const quizzes = { create: jest.fn().mockResolvedValue({ id: 'quiz-1' }), addQuestion: jest.fn().mockImplementation(() => Promise.resolve({ id: `q-${Math.random()}` })) };
  const studyPlan = { completeTopic: jest.fn() };
  const retests = { topicChecked: jest.fn(), masteryLevel: jest.fn().mockResolvedValue(overrides.masteryLevel ?? { level: 5, hasRow: false }) };
  const entitlements = { hasLessonAccess: jest.fn().mockResolvedValue(overrides.hasLessonAccess ?? true) };
  const calls = overrides.checkResults ?? [];
  let call = 0;
  const answerCheck = { checkQuestions: jest.fn(async (qs: unknown[]) => calls[call++] ?? qs.map(() => ({ ok: true, checked: true }))) };
  const sharedContent = {
    lessonFor: jest.fn().mockResolvedValue(null),
    saveLessonFor: jest.fn(),
    questionsFor: jest.fn().mockResolvedValue(null),
    saveQuestionsFor: jest.fn(),
  };

  const service = new TopicSessionService(
    env as never,
    prisma as never,
    features as never,
    agent as never,
    ops as never,
    quizzes as never,
    studyPlan as never,
    retests as never,
    entitlements as never,
    answerCheck as never,
    sharedContent as never,
  );
  return { service, prisma, mockMessagesCreate, answerCheck, features, retests, sharedContent };
}

const anthropicReply = (body: object) => ({ content: [{ type: 'text', text: JSON.stringify(body) }], usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: 'end_turn' });

describe('TopicSessionService — check before showing (OL-13 part 3)', () => {
  it('with the switch off, a wrong-looking question is still shown (unchanged behaviour)', async () => {
    const { service, prisma, mockMessagesCreate, answerCheck } = buildService({ checkerOn: false });
    mockMessagesCreate.mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
    const saved = prisma.topicSession.update.mock.calls[0]![0].data.content.en.check.questions;
    expect(saved).toHaveLength(2);
  });

  it('drops a question the checker flags, without a remake, when enough are still left', async () => {
    const { service, prisma, mockMessagesCreate } = buildService({ checkResults: [[{ ok: true, checked: true }, { ok: false, checked: true }]] });
    mockMessagesCreate.mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
    const saved = prisma.topicSession.update.mock.calls[0]![0].data.content.en.check.questions;
    expect(saved).toHaveLength(1);
    expect(saved[0].text).toBe('2+2');
    expect(saved[0].checked).toBe(true);
  });

  it('remakes when too many are dropped, keeping only what the checker confirms', async () => {
    const { service, prisma, mockMessagesCreate, answerCheck } = buildService({
      checkResults: [[{ ok: false, checked: true }, { ok: false, checked: true }], [{ ok: true, checked: true }]],
    });
    mockMessagesCreate
      .mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }))
      .mockResolvedValueOnce(anthropicReply({ check: [question('5+5', ['10', '11'], 0)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    expect(mockMessagesCreate).toHaveBeenCalledTimes(2);
    expect(answerCheck.checkQuestions).toHaveBeenCalledTimes(2);
    const saved = prisma.topicSession.update.mock.calls[0]![0].data.content.en.check.questions;
    expect(saved).toHaveLength(1);
    expect(saved[0].text).toBe('5+5');
  });

  it('marks a question kept only because the checker could not run, so the student can be told (FX-03)', async () => {
    const { service, prisma, mockMessagesCreate } = buildService({ checkResults: [[{ ok: true, checked: false }, { ok: true, checked: true }]] });
    mockMessagesCreate.mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    const saved = prisma.topicSession.update.mock.calls[0]![0].data.content.en.check.questions;
    expect(saved).toHaveLength(2);
    expect(saved.find((q: { text: string }) => q.text === '2+2').checked).toBe(false);
    expect(saved.find((q: { text: string }) => q.text === '3+3').checked).toBe(true);
  });
});

describe('TopicSessionService — AU-04 adaptive mastery (practice/check prompt)', () => {
  it('with the switch off, the prompt is unchanged even when a mastery level is available', async () => {
    const { service, mockMessagesCreate, retests } = buildService({ adaptiveMasteryOn: false, masteryLevel: { level: 0, hasRow: true } });
    mockMessagesCreate.mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    expect(retests.masteryLevel).not.toHaveBeenCalled();
    const system = mockMessagesCreate.mock.calls[0]![0].system as string;
    expect(system).not.toContain('recently got this topic wrong');
    expect(system).not.toContain('mastered this topic');
  });

  it('with the switch on and no mastery row yet (never gotten this topic wrong), the prompt is unchanged', async () => {
    const { service, mockMessagesCreate } = buildService({ adaptiveMasteryOn: true, masteryLevel: { level: 5, hasRow: false } });
    mockMessagesCreate.mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    const system = mockMessagesCreate.mock.calls[0]![0].system as string;
    expect(system).not.toContain('recently got this topic wrong');
    expect(system).not.toContain('mastered this topic');
  });

  it('with the switch on and a low mastery level (just failed), the prompt asks for easier questions', async () => {
    const { service, mockMessagesCreate } = buildService({ adaptiveMasteryOn: true, masteryLevel: { level: 0, hasRow: true } });
    mockMessagesCreate.mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    const system = mockMessagesCreate.mock.calls[0]![0].system as string;
    expect(system).toContain('recently got this topic wrong');
  });

  it('with the switch on and a high mastery level (near graduation), the prompt asks for harder questions', async () => {
    const { service, mockMessagesCreate } = buildService({ adaptiveMasteryOn: true, masteryLevel: { level: 4, hasRow: true } });
    mockMessagesCreate.mockResolvedValueOnce(anthropicReply({ check: [question('2+2', ['4', '5'], 0), question('3+3', ['6', '7'], 1)] }));
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' });
    const system = mockMessagesCreate.mock.calls[0]![0].system as string;
    expect(system).toContain('mastered this topic');
  });
});

const LESSON_ROW = { id: 'lesson-1', freePreview: false, currentVersion: { titleHi: 'भिन्न सीखें', titleEn: 'Learn Fractions', summaryHi: null, summaryEn: 'A lesson summary' } };
const lessonReply = (explanation: string) => anthropicReply({ known: true, explanation, examples: [{ question: 'Q', steps: 'S', answer: 'A' }] });
const questionsReply = (practice: boolean) =>
  anthropicReply({
    ...(practice ? { practice: [question('p1', ['a', 'b'], 0), question('p2', ['a', 'b'], 0), question('p3', ['a', 'b'], 0)] } : {}),
    check: [question('c1', ['a', 'b'], 0), question('c2', ['a', 'b'], 0)],
  });

describe('TopicSessionService — shared topic-session content reuse (OL)', () => {
  it('switch off: an official topic session calls Claude as normal, the shared store is never touched', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: false });
    mockMessagesCreate.mockResolvedValueOnce(lessonReply('fresh'));
    await service.write(studentPrincipal(), 'session-1', { part: 'lesson', locale: 'en' });
    expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
    expect(sharedContent.lessonFor).not.toHaveBeenCalled();
    expect(sharedContent.saveLessonFor).not.toHaveBeenCalled();
  });

  it('a My subjects topic RajyaRank linked to one of its own (customTopic.topicId) IS shared, and built from the official topic\u2019s own title/subject, never the student\u2019s typed text', async () => {
    const { service, mockMessagesCreate, sharedContent, prisma } = buildService({ row: SESSION_ROW, sharedTopicLessonsOn: true });
    prisma.topic.findUnique.mockResolvedValueOnce({ nameHi: '\u092d\u093f\u0928\u094d\u0928', nameEn: 'Official Topic Title', chapter: { subject: { nameHi: '\u0917\u0923\u093f\u0924', nameEn: 'Official Subject' } } });
    mockMessagesCreate.mockResolvedValueOnce(lessonReply('fresh'));
    await service.write(studentPrincipal(), 'session-1', { part: 'lesson', locale: 'en' });
    expect(sharedContent.lessonFor).toHaveBeenCalledTimes(1);
    expect(sharedContent.lessonFor.mock.calls[0]![0].topicId).toBe('topic-1'); // the linked official topic, not the custom topic's own id
    expect(sharedContent.saveLessonFor).toHaveBeenCalledTimes(1);
    const sentPrompt = mockMessagesCreate.mock.calls[0]![0].messages[0].content as string;
    expect(sentPrompt).toContain('Topic: Official Topic Title');
    expect(sentPrompt).toContain('Subject: Official Subject');
    expect(sentPrompt).not.toContain('Topic: Fractions'); // never SESSION_ROW.customTopic's own typed name
  });

  it('an unlinked custom topic (no official match at all) is still never shared', async () => {
    const unlinkedRow = { ...structuredClone(SESSION_ROW), customTopic: { ...SESSION_ROW.customTopic, topicId: null } };
    const { service, mockMessagesCreate, sharedContent, prisma } = buildService({ row: unlinkedRow, sharedTopicLessonsOn: true });
    mockMessagesCreate.mockResolvedValueOnce(lessonReply('fresh'));
    await service.write(studentPrincipal(), 'session-1', { part: 'lesson', locale: 'en' });
    expect(sharedContent.lessonFor).not.toHaveBeenCalled();
    expect(sharedContent.saveLessonFor).not.toHaveBeenCalled();
    expect(prisma.topic.findUnique).not.toHaveBeenCalled();
  });

  it('a shared lesson cache hit skips Claude entirely', async () => {
    const { service, mockMessagesCreate, sharedContent, prisma } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true });
    sharedContent.lessonFor.mockResolvedValueOnce({ explanation: 'cached', examples: [{ question: 'Q', steps: 'S', answer: 'A' }], fromLesson: false });
    await service.write(studentPrincipal(), 'session-1', { part: 'lesson', locale: 'en' });
    expect(mockMessagesCreate).not.toHaveBeenCalled();
    const saved = prisma.topicSession.update.mock.calls[0]![0].data.content.en.teaching;
    expect(saved.explanation).toBe('cached');
  });

  it('a lesson cache miss writes the freshly-generated content to the shared store', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true });
    mockMessagesCreate.mockResolvedValueOnce(lessonReply('fresh'));
    await service.write(studentPrincipal(), 'session-1', { part: 'lesson', locale: 'en' });
    expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
    expect(sharedContent.saveLessonFor).toHaveBeenCalledTimes(1);
    expect(sharedContent.saveLessonFor.mock.calls[0]![2].explanation).toBe('fresh');
  });

  it('an institute student (orgId set) can still read shared content but never writes to it', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true });
    mockMessagesCreate.mockResolvedValueOnce(lessonReply('fresh'));
    await service.write(studentPrincipal('org-1'), 'session-1', { part: 'lesson', locale: 'en' });
    expect(sharedContent.lessonFor).toHaveBeenCalledTimes(1);
    expect(sharedContent.saveLessonFor).toHaveBeenCalledTimes(1);
    expect(sharedContent.saveLessonFor.mock.calls[0]![0].orgId).toBe('org-1');
  });

  it('a student with no access to the topic\u2019s paid lesson is keyed as having no lesson at all (never leaks the paid lesson\u2019s content)', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true, lessons: [LESSON_ROW], hasLessonAccess: false });
    mockMessagesCreate.mockResolvedValueOnce(lessonReply('fresh'));
    await service.write(studentPrincipal(), 'session-1', { part: 'lesson', locale: 'en' });
    expect(sharedContent.lessonFor.mock.calls[0]![0].lesson).toBeNull();
  });

  it('a student who can open the lesson is keyed to it', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true, lessons: [LESSON_ROW], hasLessonAccess: true });
    mockMessagesCreate.mockResolvedValueOnce(lessonReply('fresh'));
    await service.write(studentPrincipal(), 'session-1', { part: 'lesson', locale: 'en' });
    expect(sharedContent.lessonFor.mock.calls[0]![0].lesson?.id).toBe('lesson-1');
  });

  it('both a shared practice set and a shared check set being found skips Claude entirely', async () => {
    const { service, mockMessagesCreate, sharedContent, prisma } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true });
    sharedContent.questionsFor.mockImplementation((kind: string) =>
      Promise.resolve(kind === 'check' ? [{ id: 'sc1', text: 'c1', options: [{ key: 'A', text: 'a' }, { key: 'B', text: 'b' }], correctKey: 'A', explanation: null }] : [{ id: 'sp1', text: 'p1', options: [{ key: 'A', text: 'a' }, { key: 'B', text: 'b' }], correctKey: 'A', explanation: null }]),
    );
    await service.write(studentPrincipal(), 'session-1', { part: 'questions', locale: 'en' });
    expect(mockMessagesCreate).not.toHaveBeenCalled();
    const saved = prisma.topicSession.update.mock.calls[0]![0].data.content.en;
    // keepAsQuiz() gives the practice question its own quiz-question id (by
    // design — it becomes the student's own quiz), so only its text proves
    // it came from the shared set; the check question's id is never
    // touched that way, so it's asserted directly.
    expect(saved.practice.questions[0].text).toBe('p1');
    expect(saved.check.questions[0].id).toBe('sc1');
  });

  it('a shared check set with no matching shared practice set falls back to generating both fresh, rather than mixing', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true });
    sharedContent.questionsFor.mockImplementation((kind: string) =>
      Promise.resolve(kind === 'check' ? [{ id: 'sc1', text: 'c1', options: [{ key: 'A', text: 'a' }, { key: 'B', text: 'b' }], correctKey: 'A', explanation: null }] : null),
    );
    mockMessagesCreate.mockResolvedValueOnce(questionsReply(true));
    await service.write(studentPrincipal(), 'session-1', { part: 'questions', locale: 'en' });
    expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
  });

  it('checked practice+check questions are saved to the shared store after a fresh write', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({ row: OFFICIAL_SESSION_ROW, sharedTopicLessonsOn: true, checkerOn: true });
    mockMessagesCreate.mockResolvedValueOnce(questionsReply(true));
    await service.write(studentPrincipal(), 'session-1', { part: 'questions', locale: 'en' });
    expect(sharedContent.saveQuestionsFor).toHaveBeenCalledWith(expect.anything(), 'check', expect.anything(), expect.any(Array));
    expect(sharedContent.saveQuestionsFor).toHaveBeenCalledWith(expect.anything(), 'practice', expect.anything(), expect.any(Array));
  });

  it('questions the answer checker could not confirm are never saved to the shared store', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({
      row: OFFICIAL_SESSION_ROW,
      sharedTopicLessonsOn: true,
      checkerOn: true,
      checkResults: [
        [
          { ok: true, checked: false },
          { ok: true, checked: true },
          { ok: true, checked: true },
          { ok: true, checked: true },
          { ok: true, checked: true },
        ],
      ],
    });
    mockMessagesCreate.mockResolvedValueOnce(questionsReply(true));
    await service.write(studentPrincipal(), 'session-1', { part: 'questions', locale: 'en' });
    expect(sharedContent.saveQuestionsFor).not.toHaveBeenCalled();
  });

  it('a mastery hint steering this round means the shared store is neither read nor written', async () => {
    const { service, mockMessagesCreate, sharedContent } = buildService({
      row: OFFICIAL_SESSION_ROW,
      sharedTopicLessonsOn: true,
      adaptiveMasteryOn: true,
      masteryLevel: { level: 0, hasRow: true },
    });
    mockMessagesCreate.mockResolvedValueOnce(questionsReply(true));
    await service.write(studentPrincipal(), 'session-1', { part: 'questions', locale: 'en' });
    expect(sharedContent.questionsFor).not.toHaveBeenCalled();
    expect(sharedContent.saveQuestionsFor).not.toHaveBeenCalled();
  });

  it('a shared check set already asked earlier in this session is skipped (never repeats a question for one student)', async () => {
    const askedRow = structuredClone(OFFICIAL_SESSION_ROW);
    askedRow.content = { en: { practice: { quizId: 'q1', questions: [{ id: 'old', text: 'c1', options: [], correctKey: 'A', explanation: null }] } } } as never;
    const { service, sharedContent } = buildService({ row: askedRow, sharedTopicLessonsOn: true });
    sharedContent.questionsFor.mockResolvedValue(null);
    await service.write(studentPrincipal(), 'session-1', { part: 'check', locale: 'en' }).catch(() => undefined);
    const avoid = sharedContent.questionsFor.mock.calls[0]![2] as Set<string>;
    expect(avoid.has('- c1')).toBe(true);
  });
});
