import { defineConfig, devices } from '@playwright/test';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'on-first-retry',
    // Emulate a mid-range Android to honor the mobile-first requirement.
    ...devices['Pixel 5'],
    // Use the system-installed Chrome rather than a Playwright-managed
    // download — this sandbox already has one at /usr/bin/google-chrome
    // (shared with the interactive Playwright MCP browser), and `playwright
    // install` needs network/apt access this environment may not have.
    channel: 'chrome',
  },
  projects: [
    // Each spec targets one real app (student web or staff admin) — scoping
    // testMatch per project stops every file running twice (once per
    // project) against the wrong app's baseURL, which was both wasteful and,
    // for specs that mutate shared seed/DB state (bulk-mock-test.spec.ts),
    // actively racy: two workers touching the same rows concurrently caused
    // real timeouts, not just slow runs.
    { name: 'web', testMatch: /(student-login|student-sign-in|student-start|my-subjects|feature-switches|marketing-site|sitemap|tutor-accuracy|tutor-syllabus|tutor-photos-voice|topic-session|student-menu|student-plans|student-free-days|fair-limits|parent-link|any-exam)\.spec\.ts$/, use: { baseURL: WEB } },
    { name: 'admin', testMatch: /(staff-login|bulk-mock-test|support-tickets|student-plans-admin)\.spec\.ts$/, use: { baseURL: ADMIN } },
  ],
});
