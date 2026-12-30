import type { Principal } from '@rajyarank/auth';
import { MAX_WRITTEN_ANSWER_READ_BYTES } from '@rajyarank/contracts';
import { WrittenAnswerMarkingService } from './written-answer-marking.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;
const reply = (data: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const DTO = { questionNumber: '3', questionText: 'Explain photosynthesis.', maxMarks: 5, answerText: 'Plants use sunlight to make food.' };

function build(answer: unknown, { paper = {}, asset = {}, locale = 'en' }: { paper?: Record<string, unknown>; asset?: Record<string, unknown>; locale?: string } = {}) {
  const create = jest.fn(async (_body: Record<string, any>, _opts: unknown) => answer);
  const prisma = {
    studentPaper: { findFirst: jest.fn(async () => ({ id: 'p1', studentId: 's1', deletedAt: null, ...paper })) },
    mediaAsset: { findUnique: jest.fn(async () => ({ id: 'a1', ownerUserId: 's1', status: 'READY', storageKey: 'uploads/a1/photo.jpg', mimeType: 'image/jpeg', sizeBytes: 1000, ...asset })) },
    user: { findUnique: jest.fn(async () => ({ locale })) },
    studentWrittenAnswer: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'w1', createdAt: new Date('2026-12-30T00:00:00Z'), ...data })),
      findMany: jest.fn(async () => []),
    },
  };
  const features = { assertOn: jest.fn() };
  const s3 = { read: jest.fn(async () => Buffer.from('fake jpeg bytes')) };
  const agent = { runStudentTurn: jest.fn(async (_p: unknown, work: (c: unknown) => unknown, _opts?: unknown) => work({ messages: { create } })) };
  const ops = { recordUsage: jest.fn() };
  const service = new WrittenAnswerMarkingService({ ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never, prisma as never, features as never, s3 as never, agent as never, ops as never);
  return { service, create, prisma, features, s3, agent, ops };
}

it('marks a typed answer and saves it against the paper, with no photo on the paid turn', async () => {
  const { service, create, prisma, ops } = build(reply({ marksAwarded: 3, maxMarks: 5, feedback: 'Mention the role of chlorophyll.' }));
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: 3, maxMarks: 5, feedback: 'Mention the role of chlorophyll.', markedByAi: true, answerImageAssetId: null });
  expect(prisma.studentWrittenAnswer.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ paperId: 'p1', studentId: 's1', questionNumber: '3', marksAwarded: 3, maxMarks: 5, markedByAi: true }),
  });
  expect(ops.recordUsage).toHaveBeenCalledWith({}, 'claude-sonnet-5-6', student);
  expect(create.mock.calls[0]![0]).toMatchObject({ model: 'claude-sonnet-5-6' });
});

it('never awards more than the model’s own stated maximum, even if marksAwarded overshoots', async () => {
  const { service } = build(reply({ marksAwarded: 9, maxMarks: 5, feedback: 'Good.' }));
  const result = await service.submit(student, 'p1', DTO);
  expect(result.marksAwarded).toBe(5);
});

it('sends an image block and marks photo:true on the paid turn for a photographed answer', async () => {
  const { service, create, agent } = build(reply({ marksAwarded: 2, maxMarks: 5, feedback: 'Partial.' }));
  const { maxMarks: _m, answerText: _a, ...rest } = DTO;
  await service.submit(student, 'p1', { ...rest, maxMarks: 5, answerImageAssetId: 'a1' });
  expect(create.mock.calls[0]![0].messages[0].content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg' } });
  expect(agent.runStudentTurn.mock.calls[0]![2]).toEqual({ photo: true });
});

it('fails open — saves the submission with null marks/feedback, never fabricates a mark — when Claude cannot be reached', async () => {
  const create = jest.fn().mockRejectedValue(new Error('network down'));
  const prisma = {
    studentPaper: { findFirst: jest.fn(async () => ({ id: 'p1', studentId: 's1', deletedAt: null })) },
    mediaAsset: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    studentWrittenAnswer: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'w1', createdAt: new Date(), ...data })) },
  };
  const features = { assertOn: jest.fn() };
  const s3 = { read: jest.fn() };
  const agent = { runStudentTurn: jest.fn(async (_p: unknown, work: (c: unknown) => unknown) => work({ messages: { create } })) };
  const ops = { recordUsage: jest.fn() };
  const service = new WrittenAnswerMarkingService({ ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never, prisma as never, features as never, s3 as never, agent as never, ops as never);
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: null, feedback: null, markedByAi: false, maxMarks: 5 });
});

it('fails open when the reply is not usable JSON', async () => {
  const { service } = build(reply('not json'));
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: null, feedback: null, markedByAi: false });
});

it('checks the feature switch before anything is charged', async () => {
  const { service, features, agent } = build(reply({ marksAwarded: 1, maxMarks: 5, feedback: 'x' }));
  features.assertOn.mockRejectedValue(new Error('FEATURE_PAUSED'));
  await expect(service.submit(student, 'p1', DTO)).rejects.toThrow('FEATURE_PAUSED');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('a paper that is not the student’s own, or deleted, is refused', async () => {
  const notOwned = build(reply({ marksAwarded: 1, maxMarks: 5, feedback: 'x' }));
  (notOwned.prisma.studentPaper.findFirst as jest.Mock).mockResolvedValue(null);
  await expect(notOwned.service.submit(student, 'p1', DTO)).rejects.toThrow('Paper not found');
});

it('a photo that is too large to mark is refused before anything is charged', async () => {
  const { service, agent } = build(reply({ marksAwarded: 1, maxMarks: 5, feedback: 'x' }), { asset: { sizeBytes: MAX_WRITTEN_ANSWER_READ_BYTES + 1 } });
  const { answerText: _a, ...rest } = DTO;
  await expect(service.submit(student, 'p1', { ...rest, answerImageAssetId: 'a1' })).rejects.toThrow('too large');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('a photo not owned by the student is refused', async () => {
  const { service } = build(reply({ marksAwarded: 1, maxMarks: 5, feedback: 'x' }), { asset: { ownerUserId: 'someone-else' } });
  const { answerText: _a, ...rest } = DTO;
  await expect(service.submit(student, 'p1', { ...rest, answerImageAssetId: 'a1' })).rejects.toThrow('not found');
});

it('staff can’t submit a written answer for marking', async () => {
  const { service } = build(reply({ marksAwarded: 1, maxMarks: 5, feedback: 'x' }));
  await expect(service.submit({ ...student, kind: 'STAFF' } as Principal, 'p1', DTO)).rejects.toThrow('Student account');
});

it('lists past submissions for an owned paper, newest first', async () => {
  const { service, prisma } = build(reply({ marksAwarded: 1, maxMarks: 5, feedback: 'x' }));
  (prisma.studentWrittenAnswer.findMany as jest.Mock).mockResolvedValue([{ id: 'w1', paperId: 'p1', questionNumber: '1', questionText: 'Q', answerText: 'A', answerImageAssetId: null, marksAwarded: 4, maxMarks: 5, feedback: 'Good', markedByAi: true, createdAt: new Date('2026-12-30T00:00:00Z') }]);
  const result = await service.list(student, 'p1');
  expect(result).toEqual([{ id: 'w1', paperId: 'p1', questionNumber: '1', questionText: 'Q', answerText: 'A', answerImageAssetId: null, marksAwarded: 4, maxMarks: 5, feedback: 'Good', markedByAi: true, createdAt: '2026-12-30T00:00:00.000Z' }]);
});
