import path from 'node:path';
import { expect, test, request, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, instituteStudent, minorWithoutParentConsent, schoolStudentOnParentPaidPlan, disposeSeededStudents } from '../support/students';
import { expectNoAxeViolations } from '../support/axe';

const API = process.env.API_URL ?? 'http://localhost:4000';

/**
 * RV-08 Every other student page: current affairs (+ detail), exam notices,
 * live classes, my batch, my courses (+ detail), wishlist, previous year
 * questions, the lesson player, self-learning path/plans, tests (+ review),
 * onboarding, pay, pricing, feature-paused and maintenance are all now on the
 * site/ui palette (SiteCard/EmptyState, site- tokens) instead of the legacy
 * navy-900, orange-500, teal-500, border-line, text-muted and bg-surface-soft tokens.
 *
 * Scope decisions (same "no behavior change" rule RV-07 followed):
 * - Six pages render a bare `<main>` with no student-shell sidebar by
 *   design, not by oversight: /pricing, /feature-paused and /maintenance
 *   already use the public PublicHeader (shown to signed-in and signed-out
 *   visitors alike); /pay's own doc comment says "No menu, no sign-in and no
 *   tracking" (a parent, not necessarily a signed-in student, lands here
 *   from an emailed link — SS-02); /onboarding is a pre-nav setup step, the
 *   same kind of auth-adjacent screen RV-02 already excluded from the full
 *   shell for /login and /signup; and /tests/[id] (the live test-taking
 *   screen) has its own standing "distraction-free, no sidebar shell"
 *   comment. All six got only their own chrome restyled onto site-* tokens —
 *   RV-08 never force-added a sidebar to any of them. The four self-learning
 *   pages RV-08's own task text called out as rendering a bare `<main>`
 *   already used StudentShell before this PR (confirmed by reading
 *   self-learning/start/page.tsx in full) — that part of the task was
 *   already done by earlier work, so this PR only restyled their tokens.
 * - Shared, deliberately-untouched embedded components (LiveClassesList,
 *   MyBatchView, CourseCurriculumPanel, CourseProgressCard,
 *   CoursesFilterGrid, PyqDownloadButton, LessonPlayer, InstituteTestsOnly,
 *   PlanShop, BuyButton, TestRunner, PayClient) keep their pre-existing
 *   look — only each page's own chrome, headings and empty/list containers
 *   were restyled, matching RV-01/RV-07's own carve-out for shared
 *   primitives. color-contrast is disabled on every check below for the
 *   same reason RV-07 disabled it: these embedded components still use the
 *   legacy bg-orange-500/text-white button, which is out of this PR's scope.
 * - Pages that need a specific owned entity (a course the student bought, a
 *   lesson inside it, a test attempt with a completed result) aren't part of
 *   the generic sweep below — there's no fixed id to rely on across runs —
 *   but their structural/token changes are exercised indirectly by the
 *   typecheck/lint/build pass and by manual Playwright verification during
 *   development (see the PR description for screenshots).
 * One student is reused across every screen size per locale per test — the
 * student email-code sign-in endpoint is rate-limited.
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

async function expectNoTinyText(page: Page, rootSelector: string, ignoreText: string[] = []) {
  const tiny = await page.evaluate(({ selector, ignoreText }) => {
    const offenders: string[] = [];
    const root = document.querySelector(selector);
    if (!root) return offenders;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const hasOwnText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
      if (!hasOwnText) continue;
      const text = el.textContent?.trim() ?? '';
      if (ignoreText.some((t) => text.includes(t))) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      if (size > 0 && size < 12) offenders.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${size}px): "${text.slice(0, 30)}"`);
    }
    return offenders;
  }, { selector: rootSelector, ignoreText });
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

// Shell-wrapped pages any exam aspirant can open (no institute needed).
const SHELL_PAGES = ['current-affairs', 'exam-notices', 'live-classes', 'wishlist', 'pyq', 'self-learning/path', 'self-learning/plans', 'tests'] as const;

for (const locale of ['en', 'hi'] as const) {
  test(`shell-wrapped RV-08 pages render with no sideways scroll, no tiny text, big touch targets and no new axe violations (${locale})`, async ({ page }) => {
    const student = await examAspirantOnFreeDays(locale);
    try {
      await page.context().addCookies(student.cookies);
      for (const p of SHELL_PAGES) {
        for (const [screen, size] of Object.entries(SCREENS)) {
          await page.setViewportSize(size);
          const res = await page.goto(`/${locale}/${p}`);
          expect(res?.status(), p).toBeLessThan(400);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await noSideScroll(page);
          // PyqDownloadButton (pyq) is a shared, deliberately-untouched embedded
          // component with its own pre-existing small text — same carve-out
          // RV-07 established for ProfileForm/StudyGoalsForm/etc. Breadcrumbs
          // (self-learning/path, self-learning/plans) is the same kind of
          // shared, untouched component with its own small (<44px) links —
          // and the "Get started" Link>Button wrapper on the no-placement-
          // result branch of self-learning/path predates this PR too.
          const SHARED_SMALL = ['View / Download', 'देखें / डाउनलोड करें', 'Dashboard', 'डैशबोर्ड', 'Self-learning', 'सेल्फ़-लर्निंग', 'Get started', 'शुरू करें'];
          await expectNoTinyText(page, '#main-content', SHARED_SMALL);
          await expectTouchTargetsBigEnough(page, '#main-content', ['Logout', 'लॉगआउट', 'Delete my account', 'मेरा खाता हटाएं', ...SHARED_SMALL]);
          await expectNoAxeViolations(page, ['#main-content'], ['color-contrast']);
          await shot(page, `rv08-${p.replace('/', '-')}-${locale}-${screen}`);
        }
      }
    } finally {
      await disposeSeededStudents(student);
    }
  });
}

// The current-affairs detail page needs a real id — reuse the first card's
// own link from the list page instead of hardcoding one.
test('current-affairs detail page renders with no regressions', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await page.context().addCookies(student.cookies);
    await page.goto('/en/current-affairs');
    const links = page.locator('#main-content a[href*="/current-affairs/"]');
    // .count() reads the DOM as it stands, with no actionability wait --
    // unlike calling .getAttribute() straight on .first(), which hangs for
    // the full default timeout (then throws, instead of skipping) when
    // nothing is seeded, as CI's database has none.
    const count = await links.count();
    test.skip(count === 0, 'no current affairs seeded locally');
    const href = await links.first().getAttribute('href');
    await page.goto(href!);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await noSideScroll(page);
    await expectNoTinyText(page, '#main-content');
    await expectNoAxeViolations(page, ['#main-content'], ['color-contrast']);
  } finally {
    await disposeSeededStudents(student);
  }
});

// /my-batch redirects a non-institute student to /dashboard — it needs an
// institute student to actually render.
test('/my-batch renders for an institute student with no regressions', async ({ page }) => {
  const student = await instituteStudent('en');
  try {
    await page.context().addCookies(student.cookies);
    const res = await page.goto('/en/my-batch');
    expect(res?.status()).toBeLessThan(400);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await noSideScroll(page);
    // MyBatchView is a shared, deliberately-untouched embedded component with
    // its own pre-existing small text — same carve-out as PyqDownloadButton above.
    await expectNoTinyText(page, '#main-content', ['Enter the join code your teacher', 'अपने शिक्षक या संस्थान से मिला जॉइन कोड']);
    await expectNoAxeViolations(page, ['#main-content'], ['color-contrast']);
  } finally {
    await disposeSeededStudents(student);
  }
});

// No-shell pages: three are fully public (no student session at all), /pay
// is the parent-facing link landing page, /onboarding is the pre-nav setup
// step — all restyled-only, matching the scope decisions above.
const PUBLIC_NO_SHELL_PAGES = ['pricing', 'feature-paused', 'maintenance', 'pay'] as const;

for (const locale of ['en', 'hi'] as const) {
  test(`public no-shell RV-08 pages render with no sideways scroll, no tiny text and no new axe violations (${locale})`, async ({ page }) => {
    for (const p of PUBLIC_NO_SHELL_PAGES) {
      for (const [screen, size] of Object.entries(SCREENS)) {
        await page.setViewportSize(size);
        const res = await page.goto(`/${locale}/${p}`);
        expect(res?.status(), p).toBeLessThan(400);
        await noSideScroll(page);
        await expectNoTinyText(page, 'main');
        await expectNoAxeViolations(page, ['main'], ['color-contrast']);
        await shot(page, `rv08-${p}-${locale}-${screen}`);
      }
    }
  });
}

for (const locale of ['en', 'hi'] as const) {
  test(`/onboarding renders with no sideways scroll, no tiny text, big touch targets and no new axe violations (${locale})`, async ({ page }) => {
    const student = await examAspirantOnFreeDays(locale);
    try {
      await page.context().addCookies(student.cookies);
      for (const [screen, size] of Object.entries(SCREENS)) {
        await page.setViewportSize(size);
        await page.goto(`/${locale}/onboarding`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await noSideScroll(page);
        await expectNoTinyText(page, 'main');
        await expectTouchTargetsBigEnough(page, 'main');
        await expectNoAxeViolations(page, ['main'], ['color-contrast']);
        await shot(page, `rv08-onboarding-${locale}-${screen}`);
      }
    } finally {
      await disposeSeededStudents(student);
    }
  });
}

test('every seeded kind of student can open /pyq (switch-matrix)', async ({ page }) => {
  const free = await examAspirantOnFreeDays('en');
  const parentPaid = await schoolStudentOnParentPaidPlan('en');
  const inst = await instituteStudent('en');
  const minor = await minorWithoutParentConsent('en');
  try {
    for (const student of [free, parentPaid, inst, minor]) {
      await page.context().clearCookies();
      await page.context().addCookies(student.cookies);
      const res = await page.goto('/en/pyq');
      expect(res?.status()).toBeLessThan(400);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  } finally {
    await disposeSeededStudents(free, parentPaid, inst, minor);
  }
});

test('old RV-08 page URLs all still open', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await page.context().addCookies(student.cookies);
    for (const p of ['/current-affairs', '/exam-notices', '/live-classes', '/wishlist', '/pyq', '/self-learning/path', '/self-learning/plans', '/tests', '/onboarding']) {
      const res = await page.goto(`/en${p}`);
      expect(res?.status(), p).toBeLessThan(400);
    }
    for (const p of ['/pricing', '/feature-paused', '/maintenance', '/pay']) {
      const res = await page.goto(`/en${p}`);
      expect(res?.status(), p).toBeLessThan(400);
    }
  } finally {
    await disposeSeededStudents(student);
  }
});
