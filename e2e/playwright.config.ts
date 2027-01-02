import { defineConfig, devices } from '@playwright/test';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';

// Each spec targets one real app (student web or staff admin) — scoping
// testMatch per project stops every file running twice (once per project)
// against the wrong app's baseURL, which was both wasteful and, for specs
// that mutate shared seed/DB state (bulk-mock-test.spec.ts), actively racy:
// two workers touching the same rows concurrently caused real timeouts, not
// just slow runs.
const WEB_SPECS = /(student-login|student-sign-in|student-sign-up-approval|student-start|my-subjects|feature-switches|marketing-site|sitemap|tutor-accuracy|tutor-syllabus|tutor-photos-voice|tutor-draft-retry|tutor-answer-check-label|topic-session|student-menu|student-menu-groups-rv09|student-shell-rv01|student-home-rv03|student-learn-rv04|student-topic-tutor-rv05|student-practice-rv06|student-ai-tests-au01|student-ai-tests-au02|student-plans|family-plan|student-free-days|fair-limits|parent-link|any-exam|offline-indicator|student-papers-au05|student-account-rv07|student-remaining-pages-rv08|student-written-answers-au06|clickable-logo)\.spec\.ts$/;
const ADMIN_SPECS = /(staff-login|bulk-mock-test|support-tickets|student-plans-admin|family-plan-admin|performance-metrics|admin-nav-and-topic-names|current-affairs-au08|exam-notices-au09|clickable-logo-admin|student-menus-admin-rv09|super-admin-oversight|shared-courses|live-class-audience|ai-credit-statements|ai-credit-auto-top-up|ai-credit-limits|sign-up-approvals-admin)\.spec\.ts$/;

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'on-first-retry',
    // So a failed CI run's uploaded artifacts show what the page looked like,
    // not just logs — on-failure only, to keep the upload small.
    screenshot: 'only-on-failure',
    // Emulate a mid-range Android to honor the mobile-first requirement.
    ...devices['Pixel 5'],
    // Use the system-installed Chrome rather than a Playwright-managed
    // download — this sandbox already has one at /usr/bin/google-chrome
    // (shared with the interactive Playwright MCP browser), and `playwright
    // install` needs network/apt access this environment may not have.
    channel: 'chrome',
  },
  projects: [
    { name: 'web', testMatch: WEB_SPECS, use: { baseURL: WEB } },
    { name: 'admin', testMatch: ADMIN_SPECS, use: { baseURL: ADMIN } },
    // A second, desktop-width pass of the very same specs (CI's e2e job runs
    // all four projects). A spec that pins its own viewport with test.use
    // (most of the ones with a Claude stand-in do, at 390×844) is
    // unaffected — a spec's own test.use always wins over its project's —
    // but a page that never calls test.use for a phone size (most don't;
    // they rely on the Pixel 5 default above) is now also checked at a wide
    // desktop width.
    { name: 'web-desktop', testMatch: WEB_SPECS, use: { ...devices['Desktop Chrome'], channel: 'chrome', baseURL: WEB, viewport: { width: 1440, height: 900 } } },
    { name: 'admin-desktop', testMatch: ADMIN_SPECS, use: { ...devices['Desktop Chrome'], channel: 'chrome', baseURL: ADMIN, viewport: { width: 1440, height: 900 } } },
  ],
});
