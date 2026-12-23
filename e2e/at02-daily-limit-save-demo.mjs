import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/at02-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 700 } });

await page.goto('http://localhost:3001/en/admin/login', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await page.getByRole('textbox', { name: /work email/i }).fill('head@greenvalley.dev');
await page.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await page.locator('button[type="submit"]').click();
await page.waitForTimeout(1200);

await page.goto('http://localhost:3001/en/admin/ai-credits', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1000);

const input = page.locator('input[type="number"]').first();
await input.fill('15');
await page.getByRole('button', { name: /^save$/i }).click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${SHOT_DIR}/at02-daily-limit-saved.png`, fullPage: false });

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1000);
const valueAfterReload = await input.inputValue();
console.log('value after reload:', valueAfterReload);

// restore to default 10 for cleanliness
await input.fill('10');
await page.getByRole('button', { name: /^save$/i }).click();
await page.waitForTimeout(1000);

await browser.close();
console.log('done');
