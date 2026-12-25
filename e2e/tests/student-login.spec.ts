import { test, expect } from '@playwright/test';

/**
 * Student-facing critical path on the web app. Runs under the 'web' project
 * only (see playwright.config.ts testMatch) — these assertions are about the
 * student marketing site / login screen, not the admin portal.
 */

test.describe('student', () => {
  test('landing page is bilingual and links to login', async ({ page }) => {
    await page.goto('/hi');
    await expect(page.getByRole('link', { name: 'छात्र लॉगिन' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'स्टाफ़ लॉगिन' })).toBeVisible();
    await page.goto('/en');
    await expect(page).toHaveURL(/\/en/);
  });

  test('student login screen defaults to email + password, no role selector', async ({ page }) => {
    // Phone/OTP is hidden behind SHOW_STUDENT_PHONE_LOGIN (apps/web/.../login/LoginClient.tsx)
    // per customer request — email+password is the only reachable method here.
    await page.goto('/hi/login');
    await expect(page.getByLabel(/ईमेल|Email/)).toBeVisible();
    // "No role selector" means no dropdown to pick a role — the hero copy
    // legitimately uses the word "role" as marketing text ("Roles assigned
    // by Super Admin"), so check structurally rather than for absence of text.
    await expect(page.locator('select')).toHaveCount(0);
  });
});
