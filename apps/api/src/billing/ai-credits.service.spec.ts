import { AiCreditsService } from './ai-credits.service';

/**
 * Standing regression test for the AI-credits ledger's hard-cap guarantee
 * (Phase 11) — debitOneForTurn must never let a turn through once the
 * ledger is paused or exhausted, and the decrement must be the one atomic
 * statement that makes that safe under concurrent callers (see the
 * service's own doc comment on why this isn't a separate read-then-write).
 */

const TEACHER = { userId: 'teacher-1', roleKeys: ['TEACHER' as const] };

function buildService(ledgerState: { balance: number; assistantPaused: boolean }) {
  const ledgerRow = {
    id: 'ledger-1',
    orgId: 'org-1',
    balance: ledgerState.balance,
    assistantPaused: ledgerState.assistantPaused,
    autoTopUpEnabled: false,
    autoTopUpPackProductId: null,
    studentDailyTutorLimit: 10,
  };
  const prisma = {
    orgAiCreditLedger: {
      findUnique: jest.fn().mockResolvedValue(ledgerRow),
      create: jest.fn(),
      // Mirrors Postgres: the WHERE clause's balance >= 1 only matches (and
      // only then does the decrement happen) while ledgerState.balance is
      // still positive — same conditional-update semantics as the real
      // `UPDATE ... WHERE balance >= 1` the service issues.
      updateMany: jest.fn().mockImplementation(async ({ where }: { where: { balance?: { gte: number } } }) => {
        const requiredAtLeast = where.balance?.gte ?? 0;
        if (ledgerRow.assistantPaused || ledgerRow.balance < requiredAtLeast) return { count: 0 };
        ledgerRow.balance -= 1;
        return { count: 1 };
      }),
      update: jest.fn(),
    },
    aiCreditTransaction: {
      create: jest.fn().mockResolvedValue({ id: 'tx-1' }),
      findFirst: jest.fn(),
    },
    batchMembership: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
  };
  const audit = { record: jest.fn() };
  const limits = { within: jest.fn((_org: string, _ledger: string, _who: object, take: (db: unknown) => unknown) => take(prisma)) };
  const service = new AiCreditsService(prisma as never, audit as never, limits as never);
  return { service, ledgerRow, prisma };
}

describe('AiCreditsService.debitOneForTurn — Phase 11 hard-cap guarantee', () => {
  it('denies with reason "paused" when the ledger is paused, before touching balance', async () => {
    const { service, prisma } = buildService({ balance: 100, assistantPaused: true });
    const result = await service.debitOneForTurn('org-1', TEACHER, 'chat-1');
    expect(result).toEqual({ ok: false, reason: 'paused' });
    expect(prisma.orgAiCreditLedger.updateMany).not.toHaveBeenCalled();
  });

  it('denies with reason "exhausted" at zero balance', async () => {
    const { service } = buildService({ balance: 0, assistantPaused: false });
    const result = await service.debitOneForTurn('org-1', TEACHER, 'chat-1');
    expect(result).toEqual({ ok: false, reason: 'exhausted' });
  });

  it('succeeds and decrements by exactly 1 when balance is positive', async () => {
    const { service, ledgerRow } = buildService({ balance: 2, assistantPaused: false });
    const first = await service.debitOneForTurn('org-1', TEACHER, 'chat-1');
    expect(first.ok).toBe(true);
    expect(ledgerRow.balance).toBe(1);
    const second = await service.debitOneForTurn('org-1', TEACHER, 'chat-1');
    expect(second.ok).toBe(true);
    expect(ledgerRow.balance).toBe(0);
    const third = await service.debitOneForTurn('org-1', TEACHER, 'chat-1');
    expect(third).toEqual({ ok: false, reason: 'exhausted' });
  });

  it('a successful debit creates exactly one DEBIT transaction, not a CREDIT', async () => {
    const { service, prisma } = buildService({ balance: 1, assistantPaused: false });
    await service.debitOneForTurn('org-1', TEACHER, 'chat-1');
    expect(prisma.aiCreditTransaction.create).toHaveBeenCalledTimes(1);
    expect(prisma.aiCreditTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'DEBIT', amount: 1, reason: 'staff_assistant_turn' }) }),
    );
  });

  it('exactly one of several concurrent debits against a balance of 1 succeeds', async () => {
    const { service } = buildService({ balance: 1, assistantPaused: false });
    const results = await Promise.all(Array.from({ length: 5 }, () => service.debitOneForTurn('org-1', TEACHER, 'chat-1')));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });
});

describe('AiCreditsService.debitOneForStudentTurn — AT-02', () => {
  it('denies with reason "paused" without touching balance', async () => {
    const { service, prisma } = buildService({ balance: 100, assistantPaused: true });
    const result = await service.debitOneForStudentTurn('org-1', 'student-1', 'chat-1');
    expect(result).toEqual({ ok: false, reason: 'paused' });
    expect(prisma.orgAiCreditLedger.updateMany).not.toHaveBeenCalled();
  });

  it('denies with reason "exhausted" at zero balance', async () => {
    const { service } = buildService({ balance: 0, assistantPaused: false });
    const result = await service.debitOneForStudentTurn('org-1', 'student-1', 'chat-1');
    expect(result).toEqual({ ok: false, reason: 'exhausted' });
  });

  it('tags the transaction with the student\'s own active batch and a student_tutor_turn reason', async () => {
    const { service, prisma } = buildService({ balance: 5, assistantPaused: false });
    prisma.batchMembership.findFirst.mockResolvedValue({ batchId: 'batch-9' });
    const result = await service.debitOneForStudentTurn('org-1', 'student-1', 'chat-1');
    expect(result.ok).toBe(true);
    expect(prisma.aiCreditTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'DEBIT', amount: 1, reason: 'student_tutor_turn', action: 'student_tutor', batchId: 'batch-9' }) }),
    );
  });

  it('leaves batchId null when the student has no active batch membership', async () => {
    const { service, prisma } = buildService({ balance: 5, assistantPaused: false });
    const result = await service.debitOneForStudentTurn('org-1', 'student-1', 'chat-1');
    expect(result.ok).toBe(true);
    expect(prisma.aiCreditTransaction.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ batchId: null }) }));
  });

  it('exactly one of several concurrent student debits against a balance of 1 succeeds', async () => {
    const { service } = buildService({ balance: 1, assistantPaused: false });
    const results = await Promise.all(Array.from({ length: 5 }, () => service.debitOneForStudentTurn('org-1', 'student-1', 'chat-1')));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });
});

describe('who spent the credit — CL-01', () => {
  const saved = (prisma: ReturnType<typeof buildService>['prisma']) => prisma.aiCreditTransaction.create.mock.calls[0]![0].data;

  it.each([
    [['TEACHER'], 'TEACHER'],
    [['TEACHER', 'ACADEMIC_HEAD'], 'ACADEMIC_HEAD'],
    [['QUESTION_SETTER'], 'OTHER_STAFF'],
  ])('a staff turn by %j is saved as %s', async (roleKeys, role) => {
    const { service, prisma } = buildService({ balance: 1, assistantPaused: false });
    await service.debitOneForTurn('org-1', { userId: 'staff-1', roleKeys: roleKeys as never }, 'chat-1');
    expect(saved(prisma)).toMatchObject({ kind: 'DEBIT', userId: 'staff-1', role, chatId: 'chat-1' });
  });

  it('a student turn is saved with the student', async () => {
    const { service, prisma } = buildService({ balance: 1, assistantPaused: false });
    await service.debitOneForStudentTurn('org-1', 'student-1', 'chat-1');
    expect(saved(prisma)).toMatchObject({ kind: 'DEBIT', userId: 'student-1', role: 'STUDENT', chatId: 'chat-1' });
  });
});
