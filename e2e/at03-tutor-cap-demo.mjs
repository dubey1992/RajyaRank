import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/at03-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const API_BASE = 'http://localhost:4000/api/v1';
const WEB_BASE = 'http://localhost:3000/en';
const PHONE = `93${Math.floor(10000000 + Math.random() * 89999999)}`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
const page = await ctx.newPage();

await page.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
await page.request.post(`${API_BASE}/auth/student/otp/request`, { data: { phone: PHONE } });
const verify = await page.request.post(`${API_BASE}/auth/student/otp/verify`, { data: { phone: PHONE, code: '555555' } });
console.log('otp verify status:', verify.status());

// Direct hit on the new endpoint itself, through the same session cookies —
// proves GET /agent/tutor-status is live and returns the Free-tier default
// (no self-learning plan, no Plus/Pro) for a brand-new student.
const statusRes = await page.request.get(`${API_BASE}/agent/tutor-status`);
console.log('tutor-status:', statusRes.status(), await statusRes.text());

await page.goto(`${WEB_BASE}/account`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1000);
await page.screenshot({ path: `${SHOT_DIR}/at03-account-tutor-cap.png`, fullPage: true });

await browser.close();
console.log('done');
