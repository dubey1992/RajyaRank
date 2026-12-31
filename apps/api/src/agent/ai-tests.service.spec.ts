import { APIError } from '@anthropic-ai/sdk/error';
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

function buildService(overrides: { on?: Record<string, boolean>; topics?: { id: string; name: string }[]; takeAiTest?: boolean; isResting?: boolean; plan?: object; checkQuestions?: jest.Mock } = {}) {
  const env = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' };
  const on = overrides.on ?? {};
  const prisma = {
    customTopic: { findMany: jest.fn().mockResolvedValue((overrides.topics ?? [{ id: 't1', name: 'Fractions' }]).map((t, i) => ({ ...t, sequence: i }))) },
    studentProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    studentSubscription: { findUnique: jest.fn().mockResolvedValue(null) },
    studentFamilyMember: { findFirst: async () => null },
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
  // AU-02: every question passes by default, as if the checker were off —
  // a test that turns tutor_answer_check on supplies its own checkQuestions
  // to exercise a drop/remake instead.
  const answerCheck = { checkQuestions: overrides.checkQuestions ?? jest.fn().mockImplementation((qs: unknown[]) => Promise.resolve(qs.map(() => ({ ok: true, checked: true })))) };

  const service = new AiTestsService(env as never, prisma as never, features as never, quota as never, ops as never, subscriptions as never, answerCheck as never);
  const mockMessagesCreate = jest.fn();
  (service as unknown as { client: unknown }).client = { messages: { create: mockMessagesCreate } };
  return { service, prisma, features, quota, ops, mockMessagesCreate, answerCheck };
}

const reply = (questions: object[]) => ({ stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ questions }) }] });
// A reply cut off mid-JSON at max_tokens — content is whatever text Claude had
// written before the limit hit, which never parses as valid JSON.
const cutOffReply = () => ({ stop_reason: 'max_tokens', usage: { input_tokens: 10, output_tokens: 4000 }, content: [{ type: 'text', text: '{"questions": [{"topic": "Fractions", "quest' }] });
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

describe('AiTestsService — AU-02: the second, stronger check', () => {
  it('with the switch off, the checker is never called — today’s behaviour, unchanged', async () => {
    const { service, answerCheck, mockMessagesCreate } = buildService();
    mockMessagesCreate.mockResolvedValue(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))));
    await service.generate(studentPrincipal(), dto());
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
  });

  it('with the switch on, every confirmed question is saved marked checked', async () => {
    const { service, prisma, mockMessagesCreate } = buildService({ on: { tutor_answer_check: true } });
    mockMessagesCreate.mockResolvedValue(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))));
    const view = await service.generate(studentPrincipal(), dto());
    expect(view.questionCount).toBe(10);
    expect(mockMessagesCreate).toHaveBeenCalledTimes(1); // nothing dropped, so no remake round
    const rows = prisma.personalQuizQuestion.createMany.mock.calls[0]![0].data as { checked: boolean | null }[];
    expect(rows.every((r) => r.checked === true)).toBe(true);
  });

  it('a question the checker can’t confirm is dropped and replaced by one remake round', async () => {
    const checkQuestions = jest
      .fn()
      .mockImplementationOnce((qs: unknown[]) => Promise.resolve(qs.map((_, i) => ({ ok: i !== 0, checked: true })))) // drops the 1st
      .mockImplementationOnce((qs: unknown[]) => Promise.resolve(qs.map(() => ({ ok: true, checked: true }))));
    const { service, prisma, mockMessagesCreate } = buildService({ on: { tutor_answer_check: true }, checkQuestions });
    mockMessagesCreate
      .mockResolvedValueOnce(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))))
      .mockResolvedValueOnce(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `R${i}`)))); // the remake round's fresh batch
    const view = await service.generate(studentPrincipal(), dto());
    expect(view.questionCount).toBe(10);
    expect(mockMessagesCreate).toHaveBeenCalledTimes(2);
    expect(checkQuestions).toHaveBeenCalledTimes(2);
  });

  it('a checker that can’t be reached keeps every question, unconfirmed — no remake needed', async () => {
    const checkQuestions = jest.fn().mockImplementation((qs: unknown[]) => Promise.resolve(qs.map(() => ({ ok: true, checked: false }))));
    const { service, prisma, mockMessagesCreate } = buildService({ on: { tutor_answer_check: true }, checkQuestions });
    mockMessagesCreate.mockResolvedValue(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))));
    const view = await service.generate(studentPrincipal(), dto());
    expect(view.questionCount).toBe(10);
    expect(mockMessagesCreate).toHaveBeenCalledTimes(1);
    const rows = prisma.personalQuizQuestion.createMany.mock.calls[0]![0].data as { checked: boolean | null }[];
    expect(rows.every((r) => r.checked === false)).toBe(true);
  });

  it('if even the remake round can’t fill the test, it’s unusable — same floor as before, nothing counted', async () => {
    const checkQuestions = jest
      .fn()
      .mockImplementationOnce((qs: unknown[]) => Promise.resolve(qs.map((_, i) => ({ ok: i < 2, checked: true })))) // keeps 2 of 10
      .mockImplementationOnce((qs: unknown[]) => Promise.resolve(qs.map((_, i) => ({ ok: i < 1, checked: true })))); // keeps 1 more
    const { service, quota, mockMessagesCreate } = buildService({ on: { tutor_answer_check: true }, checkQuestions });
    mockMessagesCreate
      .mockResolvedValueOnce(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))))
      .mockResolvedValueOnce(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `R${i}`))));
    // 2 + 1 = 3 kept, under the 50% floor for a 10-question test.
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow();
    expect(quota.giveBackAiTest).toHaveBeenCalledTimes(1);
  });
});

describe('AiTestsService — reliability fix (30 Dec 2026 live failure)', () => {
  it('a reply cut off at max_tokens is retried once as two smaller batches, then succeeds', async () => {
    const { service, mockMessagesCreate } = buildService();
    mockMessagesCreate
      .mockResolvedValueOnce(cutOffReply())
      .mockResolvedValueOnce(reply(Array.from({ length: 5 }, (_, i) => q('Fractions', `A${i}`))))
      .mockResolvedValueOnce(reply(Array.from({ length: 5 }, (_, i) => q('Fractions', `B${i}`))));
    const view = await service.generate(studentPrincipal(), dto());
    expect(view.questionCount).toBe(10);
    expect(mockMessagesCreate).toHaveBeenCalledTimes(3);
  });

  it('a reply cut off twice in a row is left short rather than split forever', async () => {
    const { service, mockMessagesCreate } = buildService();
    mockMessagesCreate.mockResolvedValue(cutOffReply());
    await expect(service.generate(studentPrincipal(), dto())).rejects.toThrow();
    // One retry only: the original batch, plus its two halves — never a third split.
    expect(mockMessagesCreate).toHaveBeenCalledTimes(3);
  });

  it('Claude itself being busy (429/5xx) shows a distinct busy message, not "couldn’t be made"', async () => {
    const { service, quota, mockMessagesCreate } = buildService();
    mockMessagesCreate.mockRejectedValue(new APIError(429, undefined, 'rate limited', undefined));
    await expect(service.generate(studentPrincipal(), dto())).rejects.toMatchObject({ message: expect.stringMatching(/busy/i) });
    expect(quota.giveBackAiTest).toHaveBeenCalled();
  });

  it('a 5xx partway through (not every batch busy) still falls back to the generic message, not busy', async () => {
    // 4 topics spread a 100-question "chapter" test across 4 batches of 25
    // (batchesOf splits between rows, each exactly BATCH_SIZE here). Only
    // some batches failing busy, with others returning real questions, must
    // not be reported as "Claude is busy" — some content did come back, it
    // was just short.
    const topics = ['A', 'B', 'C', 'D'].map((n, i) => ({ id: `t${i}`, name: n }));
    const { service, mockMessagesCreate } = buildService({ topics, plan: { code: 'FREE', aiTestsPerDay: 1, aiTestMaxQuestions: 100 } });
    mockMessagesCreate
      .mockResolvedValueOnce(reply(Array.from({ length: 25 }, (_, i) => q('A', `Q${i}`))))
      .mockRejectedValueOnce(new APIError(503, undefined, 'overloaded', undefined))
      .mockRejectedValueOnce(new APIError(503, undefined, 'overloaded', undefined))
      .mockRejectedValueOnce(new APIError(503, undefined, 'overloaded', undefined));
    await expect(service.generate(studentPrincipal(), dto({ scope: 'chapter', customTopicId: undefined, moduleName: 'Algebra', size: 100 }))).rejects.toThrow(/couldn.t be made/i);
  });

  it('a good reply is saved in full, with Hindi working the same way as English', async () => {
    const { service, prisma, mockMessagesCreate } = buildService();
    mockMessagesCreate.mockResolvedValue(reply(Array.from({ length: 10 }, (_, i) => q('Fractions', `Q${i}`))));
    const view = await service.generate(studentPrincipal(), dto({ locale: 'hi' }));
    expect(view.questionCount).toBe(10);
    expect(view.durationMinutes).toBe(10);
    expect(prisma.personalQuizQuestion.createMany.mock.calls[0]![0].data).toHaveLength(10);
  });
});
