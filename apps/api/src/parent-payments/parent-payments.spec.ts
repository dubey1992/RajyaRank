/** SS-02: a student under 18 can't pay, and the parent's link works once. */
import { AppError } from '../common/errors/app-error';
import { sha256 } from '../common/crypto.util';
import { parentPaymentEmail } from '../notifications/email-templates/payments';
import { PaymentMethodsService } from '../payment-methods/payment-methods.service';
import { PaymentsService, parentLinkKey } from '../payments/payments.service';
import { StudentSubscriptionsService } from '../billing/student-subscriptions.service';
import { firstNameOf } from '../student/parent-consent.util';
import { ParentPaymentsService } from './parent-payments.service';

const DAY = 86_400_000;
const CHILD = { isMinor: true, dateOfBirth: new Date(Date.now() - 12 * 365.25 * DAY) };
const ADULT = { isMinor: false, dateOfBirth: new Date('1995-01-01') };
const me = { kind: 'STUDENT', userId: 'u1' } as never;
type Row = Record<string, any>;

function setup(opts: { on?: boolean; profile?: Row | null; consent?: Row; locale?: string; product?: Row; trialDays?: number | null } = {}) {
  const consent: Row = { parentEmail: 'mum@example.com', verifiedBy: 'EMAIL', otpVerifiedAt: new Date(), revokedAt: null, ...opts.consent };
  const profile = opts.profile === undefined ? CHILD : opts.profile;
  const user: Row = { id: 'u1', displayName: 'Asha Rani', locale: opts.locale ?? 'en', orgId: null, status: 'ACTIVE', deletedAt: null, email: null, phone: null, razorpayCustomerId: null };
  const product: Row = { id: 'p1', kind: 'COURSE', active: true, orgId: null, audience: 'PUBLIC', accessType: 'PAID', titleHi: 'कोर्स', titleEn: 'Course', priceMinor: 49900, currency: 'INR', courseId: 'c1', validityDays: 90, ...opts.product };
  const plan: Row = { id: 'pl1', code: 'CLASS', active: true, nameHi: 'कक्षा', nameEn: 'Class', priceMonthlyMinor: 19900, priceAnnualMinor: 199900, trialDays: opts.trialDays ?? null };
  const coupon: Row = { id: 'k1', code: 'ALLFREE', active: true, type: 'PERCENT', value: 100, courseId: null, maxRedemptions: null, redeemedCount: 0, perUserLimit: 1 };
  const links: Row[] = [], orders: Row[] = [], checkouts: Row[] = [], payments: Row[] = [];
  let sub: Row | null = null;
  const expand = (l: Row) => ({
    ...l,
    product: l.productId ? product : null,
    plan: l.planId ? plan : null,
    checkouts: checkouts.filter((c) => c.parentLinkId === l.id && c.startedAt),
    purchases: [],
    user: { ...user, studentProfile: { parentConsent: consent } },
  });
  const prisma: Row = {
    user: { findUnique: async () => ({ ...user, studentProfile: profile && { ...profile, parentConsent: consent } }), findUniqueOrThrow: async () => ({ ...user, studentProfile: { parentConsent: consent } }), update: async () => user },
    studentProfile: { findUnique: async () => profile && { ...profile, user } },
    product: { findFirst: async () => (product.active ? product : null) },
    entitlement: { findFirst: async () => null },
    coupon: { findUnique: async () => coupon, findUniqueOrThrow: async () => coupon, update: async () => void coupon.redeemedCount++ },
    savedPaymentMethod: { count: async () => 0 },
    order: {
      findUnique: async ({ where }: Row) => { const o = orders.find((x) => (where.idempotencyKey ? x.idempotencyKey === where.idempotencyKey : x.id === where.id)); return o ? { ...o, product } : null; },
      findUniqueOrThrow: async ({ where }: Row) => orders.find((x) => x.id === where.id),
      findFirst: async ({ where }: Row) => { const o = orders.find((x) => x.id === where.id && x.userId === where.userId); return o ? { ...o, product, payments } : null; },
      findMany: async () => orders,
      count: async () => 0,
      create: async ({ data }: Row) => { const o = { id: `o${orders.length}`, providerOrderId: null, ...data }; orders.push(o); return { ...o }; },
      updateMany: async ({ where, data }: Row) => { const o = orders.find((x) => x.id === where.id && x.providerOrderId === null); if (o) Object.assign(o, data); return { count: o ? 1 : 0 }; },
      update: async ({ where, data }: Row) => ({ ...Object.assign(orders.find((x) => x.id === where.id)!, data), product, payments }),
    },
    payment: { create: async ({ data }: Row) => (payments.push({ id: 'pay', ...data }), data), update: async () => ({}) },
    parentPaymentLink: {
      count: async () => links.length,
      findUnique: async ({ where }: Row) => { const l = links.find((x) => x.tokenHash === where.tokenHash); return l ? expand(l) : null; },
      findMany: async () => links.filter((l) => !l.cancelledAt).map(expand),
      updateMany: async ({ where, data }: Row) => links.filter((l) => l.productId === (where.productId ?? null) && l.planId === (where.planId ?? null) && !l.cancelledAt).forEach((l) => Object.assign(l, data)),
      create: async ({ data }: Row) => { const l = { id: `l${links.length}`, productId: null, planId: null, billingCycle: null, couponCode: null, accessCode: null, cancelledAt: null, ...data }; links.push(l); return expand(l); },
    },
    studentSubscriptionPlan: { findUnique: async () => plan },
    studentSubscription: { findUnique: async () => sub && { ...sub, plan }, upsert: async ({ create }: Row) => (sub = { id: 's', ...create }) },
    studentFamilyMember: { findFirst: async () => null },
    studentPlanCheckout: {
      findFirst: async ({ where }: Row) => checkouts.find((c) => (where.razorpaySubscriptionId ? c.razorpaySubscriptionId === where.razorpaySubscriptionId : !c.startedAt) && c.parentLinkId === where.parentLinkId) ?? null,
      findUnique: async ({ where }: Row) => checkouts.find((c) => c.razorpaySubscriptionId === where.razorpaySubscriptionId) ?? null,
      create: async ({ data }: Row) => { const c = { id: `c${checkouts.length}`, startedAt: null, ...data }; checkouts.push(c); return c; },
      updateMany: async ({ where, data }: Row) => { const c = checkouts.find((x) => x.id === where.id && !x.startedAt); if (c) Object.assign(c, data); return { count: c ? 1 : 0 }; },
    },
    $queryRaw: async () => orders.slice(-1),
    // Undoes the coupon like a real rollback would.
    $transaction: async (arg: any) => {
      if (Array.isArray(arg)) return Promise.all(arg);
      const before = coupon.redeemedCount;
      try { return await arg(prisma); } catch (e) { coupon.redeemedCount = before; throw e; }
    },
  };
  let n = 0;
  const razorpay = {
    configured: true, keyId: 'key',
    createOrder: jest.fn(async () => `order_${++n}`),
    createCustomer: jest.fn(async () => 'cust'),
    createSubscriptionPlan: jest.fn(async () => 'plan'),
    createSubscription: jest.fn(async () => ({ id: `sub_${++n}`, shortUrl: 'x' })),
    cancelSubscription: jest.fn(),
    verifyPaymentSignature: (_o: string, _p: string, s: string) => s === 'good',
    verifySubscriptionPaymentSignature: (_o: string, _p: string, s: string) => s === 'good',
  };
  const audit = { record: jest.fn() };
  const meta = { send: jest.fn() };
  const features = { isOn: async (k: string) => (k === 'parent_pays' ? (opts.on ?? true) : k !== 'one_student_plan'), assertOn: async () => undefined };
  const entitlements = { grantFromOrder: jest.fn(), hasAnyActiveSubscription: async () => true };
  const notifier = { sendEmail: jest.fn() };
  const args = [prisma, audit, razorpay] as never[];
  const plans = new (StudentSubscriptionsService as any)(...args, features) as StudentSubscriptionsService;
  const cards = new (PaymentMethodsService as any)(...args, features) as PaymentMethodsService;
  const pay = new PaymentsService(prisma as never, audit as never, razorpay as never, entitlements as never, { emit: jest.fn() } as never, {} as never, plans, {} as never, { createTransferForOrder: jest.fn() } as never, cards, meta as never, features as never, { paid: jest.fn(), refunded: jest.fn() } as never);
  const service = new ParentPaymentsService(prisma as never, pay, plans, {} as never, notifier as never, { emit: jest.fn() } as never, audit as never, features as never, { WEB_PUBLIC_URL: 'https://web.test' } as never);
  return {
    service, pay, plans, cards, razorpay, audit, meta, entitlements, notifier, links, orders, checkouts, consent, coupon, product, user,
    sub: () => sub,
    /** Sends a link and gives the token from the email. */
    link: async (dto: object = { productId: 'p1' }) => { await service.ask(me, dto as never); return notifier.sendEmail.mock.calls.at(-1)![0].html.match(/\/pay#([\w-]+)/)![1] as string; },
  };
}
const refused = { code: 'PARENT_PAYMENT_REQUIRED' };

describe('a student under 18, switch on', () => {
  it('can’t open a payment for an item, and no order or Razorpay customer is made', async () => {
    const t = setup();
    await expect(t.pay.createOrder(me, { productId: 'p1' })).rejects.toMatchObject(refused);
    expect(t.orders).toHaveLength(0);
    expect(t.razorpay.createOrder).not.toHaveBeenCalled();
    expect(t.razorpay.createCustomer).not.toHaveBeenCalled();
  });
  it('can’t open a payment for a plan, or save a card', async () => {
    const t = setup();
    await expect(t.plans.subscribe(me, { planId: 'pl1', billingCycle: 'MONTHLY' })).rejects.toMatchObject(refused);
    await expect(t.cards.setupIntent(me)).rejects.toMatchObject(refused);
    expect(t.razorpay.createSubscription).not.toHaveBeenCalled();
    expect(t.razorpay.createOrder).not.toHaveBeenCalled();
  });
  it('can’t get back an order the parent’s link made', async () => {
    const t = setup();
    await t.service.checkout(await t.link());
    await expect(t.pay.createOrder(me, { productId: 'p1', idempotencyKey: parentLinkKey('l0') })).rejects.toMatchObject(refused);
  });
  it('can still take something free, and a refused try gives the coupon back', async () => {
    const t = setup();
    await expect(t.pay.createOrder(me, { productId: 'p1', couponCode: 'ALLFREE' })).resolves.toMatchObject({ alreadyPaid: true });
    t.coupon.value = 10;
    t.coupon.redeemedCount = 0;
    await expect(t.pay.createOrder(me, { productId: 'p1', couponCode: 'ALLFREE' })).rejects.toMatchObject(refused);
    expect(t.coupon.redeemedCount).toBe(0);
  });
  it('is told so in Hindi', async () => {
    await expect(setup({ locale: 'hi' }).pay.createOrder(me, { productId: 'p1' })).rejects.toMatchObject({ message: expect.stringContaining('अभिभावक') });
  });
});

describe('everyone else pays as before', () => {
  it.each([
    ['an adult', { profile: ADULT }],
    ['no profile', { profile: null }],
    ['turned 18 since signing up', { profile: { isMinor: true, dateOfBirth: new Date('2000-01-01') } }],
    ['a child, switch off', { on: false }],
  ])('%s', async (_name, opts) => {
    const t = setup(opts);
    await expect(t.pay.createOrder(me, { productId: 'p1' })).resolves.toMatchObject({ providerOrderId: 'order_1', razorpayCustomerId: 'cust', amountMinor: 49900 });
    await expect(t.plans.subscribe(me, { planId: 'pl1', billingCycle: 'MONTHLY' })).resolves.toMatchObject({ subscriptionId: 'sub_2' });
    await expect(t.service.ask(me, { productId: 'p1' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('asking a parent', () => {
  it.each([
    ['only the institute has consent', { parentEmail: null, verifiedBy: null, otpVerifiedAt: null }],
    ['an unproven address', { verifiedBy: null }],
    ['withdrawn consent', { revokedAt: new Date() }],
  ])('needs a proven email: %s', async (_name, consent) => {
    const t = setup({ consent });
    await expect(t.service.ask(me, { productId: 'p1' })).rejects.toMatchObject({ code: 'PARENT_CONSENT_REQUIRED' });
    expect(t.notifier.sendEmail).not.toHaveBeenCalled();
  });
  it('emails the proven address, stores only a hash and never tells the child the token', async () => {
    const t = setup();
    const answer = await t.service.ask(me, { productId: 'p1' });
    const mail = t.notifier.sendEmail.mock.calls[0][0];
    const token = mail.html.match(/https:\/\/web\.test\/en\/pay#([\w-]+)/)[1];
    expect(mail.to).toBe('mum@example.com');
    expect(t.links[0]!.tokenHash).toBe(sha256(token));
    expect(JSON.stringify([answer, t.links, t.audit.record.mock.calls])).not.toContain(token);
    expect(JSON.stringify(t.audit.record.mock.calls)).not.toContain('mum@example.com');
    expect(await t.service.waiting(me)).toEqual([answer]);
    expect((t.links[0]!.expiresAt - Date.now()) / DAY).toBeCloseTo(7, 1);
  });
  it('a new link for the same thing ends the old one', async () => {
    const t = setup();
    const old = await t.link();
    const fresh = await t.link();
    expect(await t.service.view(old)).toEqual({ open: false });
    expect(await t.service.view(fresh)).toMatchObject({ open: true, childFirstName: 'Asha', amountMinor: 49900 });
  });
  it('stops at five links a day', async () => {
    const t = setup();
    for (let i = 0; i < 5; i++) await t.link();
    await expect(t.service.ask(me, { productId: 'p1' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });
  it('checks the item can be bought before writing to the parent', async () => {
    const t = setup({ product: { audience: 'INSTITUTE', orgId: null } });
    await expect(t.service.ask(me, { productId: 'p1' })).rejects.toBeInstanceOf(AppError);
    expect(t.notifier.sendEmail).not.toHaveBeenCalled();
  });
});

describe('the parent’s link', () => {
  const good = { razorpayPaymentId: 'p', razorpaySignature: 'good' };

  it('pays for an item once, saves no card on the child and tells Meta nothing', async () => {
    const t = setup();
    const token = await t.link();
    const first = await t.service.checkout(token);
    expect(await t.service.checkout(token)).toEqual(first); // same order again
    expect(first).toMatchObject({ kind: 'ORDER', providerId: 'order_1', amountMinor: 49900 });
    await expect(t.service.confirm({ token, providerId: first.providerId, ...good, razorpaySignature: 'bad' })).rejects.toMatchObject({ code: 'PAYMENT_SIGNATURE_INVALID' });
    expect(t.entitlements.grantFromOrder).not.toHaveBeenCalled();
    await t.service.confirm({ token, providerId: first.providerId, ...good });
    await t.service.confirm({ token, providerId: first.providerId, ...good });
    expect(t.entitlements.grantFromOrder).toHaveBeenCalledTimes(1);
    expect(await t.service.view(token)).toEqual({ open: false });
    await expect(t.service.checkout(token)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await t.service.waiting(me)).toEqual([]);
    expect(t.razorpay.createCustomer).not.toHaveBeenCalled();
    expect(t.meta.send).not.toHaveBeenCalled();
  });
  it('asks Razorpay again for the same order after it failed to answer', async () => {
    const t = setup();
    const token = await t.link();
    t.razorpay.createOrder.mockRejectedValueOnce(new Error('down'));
    await expect(t.service.checkout(token)).rejects.toThrow('down');
    await expect(t.service.checkout(token)).resolves.toMatchObject({ kind: 'ORDER' });
    expect(t.orders).toHaveLength(1);
  });
  it('stays open when its own order used the coupon’s last place', async () => {
    const t = setup();
    Object.assign(t.coupon, { value: 10, maxRedemptions: 1 });
    const token = await t.link({ productId: 'p1', couponCode: 'ALLFREE' });
    await t.service.checkout(token);
    expect(t.coupon.redeemedCount).toBe(1);
    expect(await t.service.view(token)).toMatchObject({ open: true, amountMinor: 44910 });
  });
  it.each([[null, 'ACTIVE'], [7, 'TRIALING']])('starts a plan once (trial days: %s)', async (trialDays, status) => {
    const t = setup({ trialDays });
    const token = await t.link({ planId: 'pl1', billingCycle: 'ANNUAL' });
    expect(await t.service.view(token)).toMatchObject({ open: true, titleEn: 'Class plan', billingCycle: 'ANNUAL', trialDays, amountMinor: 199900 });
    const c = await t.service.checkout(token);
    expect(t.sub()).toBeNull(); // nothing starts before the payment
    await t.service.confirm({ token, providerId: c.providerId, ...good });
    expect(t.sub()).toMatchObject({ userId: 'u1', planId: 'pl1', status });
    expect(await t.service.view(token)).toEqual({ open: false });
  });
  it('a plan starts from the webhook alone', async () => {
    const t = setup();
    const token = await t.link({ planId: 'pl1', billingCycle: 'MONTHLY' });
    const c = await t.service.checkout(token);
    await t.plans.handleSubscriptionEvent('subscription.charged', { subscription: { entity: { id: c.providerId, current_end: null } } });
    expect(t.sub()).toMatchObject({ status: 'ACTIVE' });
    expect(await t.service.view(token)).toEqual({ open: false });
  });
  it('is closed when unknown, old, or consent was withdrawn, or the child has left', async () => {
    const t = setup();
    const token = await t.link();
    expect(await t.service.view('x'.repeat(43))).toEqual({ open: false });
    t.consent.revokedAt = new Date();
    expect(await t.service.view(token)).toEqual({ open: false });
    t.consent.revokedAt = null;
    t.user.status = 'DISABLED';
    expect(await t.service.view(token)).toEqual({ open: false });
    t.user.status = 'ACTIVE';
    expect(await t.service.view(token)).toMatchObject({ open: true });
    t.links[0]!.expiresAt = new Date(Date.now() - 1);
    expect(await t.service.view(token)).toEqual({ open: false });
    await expect(t.service.checkout(token)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('can’t confirm another link’s payment', async () => {
    const t = setup();
    const a = await t.link();
    await t.service.checkout(a);
    const b = await t.link({ planId: 'pl1', billingCycle: 'MONTHLY' });
    await expect(t.service.confirm({ token: b, providerId: 'order_1', ...good })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
  it('keeps working after the switch is turned off', async () => {
    const t = setup();
    const token = await t.link();
    (t.service as any).features.isOn = async () => false;
    await expect(t.service.checkout(token)).resolves.toMatchObject({ kind: 'ORDER' });
  });
});

describe('what the parent reads', () => {
  it.each([['Asha Rani', 'Asha'], ['  अनीता कुमारी', 'अनीता'], ['<b>x</b>', 'bxb'], ['http://evil.test', 'httpeviltest'], ['12345', null], [null, null]])('first name of %s', (given, want) => {
    expect(firstNameOf(given)).toBe(want);
  });
  it('says what is taken and when, and escapes the title', () => {
    const base = { childFirstName: null, title: 'A <b> & C', amountMinor: 19900, days: 7, url: 'u' };
    const once = parentPaymentEmail('en', { ...base, billingCycle: null, trialDays: null }).html;
    expect(once).toContain('A &lt;b&gt; &amp; C');
    expect(once).toContain('won’t renew');
    const trial = parentPaymentEmail('en', { ...base, billingCycle: 'ANNUAL', trialDays: 7 }).html;
    expect(trial).toMatch(/first 7 days are free.*₹199\.00 is taken every year/);
    expect(parentPaymentEmail('hi', { ...base, billingCycle: 'MONTHLY', trialDays: null }).html).toContain('₹199.00 हर महीने');
  });
});
