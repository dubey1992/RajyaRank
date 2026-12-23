import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/sl02-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({ headless: false, slowMo: 100 });

async function shot(page, name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
  console.log('shot:', name);
}

// Super Admin: readiness screen
const adminCtx = await browser.newContext({ viewport: { width: 1300, height: 950 } });
const adminPage = await adminCtx.newPage();
await adminPage.goto('http://localhost:3001/en/admin/login', { waitUntil: 'domcontentloaded' });
await adminPage.waitForTimeout(800);
await adminPage.getByRole('textbox', { name: /work email/i }).fill('content-admin@rajyarank.dev');
await adminPage.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await adminPage.locator('button[type="submit"]').click();
await adminPage.waitForTimeout(1200);
await adminPage.goto('http://localhost:3001/en/admin/self-learning-readiness', { waitUntil: 'domcontentloaded' });
await adminPage.waitForTimeout(800);
await shot(adminPage, '01-admin-readiness-screen');
console.log('Class 7 "Not ready yet" visible:', await adminPage.getByText('Not ready yet').first().isVisible().catch(() => false));

// Student: empty-state message on the start screen (no class ready yet)
const API_BASE = 'http://localhost:4000/api/v1';
const WEB_BASE = 'http://localhost:3000/en';
const PHONE = `92${Math.floor(10000000 + Math.random() * 89999999)}`;
const studentCtx = await browser.newContext({ viewport: { width: 420, height: 900 } });
const studentPage = await studentCtx.newPage();
await studentPage.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
await studentPage.waitForTimeout(500);
const otpReq = await studentPage.request.post(`${API_BASE}/auth/student/otp/request`, { data: { phone: PHONE } });
console.log('otp request status:', otpReq.status());
const otpVerify = await studentPage.request.post(`${API_BASE}/auth/student/otp/verify`, { data: { phone: PHONE, code: '555555' } });
console.log('otp verify status:', otpVerify.status());

await studentPage.goto(`${WEB_BASE}/self-learning/start`, { waitUntil: 'domcontentloaded' });
await studentPage.waitForTimeout(700);
await studentPage.getByText(/school subjects/i).click();
await studentPage.waitForTimeout(500);
await shot(studentPage, '02-no-class-ready-message');
console.log('"No class is ready" message visible:', await studentPage.getByText(/no class is ready/i).isVisible().catch(() => false));
console.log('All class chips disabled (none ready):', await studentPage.getByText('soon').count());

await browser.close();
console.log('DONE');
