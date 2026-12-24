import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/sl01-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const API_BASE = 'http://localhost:4000/api/v1';
const WEB_BASE = 'http://localhost:3000/en';
const PHONE = `91${Math.floor(10000000 + Math.random() * 89999999)}`;

const browser = await chromium.launch({ headless: false, slowMo: 100 });
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
const page = await ctx.newPage();

async function shot(name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
  console.log('shot:', name);
}

await page.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);

const otpReq = await page.request.post(`${API_BASE}/auth/student/otp/request`, { data: { phone: PHONE } });
console.log('otp request status:', otpReq.status());
const otpVerify = await page.request.post(`${API_BASE}/auth/student/otp/verify`, { data: { phone: PHONE, code: '555555' } });
console.log('otp verify status:', otpVerify.status());
if (!otpVerify.ok()) throw new Error(`OTP verify failed: ${otpVerify.status()} ${await otpVerify.text()}`);

// Fresh un-onboarded student hitting /dashboard -> redirected to goal picker, now inside StudentShell.
await page.goto(`${WEB_BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(900);
console.log('after dashboard, url =', page.url());
await shot('01-goal-step-in-shell');

console.log('Sidebar visible (StudentShell):', await page.getByText('RajyaRank').first().isVisible().catch(() => false));
console.log('Breadcrumb "Self-learning" visible:', await page.getByText('Self-learning', { exact: true }).first().isVisible().catch(() => false));
console.log('Step 1 of 4 visible:', await page.getByText('Step 1 of 4').isVisible().catch(() => false));

await page.getByText(/school subjects/i).click();
await page.waitForTimeout(500);
await shot('02-setup-step');
console.log('Step 2 of 4 visible:', await page.getByText('Step 2 of 4').isVisible().catch(() => false));
console.log('Breadcrumb "Choose class" visible:', await page.getByText('Choose class', { exact: true }).isVisible().catch(() => false));

await page.getByRole('button', { name: /^7$/ }).click();
await page.fill('input[type="date"]', '1995-01-01'); // adult -> skips parent consent
await shot('03-setup-filled');

// Back from setup -> goal, confirm state preserved on forward again
await page.getByRole('button', { name: /back/i }).click();
await page.waitForTimeout(400);
console.log('Back returned to goal step:', await page.getByText(/what brings you here/i).isVisible().catch(() => false));
await shot('04-back-to-goal');

await page.getByText(/school subjects/i).click();
await page.waitForTimeout(400);
const dobValue = await page.locator('input[type="date"]').inputValue();
console.log('DOB preserved after back-and-forward:', dobValue);
const classSelected = await page.getByRole('button', { name: /^7$/ }).evaluate((el) => el.className.includes('border-orange-500'));
console.log('Class selection preserved after back-and-forward:', classSelected);
await shot('05-state-preserved-after-back');

// First step Back -> dashboard
await page.getByRole('button', { name: /back/i }).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: /back/i }).click();
await page.waitForTimeout(600);
console.log('First-step Back landed on:', page.url());
await shot('06-first-step-back-to-dashboard');

// Run placement test to confirm the leave-confirm dialog
await page.goto(`${WEB_BASE}/self-learning/start`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
await page.getByText(/school subjects/i).click();
await page.waitForTimeout(400);
await page.getByRole('button', { name: /^7$/ }).click();
await page.fill('input[type="date"]', '1995-01-01');
await page.getByRole('button', { name: /placement test/i }).click();
await page.waitForTimeout(1200);
await shot('07-placement-step');
console.log('Step 4 of 4 visible:', await page.getByText('Step 4 of 4').isVisible().catch(() => false));

await page.getByRole('button', { name: /back/i }).click();
await page.waitForTimeout(400);
await shot('08-leave-test-confirm');
console.log('Leave-test confirm visible:', await page.getByText(/leave the test/i).isVisible().catch(() => false));

await page.getByRole('button', { name: /^stay$/i }).click();
await page.waitForTimeout(300);
console.log('Stayed on placement after Stay click:', await page.getByText('Step 4 of 4').isVisible().catch(() => false));

await page.getByRole('button', { name: /back/i }).click();
await page.waitForTimeout(300);
await page.getByRole('button', { name: /^leave$/i }).click();
await page.waitForTimeout(400);
console.log('Leave returned to class-chooser:', await page.getByText('Step 2 of 4').isVisible().catch(() => false));
await shot('09-left-test-back-to-setup');

// Other 3 self-learning pages: confirm StudentShell + breadcrumb render (path, plans).
await page.goto(`${WEB_BASE}/self-learning/plans`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(700);
await shot('10-plans-page-in-shell');
console.log('Plans page shell sidebar visible:', await page.getByText('RajyaRank').first().isVisible().catch(() => false));
console.log('Plans breadcrumb visible:', await page.getByText('Plans', { exact: true }).isVisible().catch(() => false));

await page.goto(`${WEB_BASE}/self-learning/path`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(700);
await shot('11-path-page-in-shell');
console.log('Path page shell sidebar visible:', await page.getByText('RajyaRank').first().isVisible().catch(() => false));

await browser.close();
console.log('DONE');
