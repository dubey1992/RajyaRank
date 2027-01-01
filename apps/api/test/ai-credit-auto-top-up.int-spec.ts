/** UF-06: auto top-up sends the Academic Head a payment link when credits are
 *  low. Only Razorpay's signed webhook adds the credits, and no card is ever
 *  charged. Requires Postgres + a seeded DB (a copy). Only Razorpay's answers
 *  are faked. Run: pnpm test:integration ai-credit-auto-top-up. */
process.env.RAZORPAY_KEY_ID = 'rzp_test_local';
process.env.RAZORPAY_KEY_SECRET = 'local';
process.env.RAZORPAY_WEBHOOK_SECRET = 'local-hook';
import { createHmac, randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { AiCreditAutoTopUpView } from '@rajyarank/contracts';
import { AiCreditTopUpLinksService } from '../src/billing/ai-credit-top-up-links.service';
import { AiCreditsService } from '../src/billing/ai-credits.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService, type EmailJob } from '../src/notifications/notifier.service';
import { PaymentsService } from '../src/payments/payments.service';
import { RazorpayService } from '../src/payments/razorpay.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `uf06t-${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;
const mine = new Set<string>();
const off = new Set<string>();
const emails: EmailJob[] = [];
const razorpay = jest.fn();
let app: INestApplication;
let links: AiCreditTopUpLinksService;
let small: string;
let big: string;
let n = 0;

interface Institute { orgId: string; ledgerId: string; headId: string; head: Call; email: string }
/** An institute that has `left` of 100 credits and has chosen the small pack. */
async function low(left: number, auto = true): Promise<Institute> {
  const code = `${tag}-${++n}`;
  const org = await institute(prisma, code);
  mine.add(org.id);
  const email = `${code}-head@example.com`;
  const { userId, call } = await signInStaff(app, prisma, email, 'ACADEMIC_HEAD', org.id);
  const ledger = await prisma.orgAiCreditLedger.create({ data: { orgId: org.id, balance: 100, autoTopUpEnabled: auto, autoTopUpPackProductId: auto ? small : null } });
  const a = { orgId: org.id, ledgerId: ledger.id, headId: userId, head: call, email };
  await spend(a, 100 - left);
  return a;
}
async function spend({ ledgerId }: Institute, times: number) {
  await prisma.aiCreditTransaction.createMany({ data: Array.from({ length: times }, () => ({ ledgerId, kind: 'DEBIT' as const, amount: 1, reason: 'student_tutor_turn' })) });
  await prisma.orgAiCreditLedger.update({ where: { id: ledgerId }, data: { balance: { decrement: times } } });
}
const sweep = (inDays = 0) => links.sweep(new Date(Date.now() + inDays * DAY));
const rows = (a: Institute) => prisma.aiCreditTopUpLink.findMany({ where: { orgId: a.orgId }, orderBy: { createdAt: 'asc' }, include: { order: { include: { payments: true } } } });
const balance = async (a: Institute) => (await prisma.orgAiCreditLedger.findUniqueOrThrow({ where: { id: a.ledgerId } })).balance;
const mail = (a: Institute) => emails.filter((e) => e.to === a.email && e.html.includes('pay.example'));
const view = async (a: Institute): Promise<AiCreditAutoTopUpView> => { const { body } = await a.head('get', 'academic/ai-credits/auto-top-up').expect(200); return body.data ?? body; };
const save = (a: Institute, enabled: boolean, packProductId: string | null) => a.head('post', 'academic/ai-credits/auto-top-up', { enabled, packProductId });

function webhook(linkId: string, over: { amount?: number; status?: string; signature?: string; eventId?: string; paymentId?: string; event?: string } = {}) {
  const raw = JSON.stringify({
    event: over.event ?? 'payment_link.paid',
    payload: { payment_link: { entity: { id: linkId, status: over.status ?? 'paid', amount_paid: over.amount ?? 49_900 } }, payment: { entity: { id: over.paymentId ?? `pay_${linkId}`, order_id: `order_of_${linkId}` } } },
  });
  return app.get(PaymentsService).handleWebhook(raw, over.signature ?? createHmac('sha256', 'local-hook').update(raw).digest('hex'), over.eventId ?? `evt_${randomUUID()}`);
}

beforeAll(async () => {
  app = await startApi();
  (app.get(RazorpayService) as unknown as { request: object }).request = razorpay;
  const flags = app.get(FeatureFlagsService);
  const real = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => (key === 'ai_credit_auto_top_up' ? mine.has(viewer?.orgId ?? '') && !off.has(viewer?.orgId ?? '') : real(key, viewer)));
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockImplementation(async (job) => void emails.push(job));
  links = app.get(AiCreditTopUpLinksService);
  const pack = (name: string, priceMinor: number, aiCreditAmount: number) =>
    prisma.product.create({ data: { kind: 'AI_CREDIT_PACK', titleHi: `${name} पैक`, titleEn: `${name} pack ${tag}`, priceMinor, aiCreditAmount } }).then((p) => p.id);
  small = await pack('Small', 49_900, 50);
  big = await pack('Big', 249_900, 6000);
});
beforeEach(() => void razorpay.mockReset().mockImplementation(async (_m: string, path: string) => (path === '/payment_links' ? { id: `plink_${tag}_${++n}`, short_url: `https://pay.example/${n}` } : {})));
afterEach(() => {
  // Nothing but links is ever asked of Razorpay here: no card, no token, no charge.
  for (const [method, path] of razorpay.mock.calls) expect(`${method} ${path}`).toMatch(/^POST \/payment_links(\/\w[\w-]*\/cancel)?$|^GET \/payments\/[\w-]+$/);
});
afterAll(async () => {
  const orgId = { in: [...mine] };
  await prisma.order.deleteMany({ where: { productId: { in: [small, big] } } });
  await prisma.orgAiCreditLedger.deleteMany({ where: { orgId } });
  await prisma.product.deleteMany({ where: { id: { in: [small, big] } } });
  await app.close();
  await prisma.$disconnect();
});

it('sends one link at 80% and the same link again at 0, even with two API copies', async () => {
  const a = await low(21);
  await sweep();
  expect(await rows(a)).toEqual([]);
  await spend(a, 2);
  await Promise.all([sweep(), sweep()]);
  await sweep();
  expect(mail(a)).toHaveLength(1);
  await spend(a, 19);
  await Promise.all([sweep(), sweep()]);
  await sweep();
  const [link, ...more] = await rows(a);
  expect(more).toEqual([]);
  expect(link).toMatchObject({ threshold: 100, credits: 50, order: { status: 'PENDING', amountMinor: 49_900, userId: a.headId } });
  expect(mail(a)).toHaveLength(2);
  expect(mail(a)[1]!.html).toContain(link!.url);
  expect(razorpay).toHaveBeenCalledWith('POST', '/payment_links', expect.objectContaining({ amount: 49_900, currency: 'INR', accept_partial: false, reference_id: link!.orderId, notify: { sms: false, email: false } }), expect.any(Number));
});

it('adds nothing for a link nobody paid, or a webhook that can’t be trusted', async () => {
  const a = await low(0);
  await sweep();
  const [link] = await rows(a);
  await expect(webhook(link!.providerLinkId, { signature: 'bad' })).rejects.toMatchObject({ code: 'PAYMENT_SIGNATURE_INVALID' });
  await webhook(link!.providerLinkId, { event: 'payment_link.expired', status: 'expired', amount: 0 });
  await webhook(link!.providerLinkId, { amount: 49_899 });
  await webhook(link!.providerLinkId, { status: 'partially_paid' });
  await webhook('plink_someone_elses');
  expect(await balance(a)).toBe(0);
  expect((await rows(a))[0]!.order.status).toBe('PENDING');
});

it('adds the pack once when the webhook is verified, however often it comes', async () => {
  const a = await low(0);
  await sweep();
  const [link] = await rows(a);
  await prisma.product.update({ where: { id: small }, data: { aiCreditAmount: 10 } }); // the link promised 50
  try {
    await Promise.all([webhook(link!.providerLinkId), webhook(link!.providerLinkId), webhook(link!.providerLinkId, { eventId: 'evt_same' + tag })]);
    expect(await webhook(link!.providerLinkId, { eventId: 'evt_same' + tag })).toMatchObject({ duplicate: true });
  } finally {
    await prisma.product.update({ where: { id: small }, data: { aiCreditAmount: 50 } });
  }
  expect(await balance(a)).toBe(50);
  expect((await rows(a))[0]!.order).toMatchObject({ status: 'PAID', payments: [{ status: 'PAID', providerPaymentId: `pay_${link!.providerLinkId}` }] });
  expect((await view(a)).link).toBeNull();
  const purchases = await a.head('get', 'academic/ai-credits/purchases').expect(200);
  expect((purchases.body.data ?? purchases.body).map((p: { status: string }) => p.status)).toEqual(['PAID']);
});

it('lets Razorpay try again when the credits could not be saved', async () => {
  const a = await low(0);
  await sweep();
  const [link] = await rows(a);
  const eventId = `evt_retry_${tag}`;
  jest.spyOn(app.get(AiCreditsService), 'creditFromTopUp').mockRejectedValueOnce(new Error('database away'));
  await expect(webhook(link!.providerLinkId, { eventId })).rejects.toThrow('database away');
  expect(await balance(a)).toBe(0);
  await webhook(link!.providerLinkId, { eventId });
  expect(await balance(a)).toBe(50);
});

it('sends a new link when bought credits run out too, and in the next month', async () => {
  const a = await low(0);
  await sweep();
  await webhook((await rows(a))[0]!.providerLinkId);
  await spend(a, 45);
  await sweep(); // 5 left: low, but not out again
  expect(await rows(a)).toHaveLength(1);
  await spend(a, 5);
  await sweep();
  await sweep();
  expect(await rows(a)).toHaveLength(2);
  expect(mail(a)).toHaveLength(2);
});

it('makes a new link when the price changed, and none if the old one was just paid', async () => {
  const a = await low(10);
  await sweep();
  await prisma.product.update({ where: { id: small }, data: { priceMinor: 59_900 } });
  try {
    await spend(a, 10);
    razorpay.mockRejectedValueOnce(new Error('already paid'));
    await sweep();
    expect(await rows(a)).toHaveLength(1);

    // Cancelled, then Razorpay goes away: the next check carries on.
    razorpay.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('down'));
    await sweep();
    expect((await rows(a)).map((l) => !!l.cancelledAt)).toEqual([true]);
    await sweep();
    expect((await rows(a)).map((l) => [!!l.cancelledAt, l.order.amountMinor])).toEqual([[true, 49_900], [false, 59_900]]);
  } finally {
    await prisma.product.update({ where: { id: small }, data: { priceMinor: 49_900 } });
  }
});

it('sends nothing to demo or suspended institutes, or with the switch or auto top-up off', async () => {
  const [demo, suspended, switchedOff, notChosen] = [await low(0), await low(0), await low(0), await low(0, false)];
  await prisma.organization.update({ where: { id: demo.orgId }, data: { isDemo: true } });
  await prisma.organization.update({ where: { id: suspended.orgId }, data: { status: 'SUSPENDED' } });
  off.add(switchedOff.orgId);
  await sweep();
  for (const a of [demo, suspended, switchedOff, notChosen]) expect(await rows(a)).toEqual([]);
  await switchedOff.head('get', 'academic/ai-credits/auto-top-up').expect(409);
  await save(switchedOff, true, small).expect(409);
  await save(switchedOff, false, null).expect(201);
});

it('goes out at once when the Head turns it on while low, and is cancelled when they change pack or turn it off', async () => {
  const a = await low(0, false);
  await save(a, true, null).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
  await save(a, true, 'not-a-pack').expect(404);
  await save(a, true, small).expect(201);
  expect(await view(a)).toMatchObject({ enabled: true, packProductId: small, link: { credits: 50, amountMinor: 49_900 } });
  await save(a, true, small).expect(201); // saved twice: still one
  await save(a, true, big).expect(201);
  expect(await view(a)).toMatchObject({ packProductId: big, link: { credits: 6000, amountMinor: 249_900 } });
  await save(a, false, null).expect(201);
  expect(await view(a)).toEqual({ enabled: false, packProductId: null, link: null });
  const all = await rows(a);
  expect(all.map((l) => !!l.cancelledAt)).toEqual([true, true]);

  // Paid a moment before it was cancelled: the money was taken, so credits come.
  await webhook(all[0]!.providerLinkId);
  expect(await balance(a)).toBe(50);
});

it('is for this institute’s Head only', async () => {
  const [a, other] = [await low(0), await low(50)];
  await sweep();
  expect((await view(a)).link).not.toBeNull();
  expect((await view(other)).link).toBeNull();
  for (const role of ['TEACHER', 'CONTENT_ADMIN'] as const) {
    const { call } = await signInStaff(app, prisma, `${tag}-${role.toLowerCase()}@example.com`, role, a.orgId);
    await call('get', 'academic/ai-credits/auto-top-up').expect(403);
    await call('post', 'academic/ai-credits/auto-top-up', { enabled: false, packProductId: null }).expect(403);
  }
});
