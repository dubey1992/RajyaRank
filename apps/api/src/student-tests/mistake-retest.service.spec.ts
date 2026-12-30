import type { Principal } from '@rajyarank/auth';
import { MistakeRetestService } from './mistake-retest.service';

/**
 * AT-07/AU-04 — "mistake to mastery" re-test scheduling: due-date math and
 * the stage ladder, with `adaptive_mastery` off (the original
 * DAY_3 -> DAY_10 -> DONE progression, a regression guard) and on (AU-04's
 * graduated DAY_1 -> DAY_3 -> DAY_7 -> DAY_14 -> DAY_30 -> DONE ladder). The
 * "never without a yes" guarantee itself is enforced at the tool-registry
 * layer (advanceDue is only ever called from create_practice_quiz's own
 * execute() case, which the student's explicit ask already gates) — see
 * tool-registry.spec.ts's AT-07 block.
 */

function studentPrincipal(userId = 'student-1'): Principal {
  return { userId, kind: 'STUDENT', status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

function buildService(adaptiveMastery = false) {
  const prisma = {
    mistakeRetest: { findMany: jest.fn(), update: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), upsert: jest.fn() },
    concept: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
  };
  const features = { isOn: jest.fn().mockResolvedValue(adaptiveMastery) };
  const service = new MistakeRetestService(prisma as never, features as never);
  return { service, prisma, features };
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
      { id: 'r2', stage: 'DAY_30', mistakeType: 'GUESSING', conceptIds: ['c2'], nextDueAt: new Date('2026-12-21T00:00:00.000Z') },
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

describe('MistakeRetestService#advanceDue — adaptive_mastery off (legacy ladder, regression guard)', () => {
  it('advances a due DAY_3 row to DAY_10, due exactly 10 days after the ORIGINAL wrong answer (not +7 more days from now)', async () => {
    const { service, prisma } = buildService(false);
    const wrongAt = new Date('2026-12-01T00:00:00.000Z');
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r1', stage: 'DAY_3', wrongAt }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { stage: 'DAY_10', nextDueAt: new Date(wrongAt.getTime() + 10 * 86_400_000) },
    });
  });

  it('advances a due DAY_10 row to DONE, stamping resolvedAt', async () => {
    const { service, prisma } = buildService(false);
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r2', stage: 'DAY_10', wrongAt: new Date('2026-12-01T00:00:00.000Z') }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({ where: { id: 'r2' }, data: { stage: 'DONE', resolvedAt: expect.any(Date) } });
  });

  it('nothing due is a no-op — no transaction is opened', async () => {
    const { service, prisma } = buildService(false);
    prisma.mistakeRetest.findMany.mockResolvedValue([]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('a row sitting on an AU-04-only stage (e.g. adaptive_mastery was switched off after it advanced there) is left untouched, not force-resolved to DONE', async () => {
    const { service, prisma } = buildService(false);
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r4', stage: 'DAY_7', wrongAt: new Date('2026-12-01T00:00:00.000Z') }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('MistakeRetestService#advanceDue — adaptive_mastery on (AU-04 five-stage ladder)', () => {
  const wrongAt = new Date('2026-12-01T00:00:00.000Z');
  const gaps = { DAY_1: 1, DAY_3: 3, DAY_7: 7, DAY_14: 14, DAY_30: 30 };

  it.each([
    ['DAY_1', 'DAY_3'],
    ['DAY_3', 'DAY_7'],
    ['DAY_7', 'DAY_14'],
    ['DAY_14', 'DAY_30'],
  ] as const)('advances a due %s row to %s, anchored to the ORIGINAL wrong answer', async (stage, next) => {
    const { service, prisma } = buildService(true);
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r1', stage, wrongAt }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { stage: next, nextDueAt: new Date(wrongAt.getTime() + gaps[next] * 86_400_000) },
    });
  });

  it('advances a due DAY_30 row to DONE, stamping resolvedAt', async () => {
    const { service, prisma } = buildService(true);
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r2', stage: 'DAY_30', wrongAt }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({ where: { id: 'r2' }, data: { stage: 'DONE', resolvedAt: expect.any(Date) } });
  });

  it('a leftover deprecated DAY_10 row (from before the migration) is treated as DAY_30 and advances straight to DONE', async () => {
    const { service, prisma } = buildService(true);
    prisma.mistakeRetest.findMany.mockResolvedValue([{ id: 'r3', stage: 'DAY_10', wrongAt }]);
    await service.advanceDue(studentPrincipal());
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({ where: { id: 'r3' }, data: { stage: 'DONE', resolvedAt: expect.any(Date) } });
  });
});

describe('MistakeRetestService#topicChecked', () => {
  it('adaptive_mastery off: a wrong check resets to DAY_3 (legacy first stage)', async () => {
    const { service, prisma } = buildService(false);
    await service.topicChecked(studentPrincipal('s1'), 'session-1', false);
    expect(prisma.mistakeRetest.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { topicSessionId: 'session-1' },
        update: expect.objectContaining({ stage: 'DAY_3', nextDueAt: expect.any(Date) }),
      }),
    );
  });

  it('adaptive_mastery on: a wrong check resets to DAY_1 (AU-04 first stage)', async () => {
    const { service, prisma } = buildService(true);
    await service.topicChecked(studentPrincipal('s1'), 'session-1', false);
    expect(prisma.mistakeRetest.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { topicSessionId: 'session-1' },
        update: expect.objectContaining({ stage: 'DAY_1', nextDueAt: expect.any(Date) }),
      }),
    );
  });

  it('a passed check with no due row is a no-op', async () => {
    const { service, prisma } = buildService(true);
    prisma.mistakeRetest.findFirst.mockResolvedValue(null);
    await service.topicChecked(studentPrincipal('s1'), 'session-1', true);
    expect(prisma.mistakeRetest.update).not.toHaveBeenCalled();
  });

  it('a passed check whose due row sits on a stage the now-active ladder does not have is left untouched, not force-resolved to DONE', async () => {
    const { service, prisma } = buildService(false);
    prisma.mistakeRetest.findFirst.mockResolvedValue({ id: 'r1', stage: 'DAY_7', wrongAt: new Date('2026-12-01T00:00:00.000Z') });
    await service.topicChecked(studentPrincipal('s1'), 'session-1', true);
    expect(prisma.mistakeRetest.update).not.toHaveBeenCalled();
  });

  it('a passed check with a due row advances it per the active ladder', async () => {
    const { service, prisma } = buildService(true);
    const wrongAt = new Date('2026-12-01T00:00:00.000Z');
    prisma.mistakeRetest.findFirst.mockResolvedValue({ id: 'r1', stage: 'DAY_1', wrongAt });
    await service.topicChecked(studentPrincipal('s1'), 'session-1', true);
    expect(prisma.mistakeRetest.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { stage: 'DAY_3', nextDueAt: new Date(wrongAt.getTime() + 3 * 86_400_000) },
    });
  });
});

describe('MistakeRetestService#masteryLevel', () => {
  it('a topic never gotten wrong (no row) is fully mastered: level 5, hasRow false', async () => {
    const { service, prisma } = buildService();
    prisma.mistakeRetest.findUnique.mockResolvedValue(null);
    expect(await service.masteryLevel('session-1')).toEqual({ level: 5, hasRow: false });
  });

  it.each([
    ['DAY_1', 0],
    ['DAY_3', 1],
    ['DAY_7', 2],
    ['DAY_14', 3],
    ['DAY_30', 4],
    ['DAY_10', 4],
    ['DONE', 5],
  ] as const)('stage %s maps to mastery level %i', async (stage, level) => {
    const { service, prisma } = buildService();
    prisma.mistakeRetest.findUnique.mockResolvedValue({ stage });
    expect(await service.masteryLevel('session-1')).toEqual({ level, hasRow: true });
  });
});
