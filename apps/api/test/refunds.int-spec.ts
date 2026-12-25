/**
 * SEC-02 — refunds. RajyaRank sends refund money by hand, so an approved refund
 * says "approved", waits in a list until its Razorpay refund id is saved, and
 * all refunds on a payment together never pass what was paid.
 *
 * Leaves its own accounts and orders behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { NotifierService } from '../src/notifications/notifier.service';
import { PaymentsService } from '../src/payments/payments.service';
import { RazorpayService } from '../src/payments/razorpay.service';

const prisma = new PrismaClient();
const tag = `refund-${randomUUID().slice(0, 8)}`;
const admin = { userId: 'seed-super-admin', roleKeys: ['SUPER_ADMIN'] } as never;
const emails = jest.fn();
let app: INestApplication;
let payments: PaymentsService;
let razorpayRefund: jest.SpyInstance;
let orgId: string;
let head: never;

/** A paid order of ₹5,000 on an institute's course, with access. */
async function paid(amountMinor = 500_000) {
  const user = await prisma.user.create({ data: { kind: 'STUDENT', email: `${tag}-${randomUUID().slice(0, 6)}@example.com`, locale: 'en' } });
  const product = await prisma.product.create({ data: { kind: 'TEST_SERIES', titleHi: tag, titleEn: tag, priceMinor: amountMinor, orgId, active: true } });
  const order = await prisma.order.create({ data: { userId: user.id, productId: product.id, amountMinor, status: 'PAID', idempotencyKey: randomUUID() } });
  const payment = await prisma.payment.create({ data: { orderId: order.id, amountMinor, status: 'PAID', providerPaymentId: `pay_${randomUUID().slice(0, 12)}`, paidAt: new Date() } });
  await prisma.entitlement.create({ data: { userId: user.id, productId: product.id, orderId: order.id, source: 'PURCHASE', status: 'ACTIVE' } });
  return { userId: user.id, paymentId: payment.id, orderId: order.id };
}
const refunded = async (paymentId: string) => (await prisma.refund.aggregate({ where: { paymentId, status: 'PROCESSED' }, _sum: { amountMinor: true } }))._sum.amountMinor ?? 0;
const access = async (orderId: string) => (await prisma.entitlement.findFirstOrThrow({ where: { orderId } })).status;
const told = (userId: string) => prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  await app.init();
  payments = app.get(PaymentsService);
  razorpayRefund = jest.spyOn(app.get(RazorpayService), 'refundPayment');
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockImplementation(async (...args: unknown[]) => { emails(...args); return undefined as never; });
  orgId = (await prisma.organization.create({ data: { name: tag, code: tag } })).id;
  head = { userId: 'seed-super-admin', orgId, roleKeys: ['ACADEMIC_HEAD'] } as never;
}, 60_000);
afterAll(async () => {
  // No refund here may ever move money.
  expect(razorpayRefund).not.toHaveBeenCalled();
  await app.close();
  await prisma.$disconnect();
});

it('refunds together never pass what was paid', async () => {
  const p = await paid();
  await payments.refund(admin, { paymentId: p.paymentId, amountMinor: 300_000 });
  expect(await access(p.orderId)).toBe('ACTIVE');
  await expect(payments.refund(admin, { paymentId: p.paymentId, amountMinor: 300_000 })).rejects.toThrow('Only ₹2000.00');
  expect(await refunded(p.paymentId)).toBe(300_000);

  // The rest makes it a full refund, so the access ends.
  expect(await payments.refund(admin, { paymentId: p.paymentId })).toMatchObject({ full: true });
  expect(await refunded(p.paymentId)).toBe(500_000);
  expect(await access(p.orderId)).toBe('REFUNDED');
  await expect(payments.refund(admin, { paymentId: p.paymentId, amountMinor: 100 })).rejects.toThrow('Only paid payments');
});

it('one refund can’t be more than the payment', async () => {
  const p = await paid();
  await expect(payments.refund(admin, { paymentId: p.paymentId, amountMinor: 500_001 })).rejects.toThrow('Only ₹5000.00');
  expect(await refunded(p.paymentId)).toBe(0);
});

it('two refunds at the same moment can’t both take the same money', async () => {
  const p = await paid();
  const both = await Promise.allSettled([1, 2, 3].map(() => payments.refund(admin, { paymentId: p.paymentId, amountMinor: 300_000 })));
  expect(both.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(await refunded(p.paymentId)).toBe(300_000);
});

it('a request can’t be made twice, or approved past what is left', async () => {
  const p = await paid();
  const { id, status } = await payments.requestRefund(head, { paymentId: p.paymentId });
  expect(status).toBe('PENDING_APPROVAL');
  await expect(payments.requestRefund(head, { paymentId: p.paymentId })).rejects.toThrow('already waiting');
  await payments.refund(admin, { paymentId: p.paymentId, amountMinor: 100_000 });
  await expect(payments.approveRefund(admin, id)).rejects.toThrow('Only ₹4000.00');
  expect(await prisma.refund.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'PENDING_APPROVAL' });
  await payments.rejectRefund(admin, id);
  await expect(payments.approveRefund(admin, id)).rejects.toThrow('not awaiting');
});

it('a request approved twice at once is approved once', async () => {
  const p = await paid();
  const { id } = await payments.requestRefund(head, { paymentId: p.paymentId, amountMinor: 250_000 });
  const both = await Promise.allSettled([payments.approveRefund(admin, id), payments.approveRefund(admin, id)]);
  expect(both.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(await refunded(p.paymentId)).toBe(250_000);
});

it('says approved, waits in the list, and says sent only with the refund id', async () => {
  const p = await paid();
  emails.mockClear();
  const { id } = await payments.refund(admin, { paymentId: p.paymentId });
  expect((await payments.listRefundsToSend()).find((r) => r.id === id)).toMatchObject({ amountMinor: 500_000, orgName: tag, providerPaymentId: expect.stringMatching(/^pay_/) });
  expect((await told(p.userId)).map((n) => n.titleEn)).toEqual(['Refund approved']);
  expect(JSON.stringify([emails.mock.calls, await told(p.userId)])).not.toMatch(/processed|संसाधित/i);

  const refundId = `rfnd_${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  await payments.markRefundPaid(admin, id, refundId);
  expect((await payments.listRefundsToSend()).some((r) => r.id === id)).toBe(false);
  expect((await told(p.userId)).map((n) => n.titleEn)).toEqual(['Refund approved', 'Refund sent']);
  await expect(payments.markRefundPaid(admin, id, `${refundId}x`)).rejects.toThrow('not waiting');

  // One Razorpay refund can't settle two of ours.
  const other = await payments.refund(admin, { paymentId: (await paid()).paymentId });
  await expect(payments.markRefundPaid(admin, other.id, refundId)).rejects.toThrow('already saved');
});

it('a small refund approved by an institute tells RajyaRank to send the money', async () => {
  const p = await paid(50_000);
  const { id, status } = await payments.requestRefund(head, { paymentId: p.paymentId });
  expect(status).toBe('PROCESSED');
  expect(await prisma.notification.count({ where: { titleEn: 'A refund is waiting to be sent', data: { path: ['refundId'], equals: id } } })).toBeGreaterThan(0);
});

it('the list and the refund id are closed to everyone without the permission', async () => {
  const http = request(app.getHttpServer());
  expect((await http.get('/api/v1/admin/refunds/to-send')).status).toBe(401);
  expect((await http.post(`/api/v1/admin/refunds/${randomUUID()}/paid`).send({ providerRefundId: 'rfnd_abcdefgh' })).status).toBeGreaterThanOrEqual(401);
});
