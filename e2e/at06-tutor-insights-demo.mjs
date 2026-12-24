import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/at06-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const ADMIN_BASE = 'http://localhost:3001/en';
const BATCH_ID = process.env.AT06_BATCH_ID;
if (!BATCH_ID) throw new Error('Set AT06_BATCH_ID to the demo batch id printed by at06-setup.mjs.');

async function shot(page, name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
  console.log('shot:', name);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1300, height: 950 } });
const page = await ctx.newPage();

await page.goto(`${ADMIN_BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await page.getByRole('textbox', { name: /work email/i }).fill('head@greenvalley.dev');
await page.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await page.locator('button[type="submit"]').click();
await page.waitForTimeout(1200);

await page.goto(`${ADMIN_BASE}/admin/batches/${BATCH_ID}`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await page.getByRole('button', { name: /attendance|उपस्थिति/i }).click();
await page.waitForTimeout(400);
await shot(page, '01-batch-detail-attendance-tab-with-tutor-insights-link');

await page.goto(`${ADMIN_BASE}/admin/batches/${BATCH_ID}/tutor-insights`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1000);
await shot(page, '02-tutor-insights-page');

const bodyText = await page.textContent('body');
console.log('contains topic title:', bodyText.includes('Indian Polity'));
console.log('contains weak concept:', bodyText.includes('Right to Equality'));
console.log('contains student name:', bodyText.includes('Green Valley Student'));

await browser.close();
