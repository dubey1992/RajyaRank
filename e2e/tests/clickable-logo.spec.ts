import { expect, test, type Page } from '@playwright/test';
import { disposeSeededStudents, examAspirantOnFreeDays, type SeededStudent } from '../support/students';

/**
 * Clickable logo (web) — the RajyaRank logo is a real link (an <a href>,
 * not a JS-only click handler) everywhere it appears on the student site:
 * a signed-in student's own Dashboard, the home page when signed out, and
 * the home page again for a parent (who was never signed in as a student,
 * so there's no dashboard to send them to). The admin-portal cases live in
 * clickable-logo-admin.spec.ts instead — a baseURL-per-project thing, same
 * as every other spec here (see WEB_SPECS/ADMIN_SPECS in playwright.config).
 *
 * The one deliberate exception, not covered here: the running-test page
 * (/tests/[testVersionId]) already has its own "Exit test" link with no
 * leave-confirmation today, so per this task's own instruction ("If they
 * don't ask today, don't make the logo a link there") its logo stays a
 * plain, non-interactive mark — it needs a full test+section+question
 * fixture to render at all; confirmed instead by reading
 * apps/web/app/[locale]/tests/[testVersionId]/page.tsx, which this PR does
 * not touch.
 */
let student: SeededStudent;
test.beforeAll(async () => {
  student = await examAspirantOnFreeDays('en');
});
test.afterAll(async () => {
  await disposeSeededStudents(student);
});

/** The logo must be a real <a href>, at least 44x44px, with a visible
 *  focus outline on keyboard focus — never a <button>/onClick. */
async function expectRealLogoLink(page: Page, expectedHref: RegExp | string) {
  // The dashboard's shared navContent is reused in both the always-present
  // desktop <aside> and the phone hamburger drawer (hidden unless opened) —
  // :visible picks out whichever one CSS actually shows at this viewport.
  const link = page.locator('a:has(svg[aria-label="RajyaRank"]):visible').first();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', expectedHref);
  const box = await link.boundingBox();
  expect(box, 'logo link has a bounding box').toBeTruthy();
  expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
  await link.focus();
  const outline = await link.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe('none');
}

test('signed-in student: the side-menu logo opens the Dashboard (desktop)', async ({ page, context }) => {
  await context.addCookies(student.cookies);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto('/en/dashboard');
  await expectRealLogoLink(page, /\/en\/dashboard$/);
});

test('signed-in student: the phone header logo opens the Dashboard', async ({ page, context }) => {
  await context.addCookies(student.cookies);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/dashboard');
  await expectRealLogoLink(page, /\/en\/dashboard$/);
});

test('signed out on the login page: the logo opens the home page', async ({ page }) => {
  await page.goto('/en/login');
  const link = page.getByRole('link', { name: 'RajyaRank, go to homepage' }).first();
  await expect(link).toHaveAttribute('href', '/en');
  const box = await link.boundingBox();
  expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
});

test('/signup — the mobile logo also opens the home page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/signup');
  const link = page.getByRole('link', { name: 'RajyaRank, go to homepage' }).first();
  await expect(link).toHaveAttribute('href', '/en');
});

test('public header, signed out: the logo opens the home page', async ({ page }) => {
  await page.goto('/en/courses');
  const link = page.getByRole('link', { name: 'RajyaRank, go to homepage' });
  await expect(link).toHaveAttribute('href', '/en');
});

test('public header, signed in: the logo opens the Dashboard instead of the home page', async ({ page, context }) => {
  // /courses and /exams swap to the full StudentShell for a signed-in
  // student (a different component entirely) — the home page is the one
  // place PublicHeader itself still renders with `me` set, so it's the
  // one that actually exercises PublicHeader's own isStudent branch.
  await context.addCookies(student.cookies);
  await page.goto('/en');
  const link = page.getByRole('link', { name: 'RajyaRank, go to dashboard' });
  await expect(link).toHaveAttribute('href', '/en/dashboard');
});

test('a parent with no account: the logo on /parent-consent opens the home page', async ({ page }) => {
  await page.goto('/en/parent-consent');
  const link = page.getByRole('link', { name: 'RajyaRank, go to homepage' });
  await expect(link).toHaveAttribute('href', '/en');
});

test('a parent with no account: the logo on /parent-progress opens the home page', async ({ page }) => {
  await page.goto('/en/parent-progress');
  const link = page.getByRole('link', { name: 'RajyaRank, go to homepage' });
  await expect(link).toHaveAttribute('href', '/en');
});

test('a parent on the payment-link page: the logo opens the home page', async ({ page }) => {
  await page.goto('/en/pay');
  const link = page.getByRole('link', { name: 'RajyaRank, go to homepage' });
  await expect(link).toHaveAttribute('href', '/en');
});

test('Hindi: the login-page logo label and destination are in Hindi', async ({ page }) => {
  await page.goto('/hi/login');
  const link = page.getByRole('link', { name: 'RajyaRank, होमपेज पर जाएँ' }).first();
  await expect(link).toHaveAttribute('href', '/hi');
});
