import { test, expect } from '@playwright/test';

/**
 * Student-facing critical path on the web app. Runs under the 'web' project
 * only (see playwright.config.ts testMatch) — these assertions are about the
 * student marketing site / login screen, not the admin portal.
 *
 * The suite emulates a mobile viewport (Pixel 5) throughout, so the header's
 * Student/Staff Login links — rendered twice, once for `sm:` and up, once
 * inside the collapsed mobile `<details>` menu — are only reachable here via
 * the mobile menu.
 */

test.describe('student', () => {
  test('landing page is bilingual and links to login', async ({ page }) => {
    await page.goto('/hi');
    // The mobile hamburger is a native <summary> — Chrome's accessibility
    // tree exposes it as role "generic" (its aria-label, not an implicit
    // "button" role), so target it structurally instead of via getByRole.
    // The header's own <summary> is unique on the page (the FAQ accordion
    // further down also uses <details>/<summary>, but outside <header>).
    await page.locator('header summary').click();
    await expect(page.getByRole('link', { name: /छात्र लॉगिन|Student Login/ })).toBeVisible();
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
