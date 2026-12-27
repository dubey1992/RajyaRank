/**
 * OL-13 part 7 — the AI accuracy test set. The Anthropic SDK is mocked, same
 * as answer-check.service.spec.ts, so `run(true)` can be exercised — every
 * case, the scoring, and the stored row — without ever spending real money.
 * `run(false)`, the default, must never call Claude at all: that's the gate
 * a person has to clear (by passing `confirm: true` from the admin page)
 * before a real, billed run happens.
 */

const mockMessagesCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ messages: { create: mockMessagesCreate } })),
}));

import { AccuracySetService } from './accuracy-set.service';
import { EXAM_FACT_CASES, MATHS_SCIENCE_CASES, SYLLABUS_DRAFT_CASES } from './accuracy-set.fixtures';

function buildService(apiKey = 'test-key') {
  const env = { ANTHROPIC_API_KEY: apiKey, ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' };
  const prisma = { agentAccuracyRun: { findFirst: jest.fn(), create: jest.fn() } };
  const service = new AccuracySetService(env as never, prisma as never);
  return { service, prisma };
}

const actor = { kind: 'STAFF', userId: 'admin-1' } as never;
const CASES_TOTAL = MATHS_SCIENCE_CASES.length + EXAM_FACT_CASES.length + SYLLABUS_DRAFT_CASES.length;

beforeEach(() => mockMessagesCreate.mockReset());

describe('AccuracySetService.run', () => {
  it('without confirm, only prices the run and never calls Claude', async () => {
    const { service, prisma } = buildService();
    const result = await service.run(actor, false);
    expect(result.ran).toBe(false);
    expect(result.run).toBeNull();
    expect(result.casesTotal).toBe(CASES_TOTAL);
    expect(result.estimateUsd).toBeGreaterThan(0);
    expect(mockMessagesCreate).not.toHaveBeenCalled();
    expect(prisma.agentAccuracyRun.create).not.toHaveBeenCalled();
  });

  it('with confirm, answers every case and stores the scored run', async () => {
    const { service, prisma } = buildService();
    mockMessagesCreate.mockImplementation((params: { messages: { content: string }[] }) => {
      const prompt = params.messages[0]!.content;
      const ms = MATHS_SCIENCE_CASES.find((c) => c.prompt === prompt);
      if (ms) return Promise.resolve({ content: [{ type: 'text', text: ms.expectedAnswer }], usage: { input_tokens: 10, output_tokens: 5 } });
      const ef = EXAM_FACT_CASES.find((c) => c.prompt === prompt);
      if (ef) return Promise.resolve({ content: [{ type: 'text', text: ef.expectedAnswer }], usage: { input_tokens: 10, output_tokens: 5 } });
      const sd = SYLLABUS_DRAFT_CASES.find((c) => c.prompt === prompt);
      if (sd) return Promise.resolve({ content: [{ type: 'text', text: sd.expectedKeywords.join(', ') }], usage: { input_tokens: 10, output_tokens: 5 } });
      throw new Error(`unexpected prompt: ${prompt}`);
    });
    prisma.agentAccuracyRun.create.mockImplementation(({ data }: { data: object }) => Promise.resolve({ id: 'run-1', runAt: new Date('2027-01-12T09:00:00Z'), ...data }));

    const result = await service.run(actor, true);

    expect(mockMessagesCreate).toHaveBeenCalledTimes(CASES_TOTAL);
    expect(mockMessagesCreate.mock.calls[0]![0]).toMatchObject({ model: 'claude-sonnet-5-6' });
    expect(result.ran).toBe(true);
    expect(result.run).toMatchObject({ mathsScienceScore: 100, examFactScore: 100, syllabusDraftScore: 100, casesRun: CASES_TOTAL });
    expect(prisma.agentAccuracyRun.create).toHaveBeenCalledWith({
      data: { casesRun: CASES_TOTAL, mathsScienceScore: 100, examFactScore: 100, syllabusDraftScore: 100, triggeredByUserId: 'admin-1' },
    });
  });

  it('scores a wrong maths answer as a miss, without failing the whole run', async () => {
    const { service, prisma } = buildService();
    mockMessagesCreate.mockImplementation((params: { messages: { content: string }[] }) => {
      const prompt = params.messages[0]!.content;
      if (prompt === MATHS_SCIENCE_CASES[0]!.prompt) return Promise.resolve({ content: [{ type: 'text', text: 'definitely not the answer' }], usage: { input_tokens: 10, output_tokens: 5 } });
      const ms = MATHS_SCIENCE_CASES.find((c) => c.prompt === prompt);
      if (ms) return Promise.resolve({ content: [{ type: 'text', text: ms.expectedAnswer }], usage: { input_tokens: 10, output_tokens: 5 } });
      const ef = EXAM_FACT_CASES.find((c) => c.prompt === prompt);
      if (ef) return Promise.resolve({ content: [{ type: 'text', text: ef.expectedAnswer }], usage: { input_tokens: 10, output_tokens: 5 } });
      const sd = SYLLABUS_DRAFT_CASES.find((c) => c.prompt === prompt);
      if (sd) return Promise.resolve({ content: [{ type: 'text', text: sd.expectedKeywords.join(', ') }], usage: { input_tokens: 10, output_tokens: 5 } });
      throw new Error(`unexpected prompt: ${prompt}`);
    });
    prisma.agentAccuracyRun.create.mockImplementation(({ data }: { data: object }) => Promise.resolve({ id: 'run-1', runAt: new Date(), ...data }));

    const result = await service.run(actor, true);
    const expectedScore = Math.round(((MATHS_SCIENCE_CASES.length - 1) / MATHS_SCIENCE_CASES.length) * 100);
    expect(result.run?.mathsScienceScore).toBe(expectedScore);
    expect(result.run?.examFactScore).toBe(100);
  });

  it('a case Claude cannot be reached for counts as a miss, not a crash', async () => {
    const { service, prisma } = buildService();
    mockMessagesCreate.mockRejectedValue(new Error('network down'));
    prisma.agentAccuracyRun.create.mockImplementation(({ data }: { data: object }) => Promise.resolve({ id: 'run-1', runAt: new Date(), ...data }));

    const result = await service.run(actor, true);
    expect(result.run).toMatchObject({ mathsScienceScore: 0, examFactScore: 0, syllabusDraftScore: 0 });
  });

  it('throws without an API key when confirm is true', async () => {
    const { service } = buildService('');
    await expect(service.run(actor, true)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });
});

describe('AccuracySetService.latestRun', () => {
  it('returns null when the set has never been run', async () => {
    const { service, prisma } = buildService();
    prisma.agentAccuracyRun.findFirst.mockResolvedValue(null);
    expect(await service.latestRun()).toBeNull();
  });

  it('reads the most recent row', async () => {
    const { service, prisma } = buildService();
    prisma.agentAccuracyRun.findFirst.mockResolvedValue({ runAt: new Date('2027-01-12T09:00:00Z'), casesRun: CASES_TOTAL, mathsScienceScore: 90, examFactScore: 100, syllabusDraftScore: 80 });
    expect(await service.latestRun()).toEqual({ runAt: '2027-01-12T09:00:00.000Z', casesRun: CASES_TOTAL, mathsScienceScore: 90, examFactScore: 100, syllabusDraftScore: 80 });
  });
});
