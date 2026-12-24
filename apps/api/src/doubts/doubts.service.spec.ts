import type { Principal } from '@rajyarank/auth';
import { DoubtsService } from './doubts.service';

/**
 * AT-04 — a RajyaRank-experts queue for independent students' doubts.
 *
 * 1. Routing (create): independent (no lesson) stays orgId null; a lesson
 *    from the student's own institute's course routes there; a lesson from
 *    an institute the student merely bought a course from (never joined)
 *    still routes to THAT institute, not the student's own org or null.
 * 2. Permission isolation: Super Admin sees everything; an institute's own
 *    staff see only their own institute's doubts; a platform "expert" staff
 *    member (orgId null, not Super Admin) sees ONLY independent doubts —
 *    this is the fix: before AT-04, such a staffer saw every institute's
 *    doubts bundled in with independent ones (no filter applied at all).
 * 3. An in-memory, multi-step "e2e" proxy for tutor-chat → expert reply →
 *    student's doubts list — create() → reply() → listMine(), the same
 *    sequence send_to_teacher/staff reply/the student's own doubts page
 *    exercise, just without a live model call.
 */

function studentPrincipal(userId: string, orgId: string | null = null): Principal {
  return { userId, kind: 'STUDENT', orgId: orgId ?? undefined, status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

function staffPrincipal(userId: string, opts: { orgId?: string; isSuperAdmin?: boolean } = {}): Principal {
  return { userId, kind: 'STAFF', orgId: opts.orgId, status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: opts.isSuperAdmin ?? false } as unknown as Principal;
}

/** Minimal in-memory Doubt/DoubtReply store behind the same Prisma calls
 *  DoubtsService actually makes — enough for the multi-step reply flow,
 *  without a real database. */
function buildFakePrisma() {
  const doubts: Record<string, { id: string; studentId: string; orgId: string | null; subjectId: string | null; lessonId: string | null; questionVersionId: string | null; testVersionId: string | null; bodyText: string; imageAssetId: string | null; status: string; assignedToUserId: string | null; createdAt: Date; updatedAt: Date; resolvedAt: Date | null }> = {};
  const replies: Record<string, { id: string; doubtId: string; authorUserId: string; bodyText: string; imageAssetId: string | null; videoAssetId: string | null; lessonRefId: string | null; createdAt: Date }> = {};
  let seq = 0;

  const repliesFor = (doubtId: string) => Object.values(replies).filter((r) => r.doubtId === doubtId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const withReplies = (d: (typeof doubts)[string]) => ({ ...d, replies: repliesFor(d.id) });

  const prisma = {
    doubt: {
      create: jest.fn(async ({ data }: { data: Partial<(typeof doubts)[string]> }) => {
        const id = `doubt-${++seq}`;
        const now = new Date();
        doubts[id] = { id, status: 'OPEN', assignedToUserId: null, resolvedAt: null, createdAt: now, updatedAt: now, subjectId: null, lessonId: null, questionVersionId: null, testVersionId: null, imageAssetId: null, orgId: null, studentId: '', bodyText: '', ...data } as (typeof doubts)[string];
        return doubts[id];
      }),
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        return Object.values(doubts).find((d) => Object.entries(where).every(([k, v]) => (d as Record<string, unknown>)[k] === v)) ?? null;
      }),
      findMany: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
        return Object.values(doubts)
          .filter((d) => {
            if (where.orgId !== undefined && d.orgId !== where.orgId) return false;
            if (where.studentId !== undefined && d.studentId !== where.studentId) return false;
            const statusIn = (where.status as { in?: string[] } | undefined)?.in;
            if (statusIn && !statusIn.includes(d.status)) return false;
            return true;
          })
          .map(withReplies);
      }),
      findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => withReplies(doubts[where.id]!)),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<(typeof doubts)[string]> }) => {
        doubts[where.id] = { ...doubts[where.id]!, ...data };
        return doubts[where.id];
      }),
    },
    doubtReply: {
      create: jest.fn(async ({ data }: { data: Partial<(typeof replies)[string]> }) => {
        const id = `reply-${++seq}`;
        replies[id] = { id, createdAt: new Date(), imageAssetId: null, videoAssetId: null, lessonRefId: null, doubtId: '', authorUserId: '', bodyText: '', ...data } as (typeof replies)[string];
        return replies[id];
      }),
    },
    lesson: { findUnique: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return prisma;
}

function buildService(prisma = buildFakePrisma()) {
  const audit = { record: jest.fn() };
  const notifications = { emit: jest.fn() };
  const entitlements = { hasCourseAccess: jest.fn().mockResolvedValue(false) };
  const service = new DoubtsService(prisma as never, audit as never, notifications as never, entitlements as never, { isOn: jest.fn().mockResolvedValue(true), assertOn: jest.fn(), pausedFor: jest.fn().mockResolvedValue([]) } as never);
  return { service, prisma, audit, notifications, entitlements };
}

describe('DoubtsService.create — AT-04 routing', () => {
  it('independent student, no lesson: orgId stays null (the RajyaRank-experts queue)', async () => {
    const { service } = buildService();
    const result = await service.create(studentPrincipal('s1', null), { bodyText: 'help me' });
    expect(result.orgId).toBeNull();
  });

  it("institute member asking about their own institute's lesson: routes to that institute", async () => {
    const { service, prisma, entitlements } = buildService();
    prisma.lesson.findUnique.mockResolvedValue({ topic: { chapter: { subject: { courseId: 'course-1', course: { orgId: 'org-1' } } } } });
    entitlements.hasCourseAccess.mockResolvedValue(true);
    const result = await service.create(studentPrincipal('s1', 'org-1'), { bodyText: 'help', lessonId: 'lesson-1' });
    expect(result.orgId).toBe('org-1');
  });

  it("a purchased-but-not-joined institute's course: routes to THAT institute, not the student's own org or null", async () => {
    const { service, prisma, entitlements } = buildService();
    prisma.lesson.findUnique.mockResolvedValue({ topic: { chapter: { subject: { courseId: 'course-2', course: { orgId: 'org-2' } } } } });
    entitlements.hasCourseAccess.mockResolvedValue(true);
    const result = await service.create(studentPrincipal('s1', null), { bodyText: 'help', lessonId: 'lesson-2' });
    expect(result.orgId).toBe('org-2');
  });

  it('a lessonId the student has no access to: falls back to the student\'s own org, never trusts the lessonId blindly', async () => {
    const { service, prisma, entitlements } = buildService();
    prisma.lesson.findUnique.mockResolvedValue({ topic: { chapter: { subject: { courseId: 'course-3', course: { orgId: 'org-3' } } } } });
    entitlements.hasCourseAccess.mockResolvedValue(false);
    const result = await service.create(studentPrincipal('s1', 'org-1'), { bodyText: 'help', lessonId: 'lesson-3' });
    expect(result.orgId).toBe('org-1');
  });
});

describe('DoubtsService staff queue/action scoping — AT-04 permission isolation', () => {
  it("Super Admin sees every institute's doubts and independent ones", async () => {
    const { service } = buildService();
    const independent = await service.create(studentPrincipal('s1', null), { bodyText: 'indep' });
    const institute = await service.create(studentPrincipal('s2', 'org-1'), { bodyText: 'institute doubt' });
    const queue = await service.staffQueue(staffPrincipal('admin', { isSuperAdmin: true }));
    expect(queue.map((d) => d.id)).toEqual(expect.arrayContaining([independent.id, institute.id]));
  });

  it("an institute's own staff see only their own institute's doubts, never independent ones", async () => {
    const { service } = buildService();
    await service.create(studentPrincipal('s1', null), { bodyText: 'indep' });
    const ownOrgDoubt = await service.create(studentPrincipal('s2', 'org-1'), { bodyText: 'own org' });
    const queue = await service.staffQueue(staffPrincipal('head-1', { orgId: 'org-1' }));
    expect(queue.map((d) => d.id)).toEqual([ownOrgDoubt.id]);
  });

  it('a platform "expert" staffer (orgId null, not Super Admin) sees ONLY independent doubts — never an institute\'s', async () => {
    const { service } = buildService();
    const independent = await service.create(studentPrincipal('s1', null), { bodyText: 'indep' });
    await service.create(studentPrincipal('s2', 'org-1'), { bodyText: 'institute doubt' });
    const queue = await service.staffQueue(staffPrincipal('expert-1'));
    expect(queue.map((d) => d.id)).toEqual([independent.id]);
  });

  it("a platform expert can't reply to an institute's doubt even by its id (not just hidden from the queue)", async () => {
    const { service } = buildService();
    const institute = await service.create(studentPrincipal('s2', 'org-1'), { bodyText: 'institute doubt' });
    await expect(service.reply(staffPrincipal('expert-1'), institute.id, { bodyText: 'nope' })).rejects.toThrow('Doubt not found');
  });

  it("an institute's own staff can't reply to another institute's doubt by its id", async () => {
    const { service } = buildService();
    const otherOrgDoubt = await service.create(studentPrincipal('s3', 'org-2'), { bodyText: 'other org doubt' });
    await expect(service.reply(staffPrincipal('head-1', { orgId: 'org-1' }), otherOrgDoubt.id, { bodyText: 'nope' })).rejects.toThrow('Doubt not found');
  });
});

describe('DoubtsService — tutor chat to expert reply to the student\'s doubts list (e2e proxy)', () => {
  it('an independent student\'s doubt is answered by a platform expert and shows up ANSWERED in the student\'s own list', async () => {
    const prisma = buildFakePrisma();
    const { service } = buildService(prisma);
    const student = studentPrincipal('s1', null);

    const created = await service.create(student, { bodyText: 'What is the capital of Bihar?' });
    expect(created.status).toBe('OPEN');
    expect(created.orgId).toBeNull();

    const expert = staffPrincipal('expert-1');
    const inQueue = await service.staffQueue(expert);
    expect(inQueue.map((d) => d.id)).toContain(created.id);

    await service.reply(expert, created.id, { bodyText: 'Patna.' });

    const mine = await service.listMine(student);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.status).toBe('ANSWERED');
    expect(mine[0]!.replies.map((r) => r.bodyText)).toEqual(['Patna.']);
  });
});
