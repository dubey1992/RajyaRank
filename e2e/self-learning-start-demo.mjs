import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/self-learning-start-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: false, slowMo: 150 });

async function shot(page, name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png` });
  console.log('shot:', name);
}

const API_BASE = 'http://localhost:4000/api/v1';
const WEB_BASE = 'http://localhost:3000/en';
const PHONE = `91${Math.floor(10000000 + Math.random() * 89999999)}`;

const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
const page = await ctx.newPage();

await page.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);

const otpReq = await page.request.post(`${API_BASE}/auth/student/otp/request`, { data: { phone: PHONE } });
console.log('otp request status:', otpReq.status());
const otpVerify = await page.request.post(`${API_BASE}/auth/student/otp/verify`, { data: { phone: PHONE, code: '555555' } });
console.log('otp verify status:', otpVerify.status());
if (!otpVerify.ok()) throw new Error(`OTP verify failed: ${otpVerify.status()} ${await otpVerify.text()}`);

// Fresh student, never onboarded — /dashboard must redirect to the new goal picker.
await page.goto(`${WEB_BASE}/dashboard`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
console.log('after dashboard, url =', page.url());
await shot(page, '01-goal-picker');

await page.getByText(/school subjects/i).click();
await page.waitForTimeout(600);
await shot(page, '02-setup-school-chips');

// Class 7 should be enabled (local seed has CBSE Classes 5-7); Nur/LKG/UKG/1-4/8-12 disabled "soon".
await page.getByRole('button', { name: /^7$/ }).click();
await page.fill('input[type="date"]', '2015-01-01'); // makes the student a minor -> should hit consent step
await page.waitForTimeout(300);
await shot(page, '03-setup-class7-selected-minor-dob');

await page.getByRole('button', { name: /placement test/i }).click();
await page.waitForTimeout(1000);
await shot(page, '04-after-submit-consent-or-placement');

// Second run through the picker: "I'm a parent" framing (same form, different copy).
await page.goto(`${WEB_BASE}/self-learning/start`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
await page.getByText(/i'm a parent/i).click();
await page.waitForTimeout(600);
await shot(page, '05-setup-parent-framing');

// Third run: "Government job exams" should bounce straight to /onboarding.
await page.goto(`${WEB_BASE}/self-learning/start`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
await page.getByText(/government job exams/i).click();
await page.waitForTimeout(800);
console.log('after exam goal click, url =', page.url());
await shot(page, '06-exam-goal-redirects-to-onboarding');

console.log('DONE', PHONE);
await ctx.close();
await browser.close();
