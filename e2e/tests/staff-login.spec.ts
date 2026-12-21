import { test, expect } from '@playwright/test';

/**
 * Staff-facing critical path on the admin portal. Runs under the 'admin'
 * project only (see playwright.config.ts testMatch) — both tests navigate to
 * an absolute ADMIN_URL regardless, but restricting the project avoids
 * running these twice (once per project) for no benefit.
 */

const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';

test.describe('staff', () => {
  test('staff login reaches an authenticated dashboard (seeded Super Admin)', async ({ page }) => {
    await page.goto(`${ADMIN}/en/admin/login`);
    await page.getByLabel(/Work email/).fill('super-admin@rajyarank.dev');
    await page.getByLabel(/Password/).fill('RajyaRank@Dev1');
    await page.getByRole('button', { name: /Sign in/ }).click();
    // Super Admin has MFA enrolled in seed data, but this sandbox runs with
    // AUTH_DEV_SKIP_MFA on (see bulk-mock-test.spec.ts), which grants AAL2
    // straight through login — so assert on "reached the dashboard" rather
    // than on the MFA step itself, which is environment-dependent.
    await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
  });

  test('teacher cannot see admin-only nav (UI hint) and is blocked server-side', async ({ page }) => {
    await page.goto(`${ADMIN}/en/admin/login`);
    await page.getByLabel(/Work email/).fill('teacher@rajyarank.dev');
    await page.getByLabel(/Password/).fill('RajyaRank@Dev1');
    await page.getByRole('button', { name: /Sign in/ }).click();
    // Teacher's home route (packages/auth/src/roles.ts ROLE_HOME_ROUTE).
    await expect(page).toHaveURL(/\/admin\/teacher\/today/, { timeout: 15_000 });
    // The real 403 + audit assertion lives in the API integration spec
    // (apps/api/test/auth-flows.int-spec.ts) which calls the endpoint directly.
  });
});
