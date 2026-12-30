/**
 * OL-13 part 3 — the second, stronger-model pass that checks a practice or
 * check question before a student sees it. The Anthropic SDK is mocked so
 * every branch (a wrong answer dropped, a reply Claude can't be reached for,
 * an unusable reply) can be asserted without a real, billed call.
 */

const mockMessagesCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ messages: { create: mockMessagesCreate } })),
}));

import { AnswerCheckService } from './answer-check.service';

function buildService(apiKey = 'test-key') {
  const env = { ANTHROPIC_API_KEY: apiKey, ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' };
  const ops = { recordUsage: jest.fn(), recordAnswerCheckMiss: jest.fn() };
  const service = new AnswerCheckService(env as never, ops as never);
  return { service, ops };
}

const QUESTIONS = [
  { text: '2 + 2 = ?', correctAnswer: '4' },
  { text: '3 + 3 = ?', correctAnswer: '7' },
];

beforeEach(() => mockMessagesCreate.mockReset());

it('an empty list never calls Claude', async () => {
  const { service } = buildService();
  expect(await service.checkQuestions([])).toEqual([]);
  expect(mockMessagesCreate).not.toHaveBeenCalled();
});

it('without an API key, every question is kept but marked not checked (fails open) (FX-03)', async () => {
  const { service, ops } = buildService('');
  expect(await service.checkQuestions(QUESTIONS)).toEqual([{ ok: true, checked: false }, { ok: true, checked: false }]);
  expect(mockMessagesCreate).not.toHaveBeenCalled();
  expect(ops.recordAnswerCheckMiss).toHaveBeenCalledWith(2);
});

it('a wrong answer is flagged false; a right one stays true — both checked', async () => {
  const { service, ops } = buildService();
  mockMessagesCreate.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify({ results: [{ ok: true }, { ok: false, reason: '3 + 3 is 6, not 7' }] }) }],
    usage: { input_tokens: 100, output_tokens: 50 },
    stop_reason: 'end_turn',
  });
  const result = await service.checkQuestions(QUESTIONS);
  expect(result).toEqual([{ ok: true, checked: true }, { ok: false, checked: true }]);
  expect(ops.recordUsage).toHaveBeenCalledWith({ input_tokens: 100, output_tokens: 50 }, 'claude-sonnet-5-6', undefined);
  expect(ops.recordAnswerCheckMiss).not.toHaveBeenCalled();
  expect(mockMessagesCreate.mock.calls[0]![0]).toMatchObject({ model: 'claude-sonnet-5-6' });
});

it('fails open — keeps every question, marked not checked — when Claude cannot be reached (FX-03)', async () => {
  const { service, ops } = buildService();
  mockMessagesCreate.mockRejectedValue(new Error('network down'));
  expect(await service.checkQuestions(QUESTIONS)).toEqual([{ ok: true, checked: false }, { ok: true, checked: false }]);
  expect(ops.recordAnswerCheckMiss).toHaveBeenCalledWith(2);
});

it('fails open, marked not checked, when the reply is not usable JSON (FX-03)', async () => {
  const { service, ops } = buildService();
  mockMessagesCreate.mockResolvedValue({ content: [{ type: 'text', text: 'not json' }], usage: { input_tokens: 10, output_tokens: 5 }, stop_reason: 'end_turn' });
  expect(await service.checkQuestions(QUESTIONS)).toEqual([{ ok: true, checked: false }, { ok: true, checked: false }]);
  expect(ops.recordAnswerCheckMiss).toHaveBeenCalledWith(2);
});

it('fails open, marked not checked, when the reply has the wrong number of results (FX-03)', async () => {
  const { service, ops } = buildService();
  mockMessagesCreate.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify({ results: [{ ok: false }] }) }],
    usage: { input_tokens: 10, output_tokens: 5 },
    stop_reason: 'end_turn',
  });
  expect(await service.checkQuestions(QUESTIONS)).toEqual([{ ok: true, checked: false }, { ok: true, checked: false }]);
  expect(ops.recordAnswerCheckMiss).toHaveBeenCalledWith(2);
});

it('splits a batch over 50 questions into several calls, in order, each failing open on its own (a live eval found one call that large unreliable)', async () => {
  const { service, ops } = buildService();
  const many = Array.from({ length: 120 }, (_, i) => ({ text: `${i} + 1 = ?`, correctAnswer: String(i + 1) }));
  mockMessagesCreate.mockImplementation(async ({ messages }: { messages: { content: string }[] }) => {
    const count = messages[0]!.content.split('\n\n').length;
    return { content: [{ type: 'text', text: JSON.stringify({ results: Array.from({ length: count }, () => ({ ok: true })) }) }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' };
  });
  const result = await service.checkQuestions(many);
  expect(result).toEqual(many.map(() => ({ ok: true, checked: true })));
  expect(mockMessagesCreate).toHaveBeenCalledTimes(3); // 50 + 50 + 20
  expect(ops.recordUsage).toHaveBeenCalledTimes(3);
  expect(ops.recordAnswerCheckMiss).not.toHaveBeenCalled();
});

it('one failing chunk of a large batch fails open only for that chunk, not the rest', async () => {
  const { service, ops } = buildService();
  const many = Array.from({ length: 60 }, (_, i) => ({ text: `${i} + 1 = ?`, correctAnswer: String(i + 1) }));
  mockMessagesCreate
    .mockResolvedValueOnce({ content: [{ type: 'text', text: 'not json' }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' })
    .mockResolvedValueOnce({ content: [{ type: 'text', text: JSON.stringify({ results: Array.from({ length: 10 }, () => ({ ok: true })) }) }], usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' });
  const result = await service.checkQuestions(many);
  expect(result.slice(0, 50)).toEqual(Array.from({ length: 50 }, () => ({ ok: true, checked: false })));
  expect(result.slice(50)).toEqual(Array.from({ length: 10 }, () => ({ ok: true, checked: true })));
  expect(ops.recordAnswerCheckMiss).toHaveBeenCalledWith(50);
});
