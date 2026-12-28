import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';

/** OL-01 / RV-02: every student has a way in, even when phone codes don't
 *  arrive — Google first, then a code (mobile or email), password at the
 *  bottom. 555555 is accepted as a code on a local API only. */
const API = process.env.API_URL ?? 'http://localhost:4000';
const email = (name: string) => `${name}-${Date.now()}@example.com`;
let admin: APIRequestContext;
let before: boolean;

async function csrf(ctx: APIRequestContext) {
  const { cookies } = await ctx.storageState();
  return { 'x-csrf-token': cookies.find((c) => c.name === 'rr_csrf')?.value ?? '' };
}
async function setSwitch(enabled: boolean) {
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: await csrf(admin), data: { enabled } });
  expect(res.status()).toBe(200);
}
const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Way to sign in' }).getByRole('button', { name });
async function enterCode(page: Page, button = 'Sign in') {
  await page.getByLabel('6-digit code').fill('555555');
  await page.locator('form').getByRole('button', { name: button, exact: true }).click();
  // A new student goes on to choose what to learn.
  await page.waitForURL(/\/en\/(dashboard|self-learning|start)/, { timeout: 45_000 });
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  test.setTimeout(150_000);
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  before = flags.find((f) => f.key === 'sign_in_options')!.enabled;
  await setSwitch(true);
  // The website keeps the answer for a minute.
  const page = await browser.newPage();
  await expect(async () => {
    await page.goto('/en/login');
    await expect(tab(page, 'Email')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 120_000, intervals: [3000] });
  await page.close();
});
test.afterAll(async () => {
  await setSwitch(before);
  await admin.dispose();
});
test.beforeEach(() => test.setTimeout(90_000));

test('a new student signs in with an email code', async ({ page }) => {
  await page.goto('/en/login');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email('ol01'));
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('That code isn’t right')).toBeVisible();
  await enterCode(page);
});

test('a UAE number signs in', async ({ page }) => {
  await page.goto('/en/login');
  await tab(page, 'Mobile number').click();
  await expect(page.getByLabel('Country')).toHaveValue('IN');
  await page.getByLabel('Country').selectOption('AE');
  await page.getByLabel('Mobile number').fill('12345');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Enter a valid mobile number for the country you chose.')).toBeVisible();
  await page.getByLabel('Mobile number').fill(`50${Math.floor(1_000_000 + Math.random() * 8_999_999)}`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText(/\+97150\d{7}/)).toBeVisible();
  await enterCode(page);
});

test('the Create account tab asks for a name, and a child signs up with a parent’s email', async ({ page }) => {
  await page.goto('/en/signup');
  await expect(page.getByRole('button', { name: 'Create account' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Enter your name.')).toBeVisible();

  await page.getByRole('button', { name: 'No email of your own?' }).click();
  await page.getByLabel('Child’s name').fill('Asha');
  await page.getByLabel('Child’s date of birth').fill('2018-05-04');
  await page.getByLabel('Parent’s email').fill(email('parent'));
  await page.getByLabel('Parent’s mobile number').fill('98765 12345');
  await page.getByRole('button', { name: 'Send code' }).click();
  await enterCode(page, 'Create account');
});

test('when no phone code comes in a minute, the other way is offered, then email goes first', async ({ page }) => {
  await page.clock.install();
  await page.goto('/en/login');
  await tab(page, 'Mobile number').click();
  await page.getByLabel('Mobile number').fill(`94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await expect(page.getByText('No code yet?')).toHaveCount(0);
  await page.clock.fastForward(61_000);
  const other = page.getByRole('status').filter({ hasText: 'No code yet?' });
  await expect(other.getByRole('button', { name: 'Email' })).toBeVisible();

  await page.getByRole('button', { name: 'Send the code again' }).click();
  await expect(page.getByText('Send again in')).toBeVisible();
  await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Send the code again' }).click();
  await expect(page.getByText('Phone codes aren’t getting through')).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  // A late code still works.
  await tab(page, 'Mobile number').click();
  await enterCode(page);
});

test('when phone codes can’t be sent, email goes first', async ({ page }) => {
  await page.route('**/auth/student/otp/request', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
  await page.goto('/en/login');
  await tab(page, 'Mobile number').click();
  await page.getByLabel('Mobile number').fill('9412345678');
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('That didn’t work. Try again, or pick another way below.')).toBeVisible();
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByText('Phone codes aren’t getting through')).toBeVisible();
});

test('Google shows only when it is set up, and a password still works', async ({ page }) => {
  const { google } = (await (await page.request.get(`${API}/api/v1/auth/student/methods`)).json()).data;
  await page.goto('/en/login');
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveCount(google ? 1 : 0);
  await page.getByRole('button', { name: 'Sign in with a password' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeVisible();
});
