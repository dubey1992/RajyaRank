import { expect, request, test, type APIRequestContext, type BrowserContext } from '@playwright/test';

/**
 * Clickable logo (admin) — a signed-in staff member's logo opens their own
 * role's dashboard (me.homeRoute, via SideNav's new homeHref prop), the
 * sign-in page opens itself, and the 404 page opens /admin/dashboard. The
 * student-site cases live in clickable-logo.spec.ts instead (different
 * baseURL/project — see WEB_SPECS/ADMIN_SPECS in playwright.config.ts).
 */
const API = process.env.API_URL ?? 'http://localhost:4000';
const STAFF_PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';

let superAdmin: APIRequestContext;
let teacher: APIRequestContext;

test.beforeAll(async () => {
  superAdmin = await request.newContext();
  const a = await superAdmin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: STAFF_PASSWORD } });
  expect(a.ok(), await a.text()).toBe(true);
  teacher = await request.newContext();
  const t = await teacher.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'teacher@rajyarank.dev', password: STAFF_PASSWORD } });
  expect(t.ok(), await t.text()).toBe(true);
});
test.afterAll(async () => {
  await superAdmin?.dispose();
  await teacher?.dispose();
});

async function staffCookies(ctx: APIRequestContext) {
  return (await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0];
}

test('Super Admin: the admin logo opens /admin/dashboard', async ({ page, context }) => {
  await context.addCookies(await staffCookies(superAdmin));
  await page.goto('/en/admin/dashboard');
  const link = page.getByRole('link', { name: 'RajyaRank, go to dashboard' }).first();
  await expect(link).toHaveAttribute('href', '/en/admin/dashboard');
  const box = await link.boundingBox();
  expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
});

test('Teacher: the admin logo opens their own role dashboard, not /admin/dashboard', async ({ page, context }) => {
  await context.addCookies(await staffCookies(teacher));
  await page.goto('/en/admin/teacher/today');
  const link = page.getByRole('link', { name: 'RajyaRank, go to dashboard' }).first();
  await expect(link).toHaveAttribute('href', '/en/admin/teacher/today');
});

test('admin sign-in page: the logo opens the sign-in page itself', async ({ page }) => {
  await page.goto('/en/admin/login');
  const link = page.getByRole('link', { name: 'RajyaRank, go to staff login page' }).first();
  await expect(link).toHaveAttribute('href', '/en/admin/login');
});

test('admin 404: the logo opens /admin/dashboard', async ({ page }) => {
  await page.goto('/en/admin/this-page-does-not-exist');
  const link = page.getByRole('link', { name: 'RajyaRank, go to dashboard' }).first();
  await expect(link).toHaveAttribute('href', '/en/admin/dashboard');
});

test('Hindi: a Super Admin sees the Hindi dashboard label', async ({ page, context }) => {
  await context.addCookies(await staffCookies(superAdmin));
  await page.goto('/hi/admin/dashboard');
  const link = page.getByRole('link', { name: 'RajyaRank, डैशबोर्ड पर जाएँ' }).first();
  await expect(link).toHaveAttribute('href', '/hi/admin/dashboard');
});
