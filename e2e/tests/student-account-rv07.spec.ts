import path from 'node:path';
import { expect, test, request, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, instituteStudent, minorWithoutParentConsent, schoolStudentOnParentPaidPlan, disposeSeededStudents } from '../support/students';
import { expectNoAxeViolations } from '../support/axe';

const API = process.env.API_URL ?? 'http://localhost:4000';

/**
 * RV-07 Me, notifications and help: /account is now grouped as the Me board's
 * MY PLAN / MY STUDY / ACCOUNT / HELP, with three links that weren't on this
 * page before (Notifications, My doubts, Help and support) plus a link to
 * Explore relabelled "All features". /notifications, /support, /doubts,
 * /explore and /explore/all were restyled onto the shared site/ui pieces.
 * Shell-level checks (menu matrix for Tests/My batch, hamburger, old-URL
 * survival of the shell itself) are student-shell-rv01.spec.ts's job; this
 * spec covers what RV-07 itself changed. The embedded forms (ProfileForm,
 * StudyGoalsForm, ChangePhoneForm, MyPlan, the doubt/ticket submit forms, …)
 * keep their pre-existing look — RV-07 only restyled each page's own chrome,
 * groupings and empty states, not shared admin-common primitives or other
 * pages' bg-orange-500 buttons — so axe/touch-target checks on /account are
 * scoped to the new HELP list, and color-contrast is disabled for the
 * page-smoke sweep below (it only ever flags those untouched buttons).
 * One student is reused across both screen sizes per test — the student
 * email-code sign-in endpoint is rate-limited, and this file already runs
 * many sign-ins in the same single-worker e2e run as every other spec.
 */
let admin: APIRequestContext;
let signIn: boolean | undefined;
test.beforeAll(async () => {
  // Force sign_in_options on before signing anyone up — another spec in
  // this single-worker e2e run (student-plans.spec.ts) temporarily flips
  // it off for its own test and restores it afterwards, same as
  // student-shell-rv01.spec.ts and student-menu.spec.ts already guard
  // against (CI hit this as a real, if rare, cross-spec race — and hits it
  // every time if a spec forgets this, since sign_in_options defaults off).
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok(), await login.text()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  signIn = flags.find((f) => f.key === 'sign_in_options')?.enabled;
  if (!signIn) {
    const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: { 'x-csrf-token': token }, data: { enabled: true } });
  }
});
test.afterAll(async () => {
  if (signIn === false) {
    const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: { 'x-csrf-token': token }, data: { enabled: false } });
  }
  await admin?.dispose();
});

const SCREENS = { desktop: { width: 1280, height: 1000 }, phone: { width: 390, height: 844 } } as const;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

async function expectNoTinyText(page: Page, rootSelector: string) {
  const tiny = await page.evaluate((selector) => {
    const offenders: string[] = [];
    const root = document.querySelector(selector);
    if (!root) return offenders;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const hasOwnText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
      if (!hasOwnText) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      if (size > 0 && size < 12) offenders.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${size}px): "${el.textContent?.trim().slice(0, 30)}"`);
    }
    return offenders;
  }, rootSelector);
  expect(tiny).toEqual([]);
}

async function expectTouchTargetsBigEnough(page: Page, rootSelector: string, ignoreText: string[] = []) {
  const small = await page.evaluate(({ selector, ignoreText }) => {
    const scope = document.querySelector(selector);
    if (!scope) return [];
    const offenders: string[] = [];
    for (const el of scope.querySelectorAll('a, button')) {
      const text = el.textContent?.trim() ?? '';
      if (ignoreText.some((t) => text.includes(t))) continue;
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (Math.min(r.width, r.height) < 44) offenders.push(`${el.tagName.toLowerCase()} "${text.slice(0, 30)}" (${Math.round(r.width)}x${Math.round(r.height)})`);
    }
    return offenders;
  }, { selector: rootSelector, ignoreText });
  expect(small).toEqual([]);
}

for (const locale of ['en', 'hi'] as const) {
  test(`/account's new HELP links render with no sideways scroll, no tiny text, big touch targets and no new axe violations (${locale})`, async ({ page }) => {
    const student = await examAspirantOnFreeDays(locale);
    try {
      await page.context().addCookies(student.cookies);
      for (const [screen, size] of Object.entries(SCREENS)) {
        await page.setViewportSize(size);
        await page.goto(`/${locale}/account`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

        // Scoped to #main-content — the desktop shell header has its own
        // bell icon link also labelled "Notifications"/"सूचनाएँ".
        const main = page.locator('#main-content');
        const notifications = main.getByRole('link', { name: locale === 'hi' ? 'सूचनाएँ' : 'Notifications' });
        const doubts = main.getByRole('link', { name: locale === 'hi' ? 'मेरे सवाल' : 'My doubts' });
        const support = main.getByRole('link', { name: locale === 'hi' ? 'सहायता और सपोर्ट' : 'Help and support' });
        const explore = main.getByRole('link', { name: locale === 'hi' ? 'सभी सुविधाएँ' : 'All features' });
        await expect(notifications).toBeVisible();
        await expect(doubts).toBeVisible();
        await expect(support).toBeVisible();
        await expect(explore).toBeVisible();
        await expect(notifications).toHaveAttribute('href', `/${locale}/notifications`);
        await expect(doubts).toHaveAttribute('href', `/${locale}/doubts`);
        await expect(support).toHaveAttribute('href', `/${locale}/support`);
        await expect(explore).toHaveAttribute('href', `/${locale}/explore`);

        await noSideScroll(page);
        await expectNoTinyText(page, 'main');
        // LogoutButton/DeleteAccountSection are pre-existing, untouched
        // shared components (same carve-out as the axe check below) —
        // their own small buttons aren't this PR's touch targets to fix.
        await expectTouchTargetsBigEnough(page, 'main', ['Logout', 'लॉगआउट', 'Delete my account', 'मेरा खाता हटाएं']);
        // color-contrast disabled: ProfileForm/StudyGoalsForm/ChangePhoneForm
        // keep their pre-existing bg-orange-500 submit buttons — RV-07 only
        // restyled this page's own chrome and groupings, not shared,
        // deliberately-untouched embedded forms (same carve-out as the page
        // sweep above and as RV-01 established for admin-common primitives).
        await expectNoAxeViolations(page, ['main'], ['color-contrast']);
        await shot(page, `rv07-account-${locale}-${screen}`);
      }
    } finally {
      await disposeSeededStudents(student);
    }
  });
}

const PAGES = ['notifications', 'support', 'doubts', 'explore', 'explore/all'] as const;
const EMPTY_STATE: Partial<Record<(typeof PAGES)[number], string>> = {
  notifications: 'New notifications will appear here.',
  support: 'Use the form to send your first ticket.',
  doubts: 'Ask your first doubt from the form on the right.',
};

for (const locale of ['en', 'hi'] as const) {
  test(`/notifications, /support, /doubts, /explore and /explore/all render with no sideways scroll, no tiny text and no new axe violations (${locale})`, async ({ page }) => {
    const student = await examAspirantOnFreeDays(locale);
    try {
      await page.context().addCookies(student.cookies);
      for (const p of PAGES) {
        for (const [screen, size] of Object.entries(SCREENS)) {
          await page.setViewportSize(size);
          const res = await page.goto(`/${locale}/${p}`);
          expect(res?.status(), p).toBeLessThan(400);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          if (locale === 'en' && EMPTY_STATE[p]) await expect(page.getByText(EMPTY_STATE[p]!)).toBeVisible();
          await noSideScroll(page);
          await expectNoTinyText(page, 'main');
          // color-contrast/select-name disabled: they only ever flag
          // pre-existing, untouched embedded forms (e.g. support/composer.tsx's
          // category <select> and its bg-orange-500 submit button), same
          // shared-untouched-primitive carve-out axe.ts documents.
          await expectNoAxeViolations(page, ['main'], ['color-contrast', 'select-name']);
          await shot(page, `rv07-${p.replace('/', '-')}-${locale}-${screen}`);
        }
      }
    } finally {
      await disposeSeededStudents(student);
    }
  });
}

test('every seeded kind of student can open /account (switch-matrix)', async ({ page }) => {
  const free = await examAspirantOnFreeDays('en');
  const parentPaid = await schoolStudentOnParentPaidPlan('en');
  const inst = await instituteStudent('en');
  const minor = await minorWithoutParentConsent('en');
  try {
    for (const student of [free, parentPaid, inst, minor]) {
      await page.context().clearCookies();
      await page.context().addCookies(student.cookies);
      const res = await page.goto('/en/account');
      expect(res?.status()).toBeLessThan(400);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // Scoped to #main-content — the sidebar nav has its own standing
      // "My doubts" link too (student-menu.ts), same as the HELP-links
      // test above already scopes for this exact reason.
      await expect(page.locator('#main-content').getByRole('link', { name: 'My doubts' })).toHaveAttribute('href', '/en/doubts');
    }
  } finally {
    await disposeSeededStudents(free, parentPaid, inst, minor);
  }
});

test('old /account, /notifications, /support, /doubts, /explore and /explore/all URLs all still open', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await page.context().addCookies(student.cookies);
    for (const p of ['/account', '/notifications', '/support', '/doubts', '/explore', '/explore/all']) {
      const res = await page.goto(`/en${p}`);
      expect(res?.status(), p).toBeLessThan(400);
    }
  } finally {
    await disposeSeededStudents(student);
  }
});
