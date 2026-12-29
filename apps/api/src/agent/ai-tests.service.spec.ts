import type { Principal } from '@rajyarank/auth';
import type { GenerateAiTest } from '@rajyarank/contracts';
import { AiTestsService } from './ai-tests.service';
import { lacksParentConsent } from '../student/parent-consent.util';

/**
 * AU-01 unit tests — the test maker's own rules: scope picking, the plan's
 * daily and per-test limits, the daily spending guard, parent consent, and
 * that nothing is spent (quota or a saved quiz) when Claude doesn't deliver.
 * The Anthropic client is a plain jest mock, set directly on the service
 * instance — AiTestsService builds its own client (like AnswerCheckService),
 * so there is no AgentService to hand one in through.
 */

function studentPrincipal(): Principal {
  return { userId: 'student-1', kind: 'STUDENT', status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

jest.mock('../student/parent-consent.util', () => ({ lacksParentConsent: jest.fn().mockResolvedValue(false) }));
const mockLacksParentConsent = lacksParentConsent as jest.Mock;

const FREE_PLAN = { code: 'FREE', aiTestsPerDay: 1, aiTestMaxQuestions: 25 };

function buildService(overrides: { on?: Record<string, boolean>; topics?: { id: string; name: string }[]; takeAiTest?: boolean; isResting?: boolean; plan?: object } = {}) {
  const env = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' };
  const on = overrides.on ?? {};
  const prisma = {
    customTopic: { findMany: jest.fn().mockResolvedValue((overrides.topics ?? [{ id: 't1', name: 'Fractions' }]).map((t, i) => ({ ...t, sequence: i }))) },
    studentProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    studentSubscription: { findUnique: jest.fn().mockResolvedValue(null) },
    studentSubscriptionPlan: { findUniqueOrThrow: jest.fn().mockResolvedValue(overrides.plan ?? FREE_PLAN) },
    personalQuiz: { create: jest.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => Promise.resolve({ id: 'quiz-1', createdAt: new Date('2026-12-29'), ...data })) },
    personalQuizQuestion: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
    user: { findUnique: jest.fn().mockResolvedValue({ locale: 'en' }) },
  };
  const features = {
    assertOn: jest.fn().mockImplementation(async (key: string) => {
      if (on[key] === false) throw new Error(`FEATURE_PAUSED:${key}`);
    }),
    isOn: jest.fn().mockImplementation((key: string) => Promise.resolve(on[key] ?? false)),
  };
  const quota = {
    takeAiTest: jest.fn().mockResolvedValue(overrides.takeAiTest ?? true),
    giveBackAiTest: jest.fn(),
    aiTestsUsedToday: jest.fn().mockResolvedValue(0),
  };
  const ops = { isResting: jest.fn().mockResolvedValue(overrides.isResting ?? false), recordUsage: jest.fn() };
  const subscriptions = { hasPaidTutorPlan: jest.fn().mockResolvedValue(false) };

  const service = new AiTestsService(env as never, prisma as never, features as never, quota as never, ops as never, subscriptions as never);
  const mockMessagesCreate = jest.fn();
  (service as unknown as { client: unknown }).client = { messages: { create: mockMessagesCreate } };
  return { service, prisma, features, quota, ops, mockMessagesCreate };
}

const reply = (questions: object[]) => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ questions }) }] });
const q = (topic: string, text: string) => ({ topic, difficulty: 'EASY', working: '1+1=2', question: text, options: ['right', 'wrong', 'also wrong', 'very wrong'], correct: 0, explanation: 'because' });
const dto = (over: Partial<GenerateAiTest> = {}): GenerateAiTest => ({ scope: 'topic', customTopicId: 't1', size: 10, locale: 'en', ...over } as GenerateAiTest);

describe('AiTestsService — scope picks the right topics', () => {
  it.each([
    ['topic', { customTopicId: 't1' }, { id: 't1' }],
    ['chapter', { moduleName: 'Algebra' }, { moduleName: 'Algebra' }],
    ['subject', { subject: 'Maths' }, { subject: 'Maths' }],
    ['syllabus', {}, {}],
  ] as const)('%s scope filters CustomTopic by %o', async (scope, extra, expected) => {
    const { service, prisma, mockMessagesCreate } = buildService();
    mockMessagesCreate.mockResolvedValue(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))));
    await service.generate(studentPrincipal(), dto({ scope, ...extra } as Partial<GenerateAiTest>));
    expect(prisma.customTopic.findMany.mock.calls[0]![0].where).toMatchObject({ studentId: 'student-1', deletedAt: null, ...expected });
  });

  it('with no matching topics, nothing is spent', async () => {
    const { service, quota, mockMessagesCreate } = buildService({ topics: [] });
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow(/topic/i);
    expect(quota.takeAiTest).not.toHaveBeenCalled();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });
});

describe('AiTestsService — a quiz spanning more than one topic tags each question', () => {
  it('a chapter test splits the size across its topics and labels each question for score-by-topic', async () => {
    const { service, prisma, mockMessagesCreate } = buildService({ topics: [{ id: 't1', name: 'Linear equations' }, { id: 't2', name: 'Quadratic equations' }] });
    mockMessagesCreate.mockResolvedValue(reply([
      ...Array.from({ length: 5 }, (_, i) => q('Linear equations', `L${i}`)),
      ...Array.from({ length: 5 }, (_, i) => q('Quadratic equations', `Q${i}`)),
    ]));
    const view = await service.generate(studentPrincipal(), dto({ scope: 'chapter', customTopicId: undefined, moduleName: 'Algebra' }));
    expect(view).toMatchObject({ customTopicId: null, madeByAi: true, durationMinutes: 10 });
    const rows = prisma.personalQuizQuestion.createMany.mock.calls[0]![0].data as { topicLabel: string | null }[];
    expect(new Set(rows.map((r) => r.topicLabel))).toEqual(new Set(['Linear equations', 'Quadratic equations']));
  });

  it('a single-topic test keeps the quiz linked to it instead of tagging every question', async () => {
    const { service, prisma, mockMessagesCreate } = buildService();
    mockMessagesCreate.mockResolvedValue(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))));
    const view = await service.generate(studentPrincipal(), dto());
    expect(view.customTopicId).toBe('t1');
    const rows = prisma.personalQuizQuestion.createMany.mock.calls[0]![0].data as { topicLabel: string | null }[];
    expect(rows.every((r) => r.topicLabel === null)).toBe(true);
  });
});

describe('AiTestsService — the plan’s own limits', () => {
  it('the switch off stops a test before the daily count is touched', async () => {
    const { service, quota, mockMessagesCreate } = buildService({ on: { ai_tests: false } });
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow();
    expect(quota.takeAiTest).not.toHaveBeenCalled();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });

  it('a bigger test than the plan allows is refused before anything is spent', async () => {
    const { service, quota, mockMessagesCreate } = buildService({ plan: { code: 'FREE', aiTestsPerDay: 1, aiTestMaxQuestions: 25 } });
    await expect(service.generate(studentPrincipal(), dto({ size: 50 }))).rejects.toThrow(/25/);
    expect(quota.takeAiTest).not.toHaveBeenCalled();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });

  it('today’s tests used up asks nothing of Claude', async () => {
    const { service, mockMessagesCreate } = buildService({ takeAiTest: false });
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow(/today/i);
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });

  it('free students stop at the daily spending guard, same as the tutor chat', async () => {
    const { service, quota, mockMessagesCreate } = buildService({ isResting: true });
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
    expect(quota.giveBackAiTest).toHaveBeenCalled();
  });

  it('a minor with no parent consent can’t make a test', async () => {
    const { service, quota, mockMessagesCreate } = buildService({ on: { tutor_parent_consent: true } });
    mockLacksParentConsent.mockResolvedValueOnce(true);
    await expect(service.generate(studentPrincipal(), dto())).rejects.toMatchObject({ code: 'PARENT_CONSENT_REQUIRED' });
    expect(quota.takeAiTest).not.toHaveBeenCalled();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });
});

describe('AiTestsService — nothing is lost when Claude doesn’t deliver', () => {
  it('a timeout mid-test gives the day’s count back and saves nothing', async () => {
    const { service, prisma, quota, mockMessagesCreate } = buildService();
    mockMessagesCreate.mockRejectedValue(new Error('timeout'));
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow(/couldn.t be made/i);
    expect(quota.giveBackAiTest).toHaveBeenCalledTimes(1);
    expect(prisma.personalQuiz.create).not.toHaveBeenCalled();
  });

  it('too few usable questions is treated the same as none at all', async () => {
    const { service, quota, mockMessagesCreate } = buildService();
    // Only 2 of the 10 asked for — under the 50% floor.
    mockMessagesCreate.mockResolvedValue(reply([q('Fractions', 'Only one'), q('Fractions', 'Only two')]));
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow();
    expect(quota.giveBackAiTest).toHaveBeenCalledTimes(1);
  });
});
