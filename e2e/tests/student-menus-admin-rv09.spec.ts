import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../support/axe';

/** RV-09: Platform → Student menus, where a Super Admin chooses which menu
 *  items each age group sees. Needs AUTH_DEV_SKIP_MFA on the API. Run with
 *  DATABASE_URL set to the database the API uses. Set SHOTS to a folder to
 *  save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
let admin: APIRequestContext;
let savedGrid: { grid: object } | null = null;

const csrf = async () => ({ 'x-csrf-token': (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '' });
async function signIn(workEmail: string) {
  const ctx = await request.newContext();
  const login = await ctx.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail, password: PASSWORD } });
  expect(login.ok(), await login.text()).toBe(true);
  return ctx;
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await signIn('super-admin@rajyarank.dev');
  savedGrid = await prisma.studentMenuGrid.findFirst();
  const reset = await admin.post(`${API}/api/v1/admin/student-menu-grid/reset`, { headers: await csrf() });
  expect(reset.ok(), await reset.text()).toBe(true);
});
test.afterAll(async () => {
  if (savedGrid) await admin.put(`${API}/api/v1/admin/student-menu-grid`, { headers: await csrf(), data: savedGrid.grid });
  else await admin?.post(`${API}/api/v1/admin/student-menu-grid/reset`, { headers: await csrf() });
  await admin?.dispose();
  await prisma.$disconnect();
});

test('a Super Admin changes the grid, sees the preview, and goes back to the starting settings', async ({ page, context }) => {
  await context.addCookies((await admin.storageState()).cookies);
  await page.goto('/en/admin/student-menus');
  const box = (item: string) => page.getByRole('checkbox', { name: `${item} — Nursery–UKG`, exact: true });
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const preview = page.locator('section div').filter({ has: page.getByRole('heading', { name: 'Nursery–UKG' }) });
  await expect(save).toBeDisabled();
  await expect(preview.getByRole('listitem')).toHaveText(['Home', 'My subjects', 'Study plan', 'My courses', 'Live classes', 'RajyaRank AI Tutor', 'Me', 'Help']);
  await expectNoAxeViolations(page, ['table', 'section']);
  await shot(page, 'admin-grid-en');

  for (const item of ['My subjects', 'Study plan', 'My courses', 'Live classes']) await box(item).uncheck();
  await expect(page.getByText(/nothing left to learn from: Nursery–UKG/)).toBeVisible();
  await expect(save).toBeDisabled();
  await shot(page, 'admin-grid-blocked');

  for (const item of ['My subjects', 'Study plan', 'My courses', 'Live classes', 'Revision']) await box(item).check();
  await expect(preview.getByText('Revision')).toBeVisible();
  await save.click();
  await expect(page.getByText('Grid saved.')).toBeVisible();
  await page.reload();
  await expect(box('Revision')).toBeChecked();
  expect(await prisma.auditLog.count({ where: { action: 'student_menu_grid.updated' } })).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Back to the starting settings' }).click();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByText('Restored the starting settings.')).toBeVisible();
  await expect(box('Revision')).not.toBeChecked();
});

test('the page is in Hindi too', async ({ page, context }) => {
  await context.addCookies((await admin.storageState()).cookies);
  await page.goto('/hi/admin/student-menus');
  await expect(page.getByRole('checkbox', { name: 'मेरे विषय — नर्सरी–यूकेजी', exact: true })).toBeChecked();
  await expect(page.getByRole('button', { name: 'शुरुआती सेटिंग्स पर लौटें' })).toBeVisible();
  await shot(page, 'admin-grid-hi');
});

test('other staff are refused', async ({ page, context }) => {
  const other = await signIn('content-admin@rajyarank.dev');
  await context.addCookies((await other.storageState()).cookies);
  expect((await other.get(`${API}/api/v1/admin/student-menu-grid`)).status()).toBe(403);
  await page.goto('/en/admin/student-menus');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await other.dispose();
});
