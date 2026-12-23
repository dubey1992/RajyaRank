import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/phase11-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: false, slowMo: 150 });

async function shot(page, name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
  console.log('shot:', name);
}

// --- Admin side: institute AI-credits ledger (Green Valley, a seed fixture) ---
// Own browser context — a staff session's CSRF/session cookies must never
// mix with the student context below (they share Domain=localhost and a
// shared rr_csrf cookie name would otherwise 403 the student's own POSTs).
const adminCtx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const adminPage = await adminCtx.newPage();

await adminPage.goto('http://localhost:3001/en/admin/login', { waitUntil: 'domcontentloaded' });
await adminPage.waitForTimeout(1200);
await adminPage.getByRole('textbox', { name: /work email/i }).fill('head@greenvalley.dev');
await adminPage.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await adminPage.locator('button[type="submit"]').click();
await adminPage.waitForTimeout(1500);

await adminPage.goto('http://localhost:3001/en/admin/ai-credits', { waitUntil: 'domcontentloaded' });
await adminPage.waitForTimeout(1000);
await shot(adminPage, '01-admin-ai-credits-empty');

const buyButtons = adminPage.getByRole('button', { name: /buy/i });
if (await buyButtons.count()) {
  await buyButtons.first().click();
  await adminPage.waitForTimeout(800);
  await shot(adminPage, '02-admin-ai-credits-after-buy-click');
}

console.log('ADMIN DONE');
await adminCtx.close();

// --- Student side: self-learning plans (fresh throwaway phone, own context, cleaned up after) ---
const studentCtx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const page = await studentCtx.newPage();

const API_BASE = 'http://localhost:4000/api/v1';
const WEB_BASE = 'http://localhost:3000/en';
const PHONE = '9112233444';

await page.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);

const otpReq = await page.request.post(`${API_BASE}/auth/student/otp/request`, { data: { phone: PHONE } });
console.log('otp request status:', otpReq.status());
const otpVerify = await page.request.post(`${API_BASE}/auth/student/otp/verify`, { data: { phone: PHONE, code: '555555' } });
console.log('otp verify status:', otpVerify.status());
if (!otpVerify.ok()) throw new Error(`OTP verify failed: ${otpVerify.status()} ${await otpVerify.text()}`);

await page.goto(`${WEB_BASE}/self-learning/plans`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await shot(page, '03-web-self-learning-plans');

const subscribeButtons = page.getByRole('button', { name: /choose|subscribe monthly/i });
if (await subscribeButtons.count()) {
  await subscribeButtons.first().click();
  await page.waitForTimeout(1000);
  await shot(page, '04-web-self-learning-plans-subscribed');
}

await page.goto(`${WEB_BASE}/account`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await shot(page, '05-web-account-self-learning-plan-section');

await page.goto(`${WEB_BASE}/request-demo/ai-pricing`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await shot(page, '06-web-ai-pricing-calculator');

console.log('STUDENT DONE — phone', PHONE, 'is a throwaway fixture, clean it up after reviewing screenshots.');

await browser.close();
console.log('ALL DONE — screenshots in', SHOT_DIR);
