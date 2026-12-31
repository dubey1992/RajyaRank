import type { Principal } from '@rajyarank/auth';
import { StudentSubscriptionsService } from './student-subscriptions.service';

/** A paid plan must start only when Razorpay confirms it, and the plan it
 *  replaces must stop charging. Two tables are kept in memory. */

const DAY = 86_400_000;
const student = { userId: 'u1', kind: 'STUDENT' } as unknown as Principal;
const other = { userId: 'u2', kind: 'STUDENT' } as unknown as Principal;
const PLANS: Record<string, { id: string; code: string; nameEn: string; priceMonthlyMinor: number; priceAnnualMinor: number | null; dailyTutorQuestionCap: number; trialDays: number | null; active: boolean }> = Object.fromEntries(
  [
    ['FREE', 0, 5, null],
    ['SUBJECT', 19900, 25, null],
    ['CLASS', 34900, 50, 7],
  ].map(([code, price, cap, trial]) => [code, { id: code, code, nameEn: code, priceMonthlyMinor: price, priceAnnualMinor: null, dailyTutorQuestionCap: cap, trialDays: trial, active: true }]),
) as never;

interface Sub { id: string; userId: string; planId: string; status: string; razorpaySubscriptionId: string | null; currentPeriodEnd: Date | null; billingCycle: string }
interface Checkout { id: string; userId: string; planId: string; billingCycle: string; razorpaySubscriptionId: string; startedAt: Date | null; trialEndsAt: Date | null; createdAt: Date }

function setup(initial?: Partial<Sub>) {
  let sub: Sub | null = initial ? { id: 's', userId: 'u1', planId: 'SUBJECT', status: 'ACTIVE', razorpaySubscriptionId: 'rz_old', currentPeriodEnd: new Date(Date.now() + 10 * DAY), billingCycle: 'MONTHLY', ...initial } : null;
  const checkouts: Checkout[] = [];
  const prisma = {
    studentSubscriptionPlan: { findUnique: async ({ where }: { where: { id: string } }) => PLANS[where.id] ?? null },
    user: { findUnique: async () => ({ razorpayCustomerId: null }) },
    entitlement: { findFirst: async () => null },
    studentPlanPurchase: { findFirst: async () => null },
    studentFamilyMember: { findFirst: async () => null },
    $queryRaw: async () => [],
    studentSubscription: {
      findUnique: async ({ where }: { where: Partial<Sub> }) => {
        const hit = sub && (where.userId ? sub.userId === where.userId : sub.razorpaySubscriptionId === where.razorpaySubscriptionId);
        return hit ? { ...sub!, plan: PLANS[sub!.planId] } : null;
      },
      update: async ({ data }: { data: Partial<Sub> }) => (sub = { ...sub!, ...data }),
      upsert: async ({ update, create }: { update: Partial<Sub>; create: Sub }) => (sub = sub ? { ...sub, ...update } : { ...create, id: 's' }),
    },
    studentPlanCheckout: {
      findUnique: async ({ where }: { where: { razorpaySubscriptionId: string } }) => checkouts.find((c) => c.razorpaySubscriptionId === where.razorpaySubscriptionId) ?? null,
      findFirst: async ({ where }: { where: { userId: string; planId: string; billingCycle: string } }) =>
        checkouts.find((c) => !c.startedAt && c.userId === where.userId && c.planId === where.planId && c.billingCycle === where.billingCycle) ?? null,
      create: async ({ data }: { data: Checkout }) => {
        const row = { ...data, id: `c${checkouts.length}`, startedAt: null, createdAt: new Date() };
        checkouts.push(row);
        return { ...row };
      },
      updateMany: async ({ where, data }: { where: { id: string }; data: Partial<Checkout> }) => {
        const row = checkouts.find((c) => c.id === where.id && !c.startedAt);
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      },
    },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  let n = 0;
  const razorpay = {
    configured: true,
    keyId: 'key',
    createSubscriptionPlan: jest.fn(async () => 'plan'),
    createSubscription: jest.fn(async () => ({ id: `rz_${++n}`, shortUrl: 'https://pay.example' })),
    cancelSubscription: jest.fn(async () => undefined),
    verifySubscriptionPaymentSignature: jest.fn((_s: string, _p: string, signature: string) => signature === 'good'),
  };
  const audit = { record: jest.fn() };
  const features = { isOn: async () => false };
  const service = new StudentSubscriptionsService(prisma as never, audit as never, razorpay as never, features as never, {} as never);
  jest.spyOn((service as unknown as { logger: { error: () => void } }).logger, 'error').mockImplementation(() => undefined);
  return {
    service, razorpay, audit,
    sub: () => sub,
    cap: () => service.getActiveDailyTutorCap('u1'),
    buy: (planId: string) => service.subscribe(student, { planId, billingCycle: 'MONTHLY' }),
    pay: (id: string, who = student, signature = 'good') => service.confirmPayment(who, { subscriptionId: id, razorpayPaymentId: 'p', razorpaySignature: signature }),
    event: (type: string, id: string, endInDays?: number) =>
      service.handleSubscriptionEvent(`subscription.${type}`, { subscription: { entity: { id, current_end: endInDays ? Math.floor((Date.now() + endInDays * DAY) / 1000) : null } } }),
  };
}
const daysLeft = (sub: Sub | null) => Math.round((sub!.currentPeriodEnd!.getTime() - Date.now()) / DAY);

describe('buying a self-learning plan', () => {
  it('an unpaid checkout gives nothing and shows no plan', async () => {
    const t = setup();
    await t.buy('CLASS');
    expect(await t.cap()).toBeUndefined();
    expect(await t.service.getMySubscription(student)).toBeNull();
  });

  it('an unpaid checkout leaves the paid plan alone', async () => {
    const t = setup({});
    await t.buy('CLASS');
    expect(t.sub()).toMatchObject({ planId: 'SUBJECT', status: 'ACTIVE', razorpaySubscriptionId: 'rz_old' });
    expect(await t.cap()).toBe(25);
    expect(t.razorpay.cancelSubscription).not.toHaveBeenCalled();
  });

  it('trying again reuses the same Razorpay subscription', async () => {
    const t = setup();
    expect((await t.buy('SUBJECT')).subscriptionId).toBe((await t.buy('SUBJECT')).subscriptionId);
    expect(t.razorpay.createSubscription).toHaveBeenCalledTimes(1);
  });

  it('payment starts the new plan, then stops the old one', async () => {
    const t = setup({ planId: 'FREE' });
    await t.buy('SUBJECT');
    await t.pay('rz_1');
    expect(t.sub()).toMatchObject({ planId: 'SUBJECT', status: 'ACTIVE', razorpaySubscriptionId: 'rz_1' });
    expect(t.razorpay.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(t.razorpay.cancelSubscription).toHaveBeenCalledWith('rz_old');
  });

  it('browser and webhook for one payment count once', async () => {
    const t = setup({ planId: 'FREE' });
    await t.buy('SUBJECT');
    await Promise.all([t.pay('rz_1'), t.event('charged', 'rz_1', 30)]);
    await t.event('charged', 'rz_1', 30);
    expect(daysLeft(t.sub())).toBeGreaterThanOrEqual(28);
    expect(daysLeft(t.sub())).toBeLessThanOrEqual(31);
    expect(t.razorpay.cancelSubscription).toHaveBeenCalledTimes(1);
  });

  it('a trial starts on approval, lasts 7 days, and then the charge makes it active', async () => {
    const t = setup();
    await t.buy('CLASS');
    await t.event('authenticated', 'rz_1');
    expect(t.sub()).toMatchObject({ status: 'TRIALING' });
    expect(daysLeft(t.sub())).toBe(7);
    expect(await t.cap()).toBe(50);
    await t.event('charged', 'rz_1', 37);
    expect(t.sub()).toMatchObject({ status: 'ACTIVE' });
    expect(daysLeft(t.sub())).toBe(37);
  });

  it('approval alone does not start a plan without a trial', async () => {
    const t = setup();
    await t.buy('SUBJECT');
    await t.event('authenticated', 'rz_1');
    expect(t.sub()).toBeNull();
  });

  it('refuses a bad signature and another student’s payment', async () => {
    const t = setup();
    await t.buy('SUBJECT');
    await expect(t.pay('rz_1', student, 'bad')).rejects.toMatchObject({ code: 'PAYMENT_SIGNATURE_INVALID' });
    await expect(t.pay('rz_1', other)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(t.sub()).toBeNull();
  });

  it('without Razorpay keys a paid plan can’t be started', async () => {
    const t = setup();
    t.razorpay.configured = false;
    await expect(t.buy('SUBJECT')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await t.cap()).toBeUndefined();
  });
});

describe('keeping and leaving a plan', () => {
  it('a renewal that arrives before the period ends is counted', async () => {
    const t = setup({ currentPeriodEnd: new Date(Date.now() + DAY / 24) });
    await t.event('charged', 'rz_old', 30);
    expect(daysLeft(t.sub())).toBe(30);
  });

  it('choosing Free, or cancelling, stops Razorpay', async () => {
    const free = setup({});
    await free.buy('FREE');
    expect(free.sub()).toMatchObject({ planId: 'FREE', razorpaySubscriptionId: null });
    expect(free.razorpay.cancelSubscription).toHaveBeenCalledWith('rz_old');
    const cancel = setup({});
    await cancel.service.cancelSubscription(student);
    expect(cancel.sub()!.status).toBe('CANCELED');
    expect(cancel.razorpay.cancelSubscription).toHaveBeenCalledWith('rz_old');
  });

  it('a failed cancel is tried three times, then left in the audit log for a person', async () => {
    const t = setup({});
    t.razorpay.cancelSubscription.mockRejectedValue(new Error('down'));
    await t.buy('FREE');
    expect(t.razorpay.cancelSubscription).toHaveBeenCalledTimes(3);
    expect(t.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'self_learning.razorpay_cancel_failed', result: 'FAILED' }));
  });

  it('a charge after cancelling does not bring the plan back', async () => {
    const t = setup({ status: 'CANCELED' });
    await t.event('charged', 'rz_old', 30);
    expect(t.sub()!.status).toBe('CANCELED');
    expect(t.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'self_learning.charged_after_end' }));
  });

  it('events about a replaced plan leave the new one alone', async () => {
    const t = setup({ planId: 'FREE' });
    await t.buy('SUBJECT');
    await t.pay('rz_1');
    await t.event('cancelled', 'rz_old');
    expect(t.sub()).toMatchObject({ status: 'ACTIVE', razorpaySubscriptionId: 'rz_1' });
  });
});

describe('rows saved before checkouts were separate', () => {
  const unpaid = { planId: 'CLASS', status: 'TRIALING', currentPeriodEnd: null };
  it('an unpaid one gives nothing, and doesn’t block buying', async () => {
    const t = setup(unpaid);
    expect(await t.cap()).toBeUndefined();
    await expect(t.buy('CLASS')).resolves.toMatchObject({ subscriptionId: 'rz_1' });
  });
  it.each(['webhook', 'browser'])('one paid during the release still starts: %s', async (how) => {
    const t = setup(unpaid);
    if (how === 'webhook') await t.event('charged', 'rz_old', 30);
    else await t.pay('rz_old');
    expect(await t.cap()).toBe(50);
  });
});
