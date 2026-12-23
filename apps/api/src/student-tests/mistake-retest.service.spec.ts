import type { Principal } from '@rajyarank/auth';
import { MistakeRetestService } from './mistake-retest.service';

/**
 * AT-07 — "mistake to mastery" re-test scheduling: due-date math and the
 * DAY_3 -> DAY_10 -> DONE progression. The "never without a yes" guarantee
 * itself is enforced at the tool-registry layer (advanceDue is only ever
 * called from create_practice_quiz's own execute() case, which the student's
 * explicit ask already gates) — see tool-registry.spec.ts's AT-07 block.
 */

function studentPrincipal(userId = 'student-1'): Principal {
  return { userId, kind: 'STUDENT', status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

function buildService() {
  const prisma = {
    mistakeRetest: { findMany: jest.fn(), update: jest.fn() },
    concept: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
  };
  const service = new MistakeRetestService(prisma as never);
  return { service, prisma };
}

describe('MistakeRetestService#dueForStudent', () => {
  it('only reads rows that are not DONE and whose nextDueAt has already passed, scoped to the caller', async () => {
    const { service, prisma } = buildService();
    prisma.mistakeRetest.findMany.mockResolvedValue([]);
    const principal = studentPrincipal('student-9');
    await service.dueForStudent(principal);
    expect(prisma.mistakeRetest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ studentId: 'student-9', stage: { not: 'DONE' }, nextDueAt: { lte: expect.any(Date) } }) }),
    );
  });

  it('resolves concept names for every due row, deduped across rows', async () => {
    const { service, prisma } = buildService();
    prisma.mistakeRetest.findMany.mockResolvedValue([
      { id: 'r1', stage: 'DAY_3', mistakeType: 'CONCEPT_GAP', conceptIds: ['c1', 'c2'], nextDueAt: new Date('2026-12-20T00:00:00.000Z') },
      { id: 'r2', stage: 'DAY_10', mistakeType: 'GUESSING', conceptIds: ['c2'], nextDueAt: new Date('2026-12-21T00:00:00.000Z') },
    ]);
    prisma.concept.findMany.mockResolvedValue([
      { id: 'c1', nameHi: 'एक', nameEn: 'Concept One' },
      { id: 'c2', nameHi: 'दो', nameEn: 'Concept Two' },
    ]);
    const result = await service.dueForStudent(studentPrincipal());
    expect(prisma.concept.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ['c1', 'c2'] } } }));
    expect(result[0]!.conceptNames).toEqual([
      { id: 'c1', nameHi: 'एक', nameEn: 'Concept One' },
      { id: 'c2', nameHi: 'दो', nameEn: 'Concept Two' },
    ]);
    expect(result[1]!.conceptNames).toEqual([{ id: 'c2', nameHi: 'दो', nameEn: 'Concept Two' }]);
  });

  it('an empty due list skips the concept lookup entirely', async () => {
    const { service, prisma } = buildService();
    prisma.mistakeRetest.findMany.mockResolvedValue([]);
    const result = await service.dueForStudent(studentPrincipal());
    expect(result).toEqual([]);
    expect(prisma.concept.findMany).not.toHaveBeenCalled();
  });
});

describe('MistakeRetestService#advanceDue', () => {
  it('advances a due DAY_3 row to DAY_10, due exactly 10 days after the ORIGINAL wrong answer (not +7 more days from now)', async () => {
    const { service, prisma } = buildService();
    const wrongAt = new Date('2026-12-01T00:00:00.000Z');
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r1', stage: 'DAY_3', wrongAt }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { stage: 'DAY_10', nextDueAt: new Date(wrongAt.getTime() + 10 * 86_400_000) },
    });
  });

  it('advances a due DAY_10 row to DONE, stamping resolvedAt', async () => {
    const { service, prisma } = buildService();
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r2', stage: 'DAY_10', wrongAt: new Date('2026-12-01T00:00:00.000Z') }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({ where: { id: 'r2' }, data: { stage: 'DONE', resolvedAt: expect.any(Date) } });
  });

  it('nothing due is a no-op — no transaction is opened', async () => {
    const { service, prisma } = buildService();
    prisma.mistakeRetest.findMany.mockResolvedValue([]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
