import type { Principal } from '@rajyarank/auth';
import { TopicSessionService } from './topic-session.service';

/**
 * OL-13 part 3 — "check before showing" for a topic session's own Practice
 * and Check questions. The Anthropic client is a plain jest mock (never the
 * real SDK): TopicSessionService never constructs one itself, it only ever
 * uses the one AgentService.runStudentTurn hands to its work callback.
 */

function studentPrincipal(): Principal {
  return { userId: 'student-1', kind: 'STUDENT', status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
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

function question(text: string, options: [string, string], correctIndex: 0 | 1) {
  return { working: '...', question: text, options, correct: correctIndex, explanation: 'because' };
}

function buildService(overrides: { checkerOn?: boolean; checkResults?: { ok: boolean; checked: boolean }[][]; adaptiveMasteryOn?: boolean; masteryLevel?: { level: number; hasRow: boolean } } = {}) {
  const row = structuredClone(SESSION_ROW);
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
    lesson: { findMany: jest.fn().mockResolvedValue([]) },
    customTopic: { findFirst: jest.fn() },
  };
  const checkOn = overrides.checkerOn ?? true;
  const adaptiveMasteryOn = overrides.adaptiveMasteryOn ?? false;
  const features = { assertOn: jest.fn(), isOn: jest.fn((key: string) => Promise.resolve(key === 'adaptive_mastery' ? adaptiveMasteryOn : checkOn)) };
  const mockMessagesCreate = jest.fn();
  const mockClient = { messages: { create: mockMessagesCreate } };
  const agent = { runStudentTurn: jest.fn((_p: Principal, work: (client: unknown, giveBack: () => Promise<void>) => unknown) => work(mockClient, async () => undefined)) };
  const ops = { recordUsage: jest.fn() };
  const quizzes = { create: jest.fn(), addQuestion: jest.fn() };
  const studyPlan = { completeTopic: jest.fn() };
  const retests = { topicChecked: jest.fn(), masteryLevel: jest.fn().mockResolvedValue(overrides.masteryLevel ?? { level: 5, hasRow: false }) };
  const entitlements = { hasLessonAccess: jest.fn() };
  const calls = overrides.checkResults ?? [];
  let call = 0;
  const answerCheck = { checkQuestions: jest.fn(async (qs: unknown[]) => calls[call++] ?? qs.map(() => ({ ok: true, checked: true }))) };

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
  );
  return { service, prisma, mockMessagesCreate, answerCheck, features, retests };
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
