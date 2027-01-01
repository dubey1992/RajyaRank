import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../support/axe';

/** The Academic Head's last credit alert and monthly statements (switch
 *  ai_credit_notices). Needs the API and the admin site, AUTH_DEV_SKIP_MFA=true
 *  on the API, and DATABASE_URL set to the database it uses (a copy). Set
 *  SHOTS to a folder to save pictures and the PDFs. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
const HEAD = 'head@greenvalley.dev';
let admin: APIRequestContext;
let wasOn = false;
let orgId: string;

async function setSwitch(enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/ai_credit_notices`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function openPage(page: Page, lang: 'en' | 'hi') {
  const res = await page.request.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: HEAD, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto(`/${lang}/admin/ai-credits`);
}
// A month no real statement can have, so a sweep can't get in the way.
const MONTHS = ['2020-12', '2020-11'];
const clear = async () => {
  await prisma.aiCreditStatement.deleteMany({ where: { orgId, month: { in: MONTHS } } });
  await prisma.aiCreditAlert.deleteMany({ where: { orgId, month: { in: MONTHS } } });
};

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  admin = await request.newContext();
  expect((await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: PASSWORD } })).ok()).toBe(true);
  wasOn = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[]).find((f) => f.key === 'ai_credit_notices')!.enabled;
  orgId = (await prisma.user.findFirstOrThrow({ where: { email: HEAD }, select: { orgId: true } })).orgId;
  await clear();
  const details = {
    byFeature: [{ feature: 'TUTOR_QUESTION', credits: 1034 }, { feature: 'QUESTION_DRAFT', credits: 150 }, { feature: 'NUDGE_DRAFT', credits: 50 }],
    byBatch: [{ batchId: 'b1', nameHi: 'दारोगा सुबह का बैच', nameEn: 'Inspector morning batch', credits: 1034 }, { batchId: null, nameHi: 'बिना बैच', nameEn: 'No batch', credits: 200 }],
  };
  await prisma.aiCreditStatement.createMany({
    data: [
      { orgId, month: '2020-12', opening: 400, granted: 1000, toppedUp: 500, otherAdded: 0, used: 1234, closing: 666, details, createdAt: new Date('2020-12-31T19:32:00Z') },
      { orgId, month: '2020-11', opening: 0, granted: 1000, toppedUp: 0, otherAdded: 0, used: 600, closing: 400, details: { byFeature: [], byBatch: [] }, createdAt: new Date('2020-11-30T19:31:00Z') },
    ],
  });
  // Newest of this institute's alerts, whatever the sweep has added.
  await prisma.aiCreditAlert.create({ data: { orgId, month: '2020-12', threshold: 80, createdAt: new Date('2099-12-19T06:10:00Z') } });
});
test.afterAll(async () => {
  await setSwitch(wasOn);
  await clear();
  await admin.dispose();
  await prisma.$disconnect();
});

for (const lang of ['en', 'hi'] as const) {
  const L = (h: string, e: string) => (lang === 'hi' ? h : e);
  const section = (page: Page) => page.getByRole('region', { name: L('चेतावनी और मासिक विवरण', 'Alerts and monthly statements') });

  test(`on (${lang}): the Head sees the last alert and downloads a statement`, async ({ page }) => {
    await setSwitch(true);
    await openPage(page, lang);
    const card = section(page);
    await expect(card).toContainText(`${L('80% इस्तेमाल', '80% used')} · 19/12/2099, 11:40`);
    const row = card.getByRole('row', { name: new RegExp(L('दिसंबर 2020', 'December 2020')) });
    await expect(row).toContainText('1,234');
    await expect(row).toContainText('666');
    await card.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await expectNoAxeViolations(page, ['#statements']);
    const [download] = await Promise.all([page.waitForEvent('download'), row.getByRole('button').click()]);
    expect(download.suggestedFilename()).toBe('ai-credits-2020-12.pdf');
    expect(readFileSync((await download.path())!).subarray(0, 5).toString()).toBe('%PDF-');
    if (process.env.SHOTS) {
      await card.screenshot({ path: path.join(process.env.SHOTS, `${test.info().project.name}-${lang}.png`) });
      await page.screenshot({ path: path.join(process.env.SHOTS, `${test.info().project.name}-page-${lang}.png`), fullPage: true });
      await download.saveAs(path.join(process.env.SHOTS, `statement-${lang}.pdf`));
    }
  });
}

test('off: the page works and doesn’t show this part', async ({ page }) => {
  await setSwitch(false);
  await expect(async () => {
    await openPage(page, 'en');
    await expect(page.getByText('Available AI credits')).toBeVisible();
    await expect(page.getByText('Alerts and monthly statements')).toHaveCount(0, { timeout: 500 });
  }).toPass({ timeout: 45_000 });
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${test.info().project.name}-page-off.png`), fullPage: true });
});
