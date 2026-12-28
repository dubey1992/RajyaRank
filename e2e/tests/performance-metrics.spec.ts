import { expect, request, test, type APIRequestContext } from '@playwright/test';

/** OL-10 part 4: sign-up time, time to the tutor's first reply, and errors
 *  per screen show up on the admin dashboard once the switch is on. Runs
 *  under the 'admin' project (see playwright.config.ts testMatch). */
const API = process.env.API_URL ?? 'http://localhost:4000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const KEY = 'perf_metrics';
let admin: APIRequestContext;
let before: boolean;

async function setSwitch(enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${KEY}`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), `setSwitch: ${await res.text()}`).toBe(true);
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  before = flags.find((f) => f.key === KEY)?.enabled ?? false;
  await setSwitch(true);
  // A fresh, unauthenticated context — not `admin`, which carries the rr_csrf
  // cookie from the login above and would need a matching header for it
  // (CsrfGuard applies regardless of @Public()). Same as a real sign-up/
  // tutor chat/error boundary posting this with no session at all.
  const anon = await request.newContext();
  await anon.post(`${API}/api/v1/client-metrics`, { data: { kind: 'SIGNUP', durationMs: 12_000 } });
  await anon.post(`${API}/api/v1/client-metrics`, { data: { kind: 'TUTOR_FIRST_ANSWER', durationMs: 3_000 } });
  await anon.post(`${API}/api/v1/client-metrics`, { data: { kind: 'SCREEN_ERROR', screen: 'tutor' } });
  await anon.post(`${API}/api/v1/client-metrics`, { data: { kind: 'SCREEN_ERROR', screen: 'tutor' } });
  await anon.dispose();
});
test.afterAll(async () => {
  await setSwitch(before);
  await admin?.dispose();
});

test('shows app performance on the admin dashboard', async ({ page }) => {
  await page.goto(`${ADMIN}/en/admin/login`);
  await page.getByLabel(/Work email/).fill('super-admin@rajyarank.dev');
  await page.getByLabel(/Password/).fill(process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1');
  await page.getByRole('button', { name: /Sign in/ }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 15_000 });

  await expect(page.getByRole('heading', { name: 'App performance' })).toBeVisible();
  await expect(page.getByText(/Sign-up time/)).toBeVisible();
  await expect(page.getByText('12.0s')).toBeVisible();
  await expect(page.getByText(/Tutor.s first reply/)).toBeVisible();
  await expect(page.getByText('3.0s')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'tutor' })).toBeVisible();
});

test('the switch hides the card', async ({ page }) => {
  await setSwitch(false);
  await page.goto(`${ADMIN}/en/admin/login`);
  await page.getByLabel(/Work email/).fill('super-admin@rajyarank.dev');
  await page.getByLabel(/Password/).fill(process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1');
  await page.getByRole('button', { name: /Sign in/ }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'App performance' })).toHaveCount(0);
  await setSwitch(true);
});
