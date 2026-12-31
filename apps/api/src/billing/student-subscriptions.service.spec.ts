import { StudentSubscriptionsService } from './student-subscriptions.service';

/**
 * AT-03 — getActiveDailyTutorCap takes the higher of an active self-learning
 * plan's own cap and a flat 50/day cap from a live exam Plus or Pro
 * entitlement. undefined (neither source active) tells the caller to fall
 * back to the Free-tier default; null (either source) is unlimited and wins
 * outright.
 */

function buildService(overrides: {
  sub?: { status: string; currentPeriodEnd: Date | null; plan: { dailyTutorQuestionCap: number | null } } | null;
  hasPlusOrPro?: boolean;
}) {
  const prisma = {
    studentSubscription: { findUnique: jest.fn().mockResolvedValue(overrides.sub === undefined ? null : overrides.sub) },
    studentPlanPurchase: { findFirst: async () => null },
    studentFamilyMember: { findFirst: async () => null },
    entitlement: { findFirst: jest.fn().mockResolvedValue(overrides.hasPlusOrPro ? { id: 'ent-1' } : null) },
  };
  const audit = { record: jest.fn() };
  const razorpay = {};
  const service = new StudentSubscriptionsService(prisma as never, audit as never, razorpay as never, { isOn: async () => false } as never, {} as never);
  return { service, prisma };
}

describe('StudentSubscriptionsService.getActiveDailyTutorCap — AT-03', () => {
  it('none: no self-learning plan, no Plus/Pro — undefined, falls back to Free default', async () => {
    const { service } = buildService({ sub: null, hasPlusOrPro: false });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBeUndefined();
  });

  it('Plus only: no self-learning plan, an active Plus entitlement — the flat 50/day cap', async () => {
    const { service } = buildService({ sub: null, hasPlusOrPro: true });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBe(50);
  });

  it('plan only: an active self-learning plan with its own cap, no Plus/Pro — the plan cap', async () => {
    const { service } = buildService({
      sub: { status: 'ACTIVE', currentPeriodEnd: null, plan: { dailyTutorQuestionCap: 20 } },
      hasPlusOrPro: false,
    });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBe(20);
  });

  it('both: an active plan with a lower cap than Plus/Pro — the higher of the two wins', async () => {
    const { service } = buildService({
      sub: { status: 'ACTIVE', currentPeriodEnd: null, plan: { dailyTutorQuestionCap: 20 } },
      hasPlusOrPro: true,
    });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBe(50);
  });

  it('both, plan cap higher than the flat Plus/Pro cap — the plan cap wins', async () => {
    const { service } = buildService({
      sub: { status: 'ACTIVE', currentPeriodEnd: null, plan: { dailyTutorQuestionCap: 80 } },
      hasPlusOrPro: true,
    });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBe(80);
  });

  it("an active plan's own unlimited cap (null) wins outright over Plus/Pro's flat cap", async () => {
    const { service } = buildService({
      sub: { status: 'ACTIVE', currentPeriodEnd: null, plan: { dailyTutorQuestionCap: null } },
      hasPlusOrPro: true,
    });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBeNull();
  });

  it('expired: a self-learning plan whose currentPeriodEnd has passed is ignored, falls back to Plus/Pro', async () => {
    const { service } = buildService({
      sub: { status: 'ACTIVE', currentPeriodEnd: new Date('2000-01-01'), plan: { dailyTutorQuestionCap: 20 } },
      hasPlusOrPro: true,
    });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBe(50);
  });

  it('expired on both sides: an expired plan and no Plus/Pro — undefined, falls back to Free default', async () => {
    const { service } = buildService({
      sub: { status: 'ACTIVE', currentPeriodEnd: new Date('2000-01-01'), plan: { dailyTutorQuestionCap: 20 } },
      hasPlusOrPro: false,
    });
    await expect(service.getActiveDailyTutorCap('u1')).resolves.toBeUndefined();
  });
});
