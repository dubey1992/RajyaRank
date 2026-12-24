// Walks CL-02 (the Head's AI activity log) against a LOCAL stack, by clicking.
// Set DATABASE_URL to the API's own disposable copy (its name must end in
// _test). Adds sample use to the demo institute and puts the switch back.
import { chromium, request } from '@playwright/test';
import { createRequire } from 'node:module';
import fs from 'node:fs';

if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? '')) throw new Error('DATABASE_URL must be a disposable *_test copy');
const { PrismaClient } = createRequire(new URL('../apps/api/package.json', import.meta.url))('@prisma/client');
const db = new PrismaClient();
const API = 'http://localhost:4000/api/v1';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/cl02-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };

const key = 'ai_activity_log';
const before = await db.featureFlag.findUnique({ where: { key } });
const setSwitch = (enabled) => db.featureFlag.upsert({ where: { key }, create: { key, enabled }, update: { enabled, orgIds: [], percent: null } });
const ctx = await request.newContext();
/** The API rereads switches within 30 seconds. */
async function untilSwitchIs(on) {
  for (let i = 0; i < 45; i++) {
    const me = (await (await ctx.get(`${API}/auth/me`)).json()).data;
    if (me.pausedFeatures.includes(key) === !on) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('the switch did not change');
}

const browser = await chromium.launch();
try {
  const org = 'seed-org-greenvalley';
  const { id: ledgerId } = await db.orgAiCreditLedger.findUniqueOrThrow({ where: { orgId: org } });
  const batch = await db.batch.findFirstOrThrow({ where: { orgId: org } }).catch(() => db.batch.findFirstOrThrow());
  const row = (daysAgo, hour, extra) => ({ ledgerId, kind: 'DEBIT', amount: 1, reason: 'demo', createdAt: new Date(Date.now() - daysAgo * 86_400_000 - hour * 3_600_000), ...extra });
  const rows = [];
  for (let d = 0; d < 28; d++) for (let k = 0; k < (d * 7) % 5; k++) rows.push(row(d, k / 10, { action: 'student_tutor', role: 'STUDENT', userId: `gv-student-${1 + (d + k) % 5}`, batchId: batch.id, topicId: k % 2 ? 'seed-topic-fr' : null }));
  for (let d = 0; d < 20; d += 3) rows.push(row(d, 0.5, { action: d % 2 ? 'draft_nudge' : 'draft_questions', role: 'ACADEMIC_HEAD', userId: 'seed-academic_head' }));
  await db.aiCreditTransaction.createMany({ data: rows });

  const login = await ctx.post(`${API}/auth/staff/login`, { data: { workEmail: 'head@greenvalley.dev', password: 'RajyaRank@Dev1' }, headers: { origin: ADMIN } });
  if (!login.ok()) throw new Error(`login ${login.status()}`);
  const c = await browser.newContext({ storageState: await ctx.storageState(), viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
  const page = await c.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  const open = (locale = 'en') => page.goto(`${ADMIN}/${locale}/admin/ai-credits`, { waitUntil: 'networkidle' });

  await setSwitch(false);
  await untilSwitchIs(false);
  await open();
  check('switch off: the page is as before, with no tab', (await page.getByRole('button', { name: 'Activity log' }).count()) === 0 && await page.getByText('Buy a top-up pack').isVisible());

  await setSwitch(true);
  await untilSwitchIs(true);
  await open();
  check('switch on: today’s page is still the first tab', await page.getByText('Buy a top-up pack').isVisible());
  await page.getByRole('button', { name: 'Activity log' }).click();
  const table = page.locator('table');
  const line = table.locator('tbody tr');
  await line.first().waitFor();
  await page.locator('.recharts-bar-rectangle path').first().waitFor();
  const used = async () => Number((await page.getByText('Credits used', { exact: true }).locator('xpath=following-sibling::p').innerText()).replace(/,/g, ''));
  const total = await used();
  check('totals, chart, top people and table are filled', total >= rows.length - 5 && (await line.count()) === Math.min(50, total) && (await page.locator('ol li').count()) >= 5, total);
  await page.locator('.recharts-bar-rectangle path').nth(12).hover();
  await page.screenshot({ path: `${SHOTS}/log-en.png`, fullPage: true });

  /** Does something that changes the filters, and waits for both new answers. */
  const change = async (wants, act) => {
    const answer = (path) => page.waitForResponse((r) => r.request().method() === 'GET' && r.url().includes(`/ai-credits/${path}?`) && wants(new URL(r.url()).searchParams));
    await Promise.all([answer('summary'), answer('activity'), act()]);
    await page.waitForTimeout(150); // React draws them
  };
  await change((q) => q.get('role') === 'ACADEMIC_HEAD', () => page.getByLabel('Role').selectOption('ACADEMIC_HEAD'));
  const headTotal = await used();
  check('filter by role', headTotal > 0 && headTotal < total && (await line.allInnerTexts()).every((t) => t.includes('Academic Head')), headTotal);
  await change((q) => q.get('feature') === 'NUDGE_DRAFT', () => page.getByLabel('Feature').selectOption('NUDGE_DRAFT'));
  check('and by feature', (await used()) > 0 && (await used()) < headTotal && (await line.allInnerTexts()).every((t) => t.includes('Nudge draft')));
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  const csv = fs.readFileSync(await file.path(), 'utf8').trim().split('\r\n');
  check('the CSV has the same rows as the table', csv.length - 1 === (await used()) && csv.slice(1).every((l) => l.includes('Nudge draft')), csv);

  await change((q) => !q.has('role'), () => page.getByLabel('Role').selectOption(''));
  await change((q) => !q.has('feature'), () => page.getByLabel('Feature').selectOption(''));
  await change(() => true, () => page.getByRole('button', { name: '7 days', exact: true }).click());
  check('last 7 days', (await used()) < total && (await used()) > 0, await used());
  await change(() => true, () => page.getByRole('button', { name: '30 days', exact: true }).click());
  await change((q) => q.get('name') === 'ritika', () => page.getByPlaceholder('Search by name…').fill('ritika'));
  check('search by name', (await line.count()) > 0 && (await line.allInnerTexts()).every((t) => t.includes('Ritika Kumari')));
  await change((q) => q.has('userId'), () => line.first().getByRole('button', { name: 'Ritika Kumari' }).click());
  await page.getByRole('heading', { name: 'Ritika Kumari' }).waitFor();
  check('a person’s page: history and daily limit', await page.getByText(/Daily limit: \d+ questions from institute credits/).isVisible());
  await page.screenshot({ path: `${SHOTS}/person-en.png`, fullPage: true });
  await change((q) => !q.has('userId'), () => page.getByRole('button', { name: 'Show everyone' }).click());

  await page.setViewportSize({ width: 390, height: 844 });
  await open('hi');
  await page.getByRole('button', { name: 'गतिविधि लॉग' }).click();
  await line.first().waitFor();
  await page.locator('.recharts-bar-rectangle path').first().waitFor();
  const text = await page.locator('main').last().innerText();
  check('Hindi, on a phone', ['उपयोग हुए क्रेडिट', 'ट्यूटर से सवाल', 'छात्र'].every((t) => text.includes(t)));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check('the phone page does not scroll sideways', wide <= 1, wide);
  await page.screenshot({ path: `${SHOTS}/log-hi-phone.png`, fullPage: true });
  check('no errors on the page', errors.length === 0, errors);
} finally {
  if (before) await db.featureFlag.update({ where: { key }, data: { enabled: before.enabled, orgIds: before.orgIds, percent: before.percent } });
  else await db.featureFlag.deleteMany({ where: { key } });
  await browser.close();
  await db.$disconnect();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
