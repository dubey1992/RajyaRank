import { test, expect } from '@playwright/test';

/**
 * Student-facing critical path on the web app. Runs under the 'web' project
 * only (see playwright.config.ts testMatch) — these assertions are about the
 * student marketing site / login screen, not the admin portal.
 */

test.describe('student', () => {
  test('landing page is bilingual and links to login', async ({ page }) => {
    await page.goto('/hi');
    await expect(page.locator('header').getByRole('link', { name: 'लॉगिन', exact: true })).toBeVisible();
    await page.goto('/en');
    await expect(page).toHaveURL(/\/en/);
  });

  test('student login screen defaults to email + password, no role selector', async ({ page }) => {
    // With sign_in_options off (apps/web/.../login/LoginClient.tsx's `methods`
    // is then null), email+password is the only reachable method here.
    await page.goto('/hi/login');
    await expect(page.getByLabel(/ईमेल|Email/)).toBeVisible();
    // "No role selector" means no dropdown to pick a role.
    await expect(page.locator('select')).toHaveCount(0);
  });
});
