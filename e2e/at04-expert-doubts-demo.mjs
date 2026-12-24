import { chromium } from '@playwright/test';
import fs from 'node:fs';

const SHOT_DIR = 'C:/Users/abhis/.rajyarank-devsvc/at04-shots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const API_BASE = 'http://localhost:4000/api/v1';
const WEB_BASE = 'http://localhost:3000/en';
const ADMIN_BASE = 'http://localhost:3001/en';

async function shot(page, name) {
  await page.screenshot({ path: `${SHOT_DIR}/${name}.png`, fullPage: true });
  console.log('shot:', name);
}

async function csrfHeaders(context) {
  const cookies = await context.cookies();
  const csrf = cookies.find((c) => c.name === 'rr_csrf');
  return csrf ? { 'x-csrf-token': csrf.value } : {};
}

const browser = await chromium.launch();

// Independent student — asks a doubt with no institute.
const indepCtx = await browser.newContext({ viewport: { width: 420, height: 900 } });
const indepPage = await indepCtx.newPage();
const indepPhone = `94${Math.floor(10000000 + Math.random() * 89999999)}`;
await indepPage.goto(`${WEB_BASE}/login`, { waitUntil: 'domcontentloaded' });
await indepPage.waitForTimeout(500);
await indepPage.request.post(`${API_BASE}/auth/student/otp/request`, { data: { phone: indepPhone } });
await indepPage.request.post(`${API_BASE}/auth/student/otp/verify`, { data: { phone: indepPhone, code: '555555' } });

const createRes = await indepPage.request.post(`${API_BASE}/student/doubts`, { data: { bodyText: 'What is the capital of Bihar?' }, headers: await csrfHeaders(indepCtx) });
const created = await createRes.json();
console.log('independent doubt created:', createRes.status(), JSON.stringify(created.data ?? created));
const doubtId = (created.data ?? created).id;
const doubtOrgId = (created.data ?? created).orgId;
console.log('doubt orgId (expect null):', doubtOrgId);

await indepPage.goto(`${WEB_BASE}/doubts`, { waitUntil: 'domcontentloaded' });
await indepPage.waitForTimeout(1000);
await shot(indepPage, '01-independent-student-doubts-page-before-reply');

// Platform "expert" staffer (content-admin@rajyarank.dev — no orgId) — sees
// the queue, replies to the independent doubt. Logging in via the real admin
// login form (not a raw API call) so the screenshot shows the genuine UI.
const expertCtx = await browser.newContext({ viewport: { width: 1300, height: 950 } });
const expertPage = await expertCtx.newPage();
await expertPage.goto(`${ADMIN_BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
await expertPage.waitForTimeout(800);
await expertPage.getByRole('textbox', { name: /work email/i }).fill('content-admin@rajyarank.dev');
await expertPage.getByRole('textbox', { name: /password/i }).fill('RajyaRank@Dev1');
await expertPage.locator('button[type="submit"]').click();
await expertPage.waitForTimeout(1200);
await expertPage.goto(`${ADMIN_BASE}/admin/doubts`, { waitUntil: 'domcontentloaded' });
await expertPage.waitForTimeout(1000);
await shot(expertPage, '02-expert-queue-shows-independent-doubt');

const queueRes = await expertPage.request.get(`${API_BASE}/staff/doubts`);
const queue = (await queueRes.json()).data ?? [];
console.log('expert queue size:', queue.length, 'contains our doubt:', queue.some((d) => d.id === doubtId));
console.log('expert queue has any orgId !== null (should be none):', queue.some((d) => d.orgId !== null));

const replyRes = await expertPage.request.post(`${API_BASE}/staff/doubts/${doubtId}/replies`, { data: { bodyText: 'Patna is the capital of Bihar.' }, headers: await csrfHeaders(expertCtx) });
console.log('expert reply status:', replyRes.status());

// Independent student refreshes and sees the reply + expected-reply-time copy.
await indepPage.goto(`${WEB_BASE}/doubts`, { waitUntil: 'domcontentloaded' });
await indepPage.waitForTimeout(1000);
await shot(indepPage, '03-independent-student-sees-expert-reply');

await browser.close();
console.log('done');
