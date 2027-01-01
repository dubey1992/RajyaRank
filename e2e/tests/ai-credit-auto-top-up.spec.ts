import { createHmac } from 'node:crypto';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../support/axe';

/** Auto top-up (switch ai_credit_auto_top_up): a Head who is low on credits
 *  turns it on, gets a payment link, and only Razorpay's signed webhook adds
 *  the credits. Needs the API (started with razorpay-stand-in.cjs) and the
 *  admin site, AUTH_DEV_SKIP_MFA=true on the API, the API's own
 *  RAZORPAY_WEBHOOK_SECRET, and DATABASE_URL set to the database it uses (a
 *  copy). Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
const SECRET = process.env.RAZORPAY_WEBHOOK_SECRET ?? 'ci-e2e-local-webhook-secret';
const HEAD = 'head@greenvalley.dev';
const PACK = { id: 'seed-ai-credit-pack-small', credits: 1000, amountMinor: 49_900 };
let admin: APIRequestContext;
let razorpay: APIRequestContext; // nobody's cookies, like the real one
let wasOn = false;
let orgId: string;
let before: { balance: number; autoTopUpEnabled: boolean; autoTopUpPackProductId: string | null };
let ledgerId: string;

async function setSwitch(enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/ai_credit_auto_top_up`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function openPage(page: Page, lang: 'en' | 'hi') {
  const res = await page.request.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: HEAD, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto(`/${lang}/admin/ai-credits`);
}
async function webhook(linkId: string, secret: string) {
  const raw = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: linkId, status: 'paid', amount_paid: PACK.amountMinor } }, payment: { entity: { id: `pay_${linkId}` } } } });
  return razorpay.post(`${API}/api/v1/webhooks/razorpay`, {
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': createHmac('sha256', secret).update(raw).digest('hex'), 'x-razorpay-event-id': `evt_${linkId}_${secret.length}` },
    data: Buffer.from(raw),
  });
}
const balance = async () => (await prisma.orgAiCreditLedger.findUniqueOrThrow({ where: { orgId } })).balance as number;
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, `${test.info().project.name}-${name}.png`) }) : undefined);
async function clear() {
  const links = await prisma.aiCreditTopUpLink.findMany({ where: { orgId }, select: { orderId: true } });
  const ids = links.map((l: { orderId: string }) => l.orderId);
  await prisma.aiCreditTransaction.deleteMany({ where: { ledgerId, OR: [{ orderId: { in: ids } }, { reason: 'e2e_auto_top_up' }] } });
  await prisma.order.deleteMany({ where: { id: { in: ids } } });
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  admin = await request.newContext();
  razorpay = await request.newContext();
  expect((await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: PASSWORD } })).ok()).toBe(true);
  wasOn = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[]).find((f) => f.key === 'ai_credit_auto_top_up')!.enabled;
  orgId = (await prisma.user.findFirstOrThrow({ where: { email: HEAD }, select: { orgId: true } })).orgId;
  const ledger = await prisma.orgAiCreditLedger.upsert({ where: { orgId }, update: {}, create: { orgId } });
  ledgerId = ledger.id;
  before = { balance: ledger.balance, autoTopUpEnabled: ledger.autoTopUpEnabled, autoTopUpPackProductId: ledger.autoTopUpPackProductId };
});
test.beforeEach(async () => {
  await clear();
  // Out of credits, with one used this month.
  await prisma.orgAiCreditLedger.update({ where: { orgId }, data: { balance: 0, autoTopUpEnabled: false, autoTopUpPackProductId: null } });
  await prisma.aiCreditTransaction.create({ data: { ledgerId, kind: 'DEBIT', amount: 1, reason: 'e2e_auto_top_up' } });
});
test.afterAll(async () => {
  await setSwitch(wasOn);
  await clear();
  await prisma.orgAiCreditLedger.update({ where: { orgId }, data: before });
  await admin.dispose();
  await razorpay.dispose();
  await prisma.$disconnect();
});

for (const lang of ['en', 'hi'] as const) {
  const L = (h: string, e: string) => (lang === 'hi' ? h : e);

  test(`on (${lang}): the Head gets a link, and only the verified webhook adds credits`, async ({ page }) => {
    await setSwitch(true);
    const card = page.locator('#auto-top-up');
    await expect(async () => {
      await openPage(page, lang);
      await expect(card.getByRole('heading')).toHaveText(L('ऑटो टॉप-अप · बंद', 'Auto top-up · Off'), { timeout: 1000 });
    }).toPass({ timeout: 45_000 });
    await shot(page, `off-${lang}`);
    await card.getByLabel(L('पैक', 'Pack')).selectOption(PACK.id);
    await card.getByRole('button', { name: L('ऑटो टॉप-अप चालू करें', 'Turn on auto top-up') }).click();
    const pay = card.getByRole('link', { name: L('₹499 का भुगतान करें', 'Pay ₹499') });
    await expect(pay).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectNoAxeViolations(page, ['#auto-top-up']);
    await shot(page, `link-${lang}`);

    const link = await prisma.aiCreditTopUpLink.findFirstOrThrow({ where: { orgId } });
    await expect(pay).toHaveAttribute('href', link.url);
    // Unpaid, or said to be paid by someone who isn't Razorpay: nothing.
    expect(await (await webhook(link.providerLinkId, 'wrong-secret')).text()).toContain('PAYMENT_SIGNATURE_INVALID');
    await page.reload();
    await expect(pay).toBeVisible();
    expect(await balance()).toBe(0);

    expect((await webhook(link.providerLinkId, SECRET)).ok()).toBe(true);
    expect(await balance()).toBe(PACK.credits);
    await page.reload();
    await expect(page.getByText('1,000', { exact: true })).toBeVisible();
    await expect(pay).toHaveCount(0);
    await shot(page, `paid-${lang}`);
  });
}

test('off: the page works and doesn’t show this part', async ({ page }) => {
  await setSwitch(false);
  await expect(async () => {
    await openPage(page, 'en');
    await expect(page.getByText('Available AI credits')).toBeVisible();
    await expect(page.locator('#auto-top-up')).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 45_000 });
  await shot(page, 'switch-off');
});
