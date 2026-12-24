import type { Principal } from '@rajyarank/auth';
import { AttendanceService } from './attendance.service';

/**
 * AT-06 — the teacher's weekly "what did the tutor see" summary must be
 * built entirely from structured data (tool-call outputJson, student
 * concept mastery), never from AgentChatMessage.bodyText. The mocked prisma
 * below deliberately has no `agentChatMessage` model at all, so calling it
 * would throw rather than silently pass.
 */

function staffPrincipal(): Principal {
  return {
    userId: 'teacher-1',
    kind: 'STAFF',
    status: 'ACTIVE',
    roleKeys: ['TEACHER'],
    permissionCodes: new Set(),
    assignments: [],
    assurance: 'AAL1',
    isSuperAdmin: false,
  } as unknown as Principal;
}

function buildService() {
  const prisma = {
    batch: { findFirst: jest.fn() },
    batchMembership: { findMany: jest.fn() },
    agentChat: { findMany: jest.fn().mockResolvedValue([]) },
    agentToolCall: { findMany: jest.fn().mockResolvedValue([]) },
    studentConceptMastery: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const authz = {};
  const audit = {};
  const batches = {
    assertScope: jest.fn(),
    courseScope: jest.fn().mockResolvedValue({}),
  };
  const notifications = {};
  const s3 = {};

  const service = new AttendanceService(prisma as never, authz as never, audit as never, batches as never, notifications as never, s3 as never);
  return { service, prisma, batches };
}

describe('AttendanceService#batchTutorInsights (AT-06)', () => {
  it('a batch with no active members returns empty lists without any tool-call or mastery query', async () => {
    const { service, prisma } = buildService();
    prisma.batch.findFirst.mockResolvedValue({ id: 'batch-1', courseId: 'course-1', deletedAt: null });
    prisma.batchMembership.findMany.mockResolvedValue([]);
    const result = await service.batchTutorInsights(staffPrincipal(), 'batch-1');
    expect(result).toEqual({ batchId: 'batch-1', windowDays: 7, topicsAskedMost: [], weakConceptsByStudent: [] });
    expect(prisma.agentToolCall.findMany).not.toHaveBeenCalled();
  });

  it('counts search_content lesson titles from tool-call outputJson, most-asked first — never reads chat message text', async () => {
    const { service, prisma } = buildService();
    prisma.batch.findFirst.mockResolvedValue({ id: 'batch-1', courseId: 'course-1', deletedAt: null });
    prisma.batchMembership.findMany.mockResolvedValue([
      { studentId: 'student-1', student: { displayName: 'Rita', studentProfile: { fullName: 'Rita Kumari' } } },
    ]);
    prisma.agentChat.findMany.mockResolvedValue([{ id: 'chat-1' }]);
    prisma.agentToolCall.findMany.mockResolvedValue([
      { outputJson: [{ title: 'Indian Polity Basics', lessonId: 'l1' }] },
      { outputJson: [{ title: 'Indian Polity Basics', lessonId: 'l1' }] },
      { outputJson: [{ title: 'Static GK', lessonId: 'l2' }] },
    ]);
    const result = await service.batchTutorInsights(staffPrincipal(), 'batch-1');
    expect(result.topicsAskedMost).toEqual([
      { title: 'Indian Polity Basics', count: 2 },
      { title: 'Static GK', count: 1 },
    ]);
    // Only toolName: search_content, allowed: true calls are read — the
    // underlying prisma mock has no agentChatMessage model at all.
    expect(prisma.agentToolCall.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ toolName: 'search_content', allowed: true }) }),
    );
  });

  it('includes a concept only below the 70% mastery threshold, grouped and sorted per student', async () => {
    const { service, prisma } = buildService();
    prisma.batch.findFirst.mockResolvedValue({ id: 'batch-1', courseId: 'course-1', deletedAt: null });
    prisma.batchMembership.findMany.mockResolvedValue([
      { studentId: 'student-1', student: { displayName: 'Rita', studentProfile: { fullName: 'Rita Kumari' } } },
      { studentId: 'student-2', student: { displayName: 'Sohan', studentProfile: null } },
    ]);
    prisma.studentConceptMastery.findMany.mockResolvedValue([
      { studentId: 'student-1', conceptId: 'c-weak', correctCount: 2, attemptsCount: 10, concept: { nameHi: 'कमज़ोर', nameEn: 'Weak concept' } },
      { studentId: 'student-1', conceptId: 'c-strong', correctCount: 9, attemptsCount: 10, concept: { nameHi: 'मजबूत', nameEn: 'Strong concept' } },
      { studentId: 'student-2', conceptId: 'c-weaker', correctCount: 1, attemptsCount: 10, concept: { nameHi: 'कमज़ोर 2', nameEn: 'Weaker concept' } },
    ]);
    const result = await service.batchTutorInsights(staffPrincipal(), 'batch-1');
    expect(result.weakConceptsByStudent).toEqual([
      { studentId: 'student-1', studentName: 'Rita Kumari', concepts: [{ conceptId: 'c-weak', nameHi: 'कमज़ोर', nameEn: 'Weak concept', masteryPercent: 20 }] },
      { studentId: 'student-2', studentName: 'Sohan', concepts: [{ conceptId: 'c-weaker', nameHi: 'कमज़ोर 2', nameEn: 'Weaker concept', masteryPercent: 10 }] },
    ]);
  });

  it('checks scope before reading any student data', async () => {
    const { service, prisma, batches } = buildService();
    prisma.batch.findFirst.mockResolvedValue({ id: 'batch-1', courseId: 'course-1', deletedAt: null });
    batches.assertScope.mockImplementation(() => {
      throw new Error('denied');
    });
    await expect(service.batchTutorInsights(staffPrincipal(), 'batch-1')).rejects.toThrow('denied');
    expect(prisma.batchMembership.findMany).not.toHaveBeenCalled();
  });
});
