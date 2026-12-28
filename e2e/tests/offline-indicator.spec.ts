import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext } from '@playwright/test';
import { disposeSeededStudents, examAspirantOnFreeDays } from '../support/students';

/** OL-10 part 3: a clear "You're offline" line shows up while the device has
 *  no network, and goes away once it's back — behind its own switch, off by
 *  default. 555555 is accepted as a code on a local API only. Run with
 *  DATABASE_URL set to the database the API uses. */
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEY = 'offline_indicator';
let admin: APIRequestContext;
let before: boolean;
let signInBefore: boolean;

async function setSwitch(key: string, enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), `setSwitch(${key}): ${await res.text()}`).toBe(true);
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  before = flags.find((f) => f.key === KEY)?.enabled ?? false;
  signInBefore = flags.find((f) => f.key === 'sign_in_options')?.enabled ?? false;
  // Email-code sign-in (students.ts's seed helper) is itself behind a switch.
  await setSwitch('sign_in_options', true);
});
test.afterAll(async () => {
  await setSwitch(KEY, before);
  await setSwitch('sign_in_options', signInBefore);
  await admin?.dispose();
});

// role="status" doesn't take its accessible name from its own text content
// (ARIA naming rules give that role "name from author" only, via aria-label),
// so match it by role plus visible text instead of getByRole's `name` filter.
const offlineBanner = (page: import('@playwright/test').Page) => page.getByRole('status').filter({ hasText: /offline/i });

test('shows and clears a "You\'re offline" line once the switch is on', async ({ page }) => {
  await setSwitch(KEY, true);
  const student = await examAspirantOnFreeDays();
  await page.context().addCookies(student.cookies as Parameters<BrowserContext['addCookies']>[0]);
  await page.goto('/en/dashboard');
  await expect(offlineBanner(page)).toHaveCount(0);

  await page.context().setOffline(true);
  await expect(offlineBanner(page)).toBeVisible({ timeout: 6000 });

  await page.context().setOffline(false);
  await expect(offlineBanner(page)).toHaveCount(0, { timeout: 6000 });
  await disposeSeededStudents(student);
});

test('stays off the screen with the switch off', async ({ page }) => {
  await setSwitch(KEY, false);
  const student = await examAspirantOnFreeDays();
  await page.context().addCookies(student.cookies as Parameters<BrowserContext['addCookies']>[0]);
  await page.goto('/en/dashboard');

  await page.context().setOffline(true);
  // No `wait` to prove a negative — the banner, if it were going to render,
  // mounts with the rest of the page; give layout a beat then assert.
  await page.waitForTimeout(300);
  await expect(offlineBanner(page)).toHaveCount(0);

  await page.context().setOffline(false);
  await disposeSeededStudents(student);
});
