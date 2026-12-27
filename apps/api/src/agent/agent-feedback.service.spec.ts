import { AgentFeedbackService } from './agent-feedback.service';
import { AppError } from '../common/errors/app-error';

/** "This looks wrong" (OL-13 part 6): a student flags their own reply, and a
 *  Super Admin reviews what comes in. */

function buildService(featureOn = true) {
  const prisma = {
    agentChatMessage: { findFirst: jest.fn() },
    agentFeedback: { upsert: jest.fn(), findMany: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  };
  const audit = { record: jest.fn() };
  const features = { assertOn: jest.fn(async () => { if (!featureOn) throw AppError.featurePaused(); }), isOn: jest.fn() };
  const service = new AgentFeedbackService(prisma as never, audit as never, features as never);
  return { service, prisma, audit, features };
}

const principal = { kind: 'STUDENT', userId: 'student-1' } as never;

describe('AgentFeedbackService.submit', () => {
  it('throws FEATURE_PAUSED while the switch is off, without touching the database', async () => {
    const { service, prisma } = buildService(false);
    await expect(service.submit(principal, 'msg-1', { rating: 'DOWN' })).rejects.toMatchObject({ code: 'FEATURE_PAUSED' });
    expect(prisma.agentChatMessage.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a message that is not the caller\u2019s own assistant reply', async () => {
    const { service, prisma } = buildService();
    prisma.agentChatMessage.findFirst.mockResolvedValue(null);
    await expect(service.submit(principal, 'msg-1', { rating: 'DOWN' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(prisma.agentChatMessage.findFirst.mock.calls[0]![0]).toMatchObject({ where: { id: 'msg-1', role: 'ASSISTANT', chat: { userId: 'student-1' } } });
    expect(prisma.agentFeedback.upsert).not.toHaveBeenCalled();
  });

  it('upserts a report keyed on messageId, reopening one already reviewed', async () => {
    const { service, prisma } = buildService();
    prisma.agentChatMessage.findFirst.mockResolvedValue({ id: 'msg-1', chatId: 'chat-1' });
    await service.submit(principal, 'msg-1', { rating: 'DOWN', comment: 'wrong answer' });
    expect(prisma.agentFeedback.upsert).toHaveBeenCalledWith({
      where: { messageId: 'msg-1' },
      create: { chatId: 'chat-1', messageId: 'msg-1', rating: 'DOWN', comment: 'wrong answer' },
      update: { rating: 'DOWN', comment: 'wrong answer', status: 'OPEN', reviewedAt: null, reviewedByUserId: null, addedToTestSet: false },
    });
  });
});

describe('AgentFeedbackService.list', () => {
  it('carries only the flagged message\u2019s own text, never student identity', async () => {
    const { service, prisma } = buildService();
    prisma.agentFeedback.findMany.mockResolvedValue([
      { id: 'fb-1', message: { bodyText: 'The answer is 42.' }, rating: 'DOWN', comment: 'no', createdAt: new Date('2026-01-01T00:00:00Z'), status: 'OPEN', reviewedAt: null, addedToTestSet: false },
    ]);
    const result = await service.list();
    expect(result).toEqual([{ id: 'fb-1', messageText: 'The answer is 42.', rating: 'DOWN', comment: 'no', createdAt: '2026-01-01T00:00:00.000Z', status: 'OPEN', reviewedAt: null, addedToTestSet: false }]);
    expect(JSON.stringify(result)).not.toContain('student-1');
  });

  it('filters by status when given one', async () => {
    const { service, prisma } = buildService();
    prisma.agentFeedback.findMany.mockResolvedValue([]);
    await service.list('REVIEWED');
    expect(prisma.agentFeedback.findMany.mock.calls[0]![0]).toMatchObject({ where: { status: 'REVIEWED' } });
  });
});

describe('AgentFeedbackService.review', () => {
  it('throws NOT_FOUND for an id that does not exist', async () => {
    const { service, prisma } = buildService();
    prisma.agentFeedback.findUnique.mockResolvedValue(null);
    await expect(service.review(principal, 'fb-1', true)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('marks a report reviewed, records who reviewed it, and audits the change', async () => {
    const { service, prisma, audit } = buildService();
    prisma.agentFeedback.findUnique.mockResolvedValue({ id: 'fb-1', status: 'OPEN', addedToTestSet: false });
    prisma.agentFeedback.update.mockResolvedValue({
      id: 'fb-1', message: { bodyText: 'The answer is 42.' }, rating: 'DOWN', comment: 'no', createdAt: new Date('2026-01-01T00:00:00Z'),
      status: 'REVIEWED', reviewedAt: new Date('2026-01-02T00:00:00Z'), addedToTestSet: true,
    });
    const result = await service.review(principal, 'fb-1', true);
    expect(prisma.agentFeedback.update.mock.calls[0]![0]).toMatchObject({ where: { id: 'fb-1' }, data: { status: 'REVIEWED', reviewedByUserId: 'student-1', addedToTestSet: true } });
    expect(result).toMatchObject({ status: 'REVIEWED', addedToTestSet: true, reviewedAt: '2026-01-02T00:00:00.000Z' });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'agent_feedback.reviewed', targetId: 'fb-1', result: 'SUCCESS' }));
  });
});
