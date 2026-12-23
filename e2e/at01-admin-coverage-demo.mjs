import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/at01-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

await page.goto('http://localhost:3001/en/admin/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await page.getByRole('textbox', { name: /work email/i }).fill('content-admin@rajyarank.dev');
await page.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await page.locator('button[type="submit"]').click();
await page.waitForTimeout(1200);

await page.goto('http://localhost:3001/en/admin/exam-syllabus-coverage', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await page.screenshot({ path: `${SHOT_DIR}/at01-admin-coverage.png`, fullPage: true });

await browser.close();
console.log('done');
