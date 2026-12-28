import { expect, test, request, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, disposeSeededStudents, type SeededStudent } from '../support/students';
import { expectNoAxeViolations } from '../support/axe';

const API = process.env.API_URL ?? 'http://localhost:4000';

/** RV-01's own testing rules, beyond the menu-matrix already covered by
 *  student-menu.spec.ts: no sideways scrolling, no text under 12px, every
 *  control at least 44px, axe with no new violations, and every old URL
 *  still opening. Run against the rebuilt shell itself (StudentShellClient),
 *  not any one page's content — so one representative page per rule is
 *  enough; the menu-matrix spec already covers every persona. */
let student: SeededStudent;
let admin: APIRequestContext;
let signIn: boolean | undefined;
test.beforeAll(async () => {
  // Force sign_in_options on before signing anyone up — another spec in
  // this single-worker e2e run (student-plans.spec.ts) temporarily flips
  // it off for its own test and restores it afterwards, same as
  // student-menu.spec.ts already guards against (CI hit this as a real,
  // if rare, cross-spec race).
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok(), await login.text()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  signIn = flags.find((f) => f.key === 'sign_in_options')?.enabled;
  if (!signIn) {
    const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: { 'x-csrf-token': token }, data: { enabled: true } });
  }
  student = await examAspirantOnFreeDays();
});
test.afterAll(async () => {
  await disposeSeededStudents(student);
  if (signIn === false) {
    const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: { 'x-csrf-token': token }, data: { enabled: false } });
  }
  await admin?.dispose();
});

const SCREENS = { desktop: { width: 1280, height: 1000 }, phone: { width: 390, height: 844 } } as const;

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** Every element with its own direct, visible text is at least 12px —
 *  checked on computed font-size, not source markup, so a className typo
 *  can't hide from this the way it would from a source-only grep. Scoped to
 *  the shell itself (header/aside/bottom nav) — the page body (e.g.
 *  dashboard content) is a different RV task's scope, not RV-01's. */
async function expectNoTinyText(page: Page) {
  const tiny = await page.evaluate(() => {
    const offenders: string[] = [];
    const roots = document.querySelectorAll('header, aside[aria-label], body > div > nav');
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll('*')]) {
        const hasOwnText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
        if (!hasOwnText) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const size = parseFloat(style.fontSize);
        if (size > 0 && size < 12) offenders.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${size}px): "${el.textContent?.trim().slice(0, 30)}"`);
      }
    }
    return offenders;
  });
  expect(tiny).toEqual([]);
}

/** Every link/button the shell itself renders (nav items, header icons,
 *  bottom tabs) is at least 44px in its smaller dimension. */
async function expectTouchTargetsBigEnough(page: Page, root: string) {
  const small = await page.evaluate((rootSelector) => {
    const scope = document.querySelector(rootSelector);
    if (!scope) return [];
    const offenders: string[] = [];
    for (const el of scope.querySelectorAll('a, button')) {
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue; // not rendered (e.g. hidden md:flex on phone)
      if (Math.min(r.width, r.height) < 44) offenders.push(`${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 30)}" (${Math.round(r.width)}x${Math.round(r.height)})`);
    }
    return offenders;
  }, root);
  expect(small).toEqual([]);
}

for (const locale of ['en', 'hi'] as const) {
  for (const [screen, size] of Object.entries(SCREENS)) {
    test(`the shell has no sideways scroll, no tiny text and big-enough touch targets (${locale}, ${screen})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.context().addCookies(student.cookies);
      await page.goto(`/${locale}/dashboard`);
      await noSideScroll(page);
      await expectNoTinyText(page);
      await expectTouchTargetsBigEnough(page, screen === 'phone' ? 'body > div > nav' : 'aside[aria-label]');
    });

    test(`the shell has no new axe violations (${locale}, ${screen})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.context().addCookies(student.cookies);
      await page.goto(`/${locale}/dashboard`);
      await expectNoAxeViolations(page, ['header', 'aside[aria-label]', 'body > div > nav']);
    });
  }
}

test('every old student-area URL still opens (RV-01)', async ({ page }) => {
  await page.context().addCookies(student.cookies);
  for (const path of ['/my-papers', '/wishlist', '/explore', '/my-subjects', '/revision', '/pyq', '/current-affairs', '/account']) {
    const res = await page.goto(`/en${path}`);
    expect(res?.status(), path).toBeLessThan(400);
  }
});

test('/signup still opens Create account directly', async ({ page }) => {
  await page.goto('/en/signup');
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
});

/** User feedback mid-RV-01: the phone header must keep a hamburger menu
 *  too, not rely on the 5-tab bottom bar alone — opening it shows the same
 *  nav groups the desktop side menu has, and it closes on navigation. */
test('the phone hamburger opens the full nav and closes on navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies(student.cookies);
  await page.goto('/en/dashboard');
  const drawer = page.getByRole('complementary', { name: 'Navigation menu' });
  await expect(drawer).toBeHidden();
  await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Live classes', exact: true })).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'RajyaRank AI Tutor', exact: true })).toBeVisible();
  await noSideScroll(page);
  await drawer.getByRole('link', { name: 'Live classes', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/live-classes$/);
  await expect(drawer).toBeHidden();
});
