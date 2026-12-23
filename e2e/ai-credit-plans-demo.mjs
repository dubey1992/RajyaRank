import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/ai-credit-plans-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: false, slowMo: 150 });

async function shot(page, name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
  console.log('shot:', name);
}

// --- Super Admin: Manage Plans > AI Credits tab ---
const adminCtx = await browser.newContext({ viewport: { width: 1300, height: 950 } });
const adminPage = await adminCtx.newPage();

await adminPage.goto('http://localhost:3001/en/admin/login', { waitUntil: 'domcontentloaded' });
await adminPage.waitForTimeout(1000);
await adminPage.getByRole('textbox', { name: /work email/i }).fill('super-admin@rajyarank.dev');
await adminPage.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await adminPage.locator('button[type="submit"]').click();
await adminPage.waitForTimeout(1500);

await adminPage.goto('http://localhost:3001/en/admin/billing/plans', { waitUntil: 'domcontentloaded' });
await adminPage.waitForTimeout(800);
await adminPage.getByRole('button', { name: 'AI Credits', exact: true }).click();
await adminPage.waitForTimeout(600);
await shot(adminPage, '01-admin-ai-credits-tab');

// Create a new top-up pack to prove the CRUD works end to end.
await adminPage.getByLabel(/title \(hindi\)/i).fill('टेस्ट पैक');
await adminPage.getByLabel(/title \(english\)/i).fill('Test Pack');
await adminPage.getByLabel(/^price/i).fill('999');
await adminPage.getByLabel(/^credits/i).fill('2000');
await adminPage.getByRole('button', { name: /create pack/i }).click();
await adminPage.waitForTimeout(1000);
await shot(adminPage, '02-admin-pack-created');

// Edit the new pack's price inline.
const editButtons = adminPage.getByRole('button', { name: /^Edit$/i });
await editButtons.last().click();
await adminPage.waitForTimeout(300);
await shot(adminPage, '03-admin-pack-editing');

console.log('ADMIN AI CREDITS TAB DONE');
await adminCtx.close();

// --- Academic Head: see & download their own top-up invoice ---
// Purchase itself is driven via API below (Razorpay Checkout needs a real
// hosted widget this script can't click through) — RAZORPAY_KEY_SECRET is
// set locally so verifyPaymentSignature's real HMAC check can pass, same
// technique as the KYC-webhook local test documented in project memory.
const headCtx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const headPage = await headCtx.newPage();
await headPage.goto('http://localhost:3001/en/admin/login', { waitUntil: 'domcontentloaded' });
await headPage.waitForTimeout(1000);
await headPage.getByRole('textbox', { name: /work email/i }).fill('head@greenvalley.dev');
await headPage.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await headPage.locator('button[type="submit"]').click();
await headPage.waitForTimeout(1500);

await headPage.goto('http://localhost:3001/en/admin/ai-credits', { waitUntil: 'domcontentloaded' });
await headPage.waitForTimeout(800);
await shot(headPage, '04-head-ai-credits-before-purchase');

const API_BASE = 'http://localhost:4000/api/v1';
const cookies = await headCtx.cookies();
const csrf = cookies.find((c) => c.name === 'rr_csrf')?.value;
const csrfHeaders = csrf ? { 'x-csrf-token': csrf } : {};

const packs = await (await headPage.request.get(`${API_BASE}/academic/ai-credits/top-up-packs`)).json();
const pack = packs.data[0];
const order = await (await headPage.request.post(`${API_BASE}/academic/ai-credits/top-up`, { headers: csrfHeaders, data: { productId: pack.id } })).json();
console.log('created top-up order:', order.data?.orderId, order.data?.providerOrderId, order.error);

const crypto = await import('node:crypto');
const fakePaymentId = `pay_dev_${Date.now()}`;
const signature = crypto
  .createHmac('sha256', 'dev-local-razorpay-secret-for-testing')
  .update(`${order.data.providerOrderId}|${fakePaymentId}`)
  .digest('hex');
const verifyRes = await headPage.request.post(`${API_BASE}/payments/razorpay/verify`, {
  headers: csrfHeaders,
  data: { orderId: order.data.orderId, razorpayPaymentId: fakePaymentId, razorpaySignature: signature },
});
console.log('verify status:', verifyRes.status(), await verifyRes.text());

await headPage.reload({ waitUntil: 'domcontentloaded' });
await headPage.waitForTimeout(800);
await shot(headPage, '05-head-ai-credits-purchases-list');

const [download] = await Promise.all([
  headPage.waitForEvent('download'),
  headPage.getByRole('button', { name: /^PDF$/i }).first().click(),
]);
const downloadPath = `${SHOT_DIR}/${await download.suggestedFilename()}`;
await download.saveAs(downloadPath);
console.log('invoice downloaded to:', downloadPath);

console.log('HEAD DONE');
await headCtx.close();

await browser.close();
