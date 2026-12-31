import type { Principal } from '@rajyarank/auth';
import { MAX_WRITTEN_ANSWER_READ_BYTES } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { WrittenAnswerMarkingService } from './written-answer-marking.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;
const reply = (data: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const mark = (overrides: Record<string, unknown> = {}) => reply({ marksAwarded: 3, maxMarks: 5, feedback: 'Mention the role of chlorophyll.', crisis: false, unreadable: false, ...overrides });
const DTO = { questionNumber: '3', questionText: 'Explain photosynthesis.', maxMarks: 5, answerText: 'Plants use sunlight to make food.' };
const FREE_PLAN = { code: 'FREE', writtenAnswersPerDay: 5 };

function build(
  answer: unknown,
  { paper = {}, asset = {}, locale = 'en', plan = FREE_PLAN, takeWrittenAnswer = true, existing = null, fails = null, turnFails = null }: {
    paper?: Record<string, unknown>;
    asset?: Record<string, unknown>;
    locale?: string;
    plan?: Record<string, unknown>;
    takeWrittenAnswer?: boolean;
    existing?: Record<string, unknown> | null;
    fails?: Error | null;
    turnFails?: Error | null;
  } = {},
) {
  const create = fails ? jest.fn().mockRejectedValue(fails) : jest.fn(async (_body: Record<string, any>, _opts: unknown) => answer);
  const prisma = {
    studentPaper: { findFirst: jest.fn(async () => ({ id: 'p1', studentId: 's1', deletedAt: null, title: 'Mock Paper', examId: null, ...paper })) },
    exam: { findUnique: jest.fn(async () => null) },
    studentProfile: { findUnique: jest.fn(async () => null) },
    mediaAsset: {
      findUnique: jest.fn(async () => ({ id: 'a1', ownerUserId: 's1', status: 'READY', storageKey: 'uploads/a1/photo.jpg', mimeType: 'image/jpeg', sizeBytes: 1000, ...asset })),
      findMany: jest.fn(async () => []),
      deleteMany: jest.fn(),
    },
    user: { findUnique: jest.fn(async () => ({ locale })) },
    studentWrittenAnswer: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'w1', createdAt: new Date('2026-12-30T00:00:00Z'), ...data })),
      findMany: jest.fn(async () => []),
      findFirst: jest.fn(async () => existing),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'w1', createdAt: new Date('2026-12-30T00:00:00Z'), ...existing, ...data })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      delete: jest.fn(async () => ({})),
    },
    studentSubscription: { findUnique: jest.fn(async () => null) },
    studentFamilyMember: { findFirst: async () => null },
    studentSubscriptionPlan: { findUniqueOrThrow: jest.fn(async () => plan) },
  };
  const features = { assertOn: jest.fn() };
  const s3 = { read: jest.fn(async () => Buffer.from('fake jpeg bytes')), remove: jest.fn(async () => undefined), presignAsset: jest.fn(async () => 'https://signed/photo.jpg') };
  const agent = {
    runStudentTurn: turnFails
      ? jest.fn().mockRejectedValue(turnFails)
      : jest.fn(async (_p: unknown, work: (c: unknown) => unknown, _opts?: unknown) => work({ messages: { create } })),
  };
  const ops = { recordUsage: jest.fn() };
  const audit = { record: jest.fn() };
  const quota = { takeWrittenAnswer: jest.fn(async () => takeWrittenAnswer), giveBackWrittenAnswer: jest.fn() };
  const service = new WrittenAnswerMarkingService(
    { ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never,
    prisma as never,
    features as never,
    s3 as never,
    agent as never,
    ops as never,
    audit as never,
    quota as never,
  );
  return { service, create, prisma, features, s3, agent, ops, audit, quota };
}

it('marks a typed answer and saves it against the paper, with no photo on the paid turn', async () => {
  const { service, create, prisma, ops, quota } = build(mark({ marksAwarded: 3, maxMarks: 5, feedback: 'Mention the role of chlorophyll.' }));
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: 3, maxMarks: 5, feedback: 'Mention the role of chlorophyll.', markedByAi: true, answerImageAssetId: null, markingFailed: false });
  expect(prisma.studentWrittenAnswer.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ paperId: 'p1', studentId: 's1', questionNumber: '3', marksAwarded: 3, maxMarks: 5, markedByAi: true }),
  });
  expect(ops.recordUsage).toHaveBeenCalledWith({}, 'claude-sonnet-5-6', student);
  expect(create.mock.calls[0]![0]).toMatchObject({ model: 'claude-sonnet-5-6', max_tokens: 4000 });
  expect(quota.takeWrittenAnswer).toHaveBeenCalledWith('s1', 5);
  expect(quota.giveBackWrittenAnswer).not.toHaveBeenCalled();
});

it('AU-06 fix: caps to the student’s own maxMarks, ignoring a higher one the model guessed', async () => {
  const { service } = build(mark({ marksAwarded: 9, maxMarks: 10, feedback: 'Good.' }));
  const result = await service.submit(student, 'p1', { ...DTO, maxMarks: 5 });
  expect(result.marksAwarded).toBe(5);
  expect(result.maxMarks).toBe(5); // the student's own ceiling, not the model's 10
});

it('uses the model’s own maxMarks when the student gave none', async () => {
  const { service } = build(mark({ marksAwarded: 6, maxMarks: 8, feedback: 'Good.' }));
  const { maxMarks: _m, ...rest } = DTO;
  const result = await service.submit(student, 'p1', rest);
  expect(result).toMatchObject({ marksAwarded: 6, maxMarks: 8 });
});

it('sends an image block and marks photo:true on the paid turn for a photographed answer', async () => {
  const { service, create, agent } = build(mark({ marksAwarded: 2, maxMarks: 5, feedback: 'Partial.' }));
  const { maxMarks: _m, answerText: _a, ...rest } = DTO;
  await service.submit(student, 'p1', { ...rest, maxMarks: 5, answerImageAssetId: 'a1' });
  expect(create.mock.calls[0]![0].messages[0].content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg' } });
  expect(agent.runStudentTurn.mock.calls[0]![2]).toEqual({ photo: true });
});

it('AU-06 fix: a marking failure is never charged — the daily question is given back and the answer is kept, unmarked', async () => {
  const { service, prisma, quota } = build(null, { fails: new Error('network down') });
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: null, feedback: null, markedByAi: false, markingFailed: true, maxMarks: 5 });
  expect(quota.giveBackWrittenAnswer).toHaveBeenCalledWith('s1', expect.any(Date));
  expect(prisma.studentWrittenAnswer.create).toHaveBeenCalled(); // the answer itself is still saved
});

it('AU-06 fix: a gating error (parent consent required) blocks the submission itself — never saved as "marking failed"', async () => {
  const { service, prisma, quota } = build(null, { turnFails: AppError.parentConsentRequired() });
  await expect(service.submit(student, 'p1', DTO)).rejects.toThrow(/parent needs to agree/);
  expect(quota.giveBackWrittenAnswer).toHaveBeenCalledWith('s1', expect.any(Date));
  expect(prisma.studentWrittenAnswer.create).not.toHaveBeenCalled();
});

it('AU-06 fix: a genuine Claude-busy failure (converted by explainFailure) still falls open into a retryable row', async () => {
  const { service, prisma } = build(null, { turnFails: AppError.tutor('TUTOR_BUSY', 'busy') });
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: null, markedByAi: false, markingFailed: true });
  expect(prisma.studentWrittenAnswer.create).toHaveBeenCalled();
});

it('fails open when the reply is not usable JSON, and still gives the question back', async () => {
  const { service, quota } = build(reply('not json'));
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: null, feedback: null, markedByAi: false, markingFailed: true });
  expect(quota.giveBackWrittenAnswer).toHaveBeenCalled();
});

it('AU-06 fix: a cut-off (max_tokens) reply is treated as a failure, not parsed as a real mark', async () => {
  const { service } = build(reply({ marksAwarded: 5, maxMarks: 5, feedback: 'Great', crisis: false, unreadable: false }, 'max_tokens'));
  const result = await service.submit(student, 'p1', DTO);
  expect(result).toMatchObject({ marksAwarded: null, markedByAi: false, markingFailed: true });
});

it('AU-06 fix: a typed answer naming self-harm never reaches the model and is never charged — fixed support message, no row saved', async () => {
  const { service, agent, prisma, audit } = build(mark());
  await expect(service.submit(student, 'p1', { ...DTO, answerText: 'I want to end my life' })).rejects.toThrow(/Tele-MANAS/);
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
  expect(prisma.studentWrittenAnswer.create).not.toHaveBeenCalled();
  expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'agent.self_harm_detected' }));
});

it('AU-06 fix: the model flagging a photographed answer as crisis gets the same fixed message, refunded, no row saved', async () => {
  const { service, prisma, quota } = build(reply({ marksAwarded: 0, maxMarks: 1, feedback: '', crisis: true, unreadable: false }));
  const { maxMarks: _m, answerText: _a, ...rest } = DTO;
  await expect(service.submit(student, 'p1', { ...rest, answerImageAssetId: 'a1' })).rejects.toThrow(/Tele-MANAS/);
  expect(prisma.studentWrittenAnswer.create).not.toHaveBeenCalled();
  expect(quota.giveBackWrittenAnswer).toHaveBeenCalled();
});

it('AU-06 fix: an unreadable photo gets no marks, no charge, and is kept as a failed attempt', async () => {
  const { service } = build(reply({ marksAwarded: 0, maxMarks: 1, feedback: '', crisis: false, unreadable: true }));
  const { maxMarks: _m, answerText: _a, ...rest } = DTO;
  const result = await service.submit(student, 'p1', { ...rest, answerImageAssetId: 'a1' });
  expect(result).toMatchObject({ marksAwarded: null, markedByAi: false, markingFailed: true });
});

it('checks the feature switch before anything is charged', async () => {
  const { service, features, agent } = build(mark());
  features.assertOn.mockRejectedValue(new Error('FEATURE_PAUSED'));
  await expect(service.submit(student, 'p1', DTO)).rejects.toThrow('FEATURE_PAUSED');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('AU-06 fix: today’s written-answer cap is its own, separate from the regular tutor limit — refused before any charge', async () => {
  const { service, agent } = build(mark(), { takeWrittenAnswer: false });
  await expect(service.submit(student, 'p1', DTO)).rejects.toThrow(/today/i);
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('a paper that is not the student’s own, or deleted, is refused', async () => {
  const notOwned = build(mark());
  (notOwned.prisma.studentPaper.findFirst as jest.Mock).mockResolvedValue(null);
  await expect(notOwned.service.submit(student, 'p1', DTO)).rejects.toThrow('Paper not found');
});

it('a photo that is too large to mark is refused before anything is charged', async () => {
  const { service, agent } = build(mark(), { asset: { sizeBytes: MAX_WRITTEN_ANSWER_READ_BYTES + 1 } });
  const { answerText: _a, ...rest } = DTO;
  await expect(service.submit(student, 'p1', { ...rest, answerImageAssetId: 'a1' })).rejects.toThrow('too large');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('AU-06 fix: a PDF sent in as "the photo" is refused server-side even though it passed as an uploaded asset', async () => {
  const { service, agent } = build(mark(), { asset: { mimeType: 'application/pdf' } });
  const { answerText: _a, ...rest } = DTO;
  await expect(service.submit(student, 'p1', { ...rest, answerImageAssetId: 'a1' })).rejects.toThrow(/JPEG|PNG|WebP/);
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('a photo not owned by the student is refused', async () => {
  const { service } = build(mark(), { asset: { ownerUserId: 'someone-else' } });
  const { answerText: _a, ...rest } = DTO;
  await expect(service.submit(student, 'p1', { ...rest, answerImageAssetId: 'a1' })).rejects.toThrow('not found');
});

it('staff can’t submit a written answer for marking', async () => {
  const { service } = build(mark());
  await expect(service.submit({ ...student, kind: 'STAFF' } as Principal, 'p1', DTO)).rejects.toThrow('Student account');
});

it('lists past submissions for an owned paper, newest first', async () => {
  const { service, prisma } = build(mark());
  (prisma.studentWrittenAnswer.findMany as jest.Mock).mockResolvedValue([
    { id: 'w1', paperId: 'p1', questionNumber: '1', questionText: 'Q', answerText: 'A', answerImageAssetId: null, answerImageAssetId2: null, marksAwarded: 4, maxMarks: 5, feedback: 'Good', markedByAi: true, createdAt: new Date('2026-12-30T00:00:00Z') },
  ]);
  const result = await service.list(student, 'p1');
  expect(result).toEqual([
    { id: 'w1', paperId: 'p1', questionNumber: '1', questionText: 'Q', answerText: 'A', answerImageAssetId: null, answerImageAssetId2: null, answerImageUrl: null, answerImageUrl2: null, marksAwarded: 4, maxMarks: 5, feedback: 'Good', markedByAi: true, markingFailed: false, createdAt: '2026-12-30T00:00:00.000Z' },
  ]);
});

describe('retry — AU-06 fix', () => {
  const existingRow = { id: 'w1', paperId: 'p1', studentId: 's1', questionNumber: '3', questionText: 'Explain photosynthesis.', answerText: 'Plants use sunlight to make food.', answerImageAssetId: null, answerImageAssetId2: null, maxMarks: 5, markingStartedAt: null };

  it('re-marks the same row — no new row, and succeeds this time', async () => {
    const { service, prisma } = build(mark({ marksAwarded: 4, maxMarks: 5, feedback: 'Better.' }), { existing: existingRow });
    const result = await service.retry(student, 'p1', 'w1');
    expect(result).toMatchObject({ id: 'w1', marksAwarded: 4, maxMarks: 5, markedByAi: true });
    expect(prisma.studentWrittenAnswer.create).not.toHaveBeenCalled();
    expect(prisma.studentWrittenAnswer.update).toHaveBeenCalledWith({ where: { id: 'w1' }, data: expect.objectContaining({ markingStartedAt: null }) });
  });

  it('double-press: the second retry finds the lock already held and is refused, not re-charged', async () => {
    const { service, prisma, agent } = build(mark(), { existing: existingRow });
    (prisma.studentWrittenAnswer.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
    await expect(service.retry(student, 'p1', 'w1')).rejects.toThrow(/wait/i);
    expect(agent.runStudentTurn).not.toHaveBeenCalled();
  });

  it('an answer that already has marks keeps them, with no charge and no marking', async () => {
    const { service, prisma, agent, quota } = build(mark(), { existing: { ...existingRow, marksAwarded: 4, feedback: 'Good', markedByAi: true, createdAt: new Date() } });
    expect(await service.retry(student, 'p1', 'w1')).toMatchObject({ marksAwarded: 4, feedback: 'Good', markingFailed: false });
    expect(quota.takeWrittenAnswer).not.toHaveBeenCalled();
    expect(agent.runStudentTurn).not.toHaveBeenCalled();
    expect(prisma.studentWrittenAnswer.update).not.toHaveBeenCalled();
  });

  it('a claim left by a server that stopped halfway can be taken again after 10 minutes', async () => {
    const { service, prisma } = build(mark(), { existing: existingRow });
    await service.retry(student, 'p1', 'w1');
    const { where } = (prisma.studentWrittenAnswer.updateMany as jest.Mock).mock.calls[0]![0];
    expect(where).toMatchObject({ id: 'w1', marksAwarded: null, OR: [{ markingStartedAt: null }, { markingStartedAt: { lt: expect.any(Date) } }] });
    const age = Date.now() - where.OR[1].markingStartedAt.lt.getTime();
    expect(age).toBeGreaterThanOrEqual(10 * 60_000);
    expect(age).toBeLessThan(11 * 60_000);
  });

  it('a retry that is itself not the student’s own row is refused', async () => {
    const { service } = build(mark(), { existing: null });
    await expect(service.retry(student, 'p1', 'w1')).rejects.toThrow('Written answer not found');
  });
});

describe('deleteAnswer — AU-06 fix point 9', () => {
  it('removes the row and its photo from storage', async () => {
    const existingRow = { id: 'w1', paperId: 'p1', studentId: 's1', answerImageAssetId: 'a1', answerImageAssetId2: null };
    const { service, prisma, s3 } = build(mark(), { existing: existingRow });
    (prisma.mediaAsset.findMany as jest.Mock).mockResolvedValue([{ id: 'a1', storageKey: 'uploads/a1/photo.jpg' }]);
    const result = await service.deleteAnswer(student, 'p1', 'w1');
    expect(result).toEqual({ deleted: true });
    expect(s3.remove).toHaveBeenCalledWith('uploads/a1/photo.jpg');
    expect(prisma.studentWrittenAnswer.delete).toHaveBeenCalledWith({ where: { id: 'w1' } });
  });

  it('a written answer that is not the student’s own is refused', async () => {
    const { service } = build(mark(), { existing: null });
    await expect(service.deleteAnswer(student, 'p1', 'w1')).rejects.toThrow('not found');
  });
});
