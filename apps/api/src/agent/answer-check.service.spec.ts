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
  const ops = { recordUsage: jest.fn() };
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

it('without an API key, every question is kept (fails open)', async () => {
  const { service } = buildService('');
  expect(await service.checkQuestions(QUESTIONS)).toEqual([true, true]);
  expect(mockMessagesCreate).not.toHaveBeenCalled();
});

it('a wrong answer is flagged false; a right one stays true', async () => {
  const { service, ops } = buildService();
  mockMessagesCreate.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify({ results: [{ ok: true }, { ok: false, reason: '3 + 3 is 6, not 7' }] }) }],
    usage: { input_tokens: 100, output_tokens: 50 },
    stop_reason: 'end_turn',
  });
  const result = await service.checkQuestions(QUESTIONS);
  expect(result).toEqual([true, false]);
  expect(ops.recordUsage).toHaveBeenCalledWith({ input_tokens: 100, output_tokens: 50 }, 'claude-sonnet-5-6', undefined);
  expect(mockMessagesCreate.mock.calls[0]![0]).toMatchObject({ model: 'claude-sonnet-5-6' });
});

it('fails open — keeps every question — when Claude cannot be reached', async () => {
  const { service } = buildService();
  mockMessagesCreate.mockRejectedValue(new Error('network down'));
  expect(await service.checkQuestions(QUESTIONS)).toEqual([true, true]);
});

it('fails open when the reply is not usable JSON', async () => {
  const { service } = buildService();
  mockMessagesCreate.mockResolvedValue({ content: [{ type: 'text', text: 'not json' }], usage: { input_tokens: 10, output_tokens: 5 }, stop_reason: 'end_turn' });
  expect(await service.checkQuestions(QUESTIONS)).toEqual([true, true]);
});

it('fails open when the reply has the wrong number of results', async () => {
  const { service } = buildService();
  mockMessagesCreate.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify({ results: [{ ok: false }] }) }],
    usage: { input_tokens: 10, output_tokens: 5 },
    stop_reason: 'end_turn',
  });
  expect(await service.checkQuestions(QUESTIONS)).toEqual([true, true]);
});
