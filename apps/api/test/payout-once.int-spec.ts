/**
 * An institute is paid once per sale, whatever happens around the payout:
 * two admins retrying at once, a retry after Razorpay's answer got lost, or
 * the payout being started twice. Razorpay itself is faked at the HTTP level,
 * in the documented response shape, so the real RazorpayService is under test.
 *
 * Leaves its own institute and orders behind, like the other suites here: use
 * a disposable database. Requires Postgres + a seeded DB.
 * Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { AssetScanService } from '../src/assets/asset-scan.service';
import type { AuditService } from '../src/audit/audit.service';
import type { NotifierService } from '../src/notifications/notifier.service';
import { RazorpayService } from '../src/payments/razorpay.service';
import type { PrismaService } from '../src/prisma/prisma.service';
import type { S3Service } from '../src/s3/s3.service';
import { SettlementsService } from '../src/settlements/settlements.service';

const prisma = new PrismaClient();
const env = { RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'x' } as unknown as ApiEnv;
const audit = { record: jest.fn(async () => undefined) };
const settlements = new SettlementsService(
  env,
  prisma as unknown as PrismaService,
  audit as unknown as AuditService,
  new RazorpayService(env),
  {} as S3Service,
  {} as NotifierService,
  {} as AssetScanService,
);
const admin = { userId: 'seed-super-admin', roleKeys: ['SUPER_ADMIN'] } as unknown as Principal;

type FakeTransfer = { id: string; recipient: string; amount: number; status: string };
let atRazorpay: Record<string, FakeTransfer[]>;
/** 'lost': Razorpay pays, but its answer never reaches us. 'refuse': it does not pay. */
let mode: 'ok' | 'lost' | 'refuse' | 'lookup-down';
const realFetch = global.fetch;

const tag = `payout-${randomUUID().slice(0, 8)}`;
const account = `acc_${tag}`;
let linkedId: string;
let productId: string;

async function sale(): Promise<{ orderId: string; paymentId: string }> {
  const paymentId = `pay_${randomUUID()}`;
  const order = await prisma.order.create({
    data: {
      userId: 'seed-student',
      productId,
      amountMinor: 100_000,
      status: 'PAID',
      idempotencyKey: `${tag}-${randomUUID()}`,
      payments: { create: { amountMinor: 100_000, status: 'PAID', providerPaymentId: paymentId } },
    },
  });
  return { orderId: order.id, paymentId };
}
const rowOf = (orderId: string) => prisma.transfer.findUniqueOrThrow({ where: { orderId } });
const reserve = async () => (await prisma.instituteLinkedAccount.findUniqueOrThrow({ where: { id: linkedId } })).reserveHeldMinor;

beforeAll(async () => {
  global.fetch = (async (url: string, init: { method: string; body?: string }) => {
    const payment = /\/payments\/([^/]+)\/transfers$/.exec(url)?.[1];
    if (!payment) throw new Error(`Unexpected request ${url}`);
    await new Promise((r) => setTimeout(r, 60)); // wide enough for a race to show
    const list = (atRazorpay[payment] ??= []);
    const reply = (items: FakeTransfer[]) => new Response(JSON.stringify({ entity: 'collection', count: items.length, items }));
    if (init.method === 'GET') return mode === 'lookup-down' ? new Response('{}', { status: 502 }) : reply(list);
    if (mode === 'refuse') return new Response('{"error":{}}', { status: 400 });
    const asked = JSON.parse(init.body ?? '{}').transfers[0];
    const made = { id: `trf_${randomUUID()}`, recipient: asked.account, amount: asked.amount, status: 'pending' };
    list.push(made);
    if (mode === 'lost') throw new Error('socket hang up');
    return reply([made]);
  }) as unknown as typeof fetch;

  const org = await prisma.organization.create({ data: { name: tag, code: tag } });
  const orgId = org.id;
  const linked = await prisma.instituteLinkedAccount.create({ data: { orgId, razorpayAccountId: account, payoutsEnabled: true, kycStatus: 'VERIFIED' } });
  linkedId = linked.id;
  const plan = await prisma.subscriptionPlan.findFirstOrThrow();
  await prisma.organizationSubscription.create({ data: { orgId, planId: plan.id, billingCycle: 'MONTHLY', status: 'ACTIVE' } });
  const product = await prisma.product.create({ data: { orgId, kind: 'COURSE', titleHi: tag, titleEn: tag, priceMinor: 100_000 } });
  productId = product.id;
});

beforeEach(() => {
  atRazorpay = {};
  mode = 'ok';
  audit.record.mockClear();
});

afterAll(async () => {
  global.fetch = realFetch;
  await prisma.$disconnect();
});

describe('an institute is paid once per sale', () => {
  it('pays a normal sale and keeps the Razorpay transfer id', async () => {
    const { orderId, paymentId } = await sale();
    const before = await reserve();
    await settlements.createTransferForOrder(orderId, paymentId);
    const row = await rowOf(orderId);
    expect(row.status).toBe('PROCESSED');
    expect(atRazorpay[paymentId]).toEqual([expect.objectContaining({ id: row.razorpayTransferId, recipient: account, amount: row.netMinor })]);
    expect((await reserve()) - before).toBe(row.reserveMinor);
  });

  it('pays once when the payout is started several times at once', async () => {
    const { orderId, paymentId } = await sale();
    const before = await reserve();
    await Promise.all([1, 2, 3].map(() => settlements.createTransferForOrder(orderId, paymentId)));
    const row = await rowOf(orderId);
    expect(row.status).toBe('PROCESSED');
    expect(atRazorpay[paymentId]).toHaveLength(1);
    expect((await reserve()) - before).toBe(row.reserveMinor);
  });

  it('pays once when several admins press Retry together', async () => {
    const { orderId, paymentId } = await sale();
    mode = 'refuse';
    await settlements.createTransferForOrder(orderId, paymentId);
    const held = await rowOf(orderId);
    expect(held.status).toBe('ON_HOLD');

    mode = 'ok';
    const before = await reserve();
    const views = await Promise.all([1, 2, 3].map(() => settlements.retryTransfer(admin, held.id)));
    expect(views.map((v) => v.status)).toEqual(['PROCESSED', 'PROCESSED', 'PROCESSED']);
    expect(atRazorpay[paymentId]).toHaveLength(1);
    expect((await reserve()) - before).toBe(held.reserveMinor);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('does not pay again when Razorpay had paid but its answer was lost', async () => {
    const { orderId, paymentId } = await sale();
    mode = 'lost';
    await settlements.createTransferForOrder(orderId, paymentId);
    const held = await rowOf(orderId);
    expect(held.status).toBe('ON_HOLD');
    expect(atRazorpay[paymentId]).toHaveLength(1);

    mode = 'ok';
    expect((await settlements.retryTransfer(admin, held.id)).status).toBe('PROCESSED');
    expect(atRazorpay[paymentId]).toHaveLength(1);
    expect((await rowOf(orderId)).razorpayTransferId).toBe(atRazorpay[paymentId]![0]!.id);
  });

  it('keeps the payout on hold when it cannot find out whether it was paid', async () => {
    const { orderId, paymentId } = await sale();
    mode = 'lookup-down';
    await settlements.createTransferForOrder(orderId, paymentId);
    expect((await rowOf(orderId)).status).toBe('ON_HOLD');
    expect(atRazorpay[paymentId]).toHaveLength(0);
  });

  it.each([
    ['failed', 'PROCESSED', 2],
    ['reversed', 'ON_HOLD', 1],
  ])('after an earlier transfer that %s, the payout is %s', async (status, expected, transfers) => {
    const { orderId, paymentId } = await sale();
    atRazorpay[paymentId] = [{ id: `trf_${randomUUID()}`, recipient: account, amount: 1, status }];
    await settlements.createTransferForOrder(orderId, paymentId);
    expect((await rowOf(orderId)).status).toBe(expected);
    expect(atRazorpay[paymentId]).toHaveLength(transfers);
  });
});
