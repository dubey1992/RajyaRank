import { expect, request, test, type APIRequestContext } from '@playwright/test';

/** UF-03: turning the tutor off hides it on the website and pauses the API
 *  within 30 seconds, without silencing the self-harm reply. */
const API = process.env.API_URL ?? 'http://localhost:4000';
let admin: APIRequestContext;

async function csrf(ctx: APIRequestContext) {
  const { cookies } = await ctx.storageState();
  return { 'x-csrf-token': cookies.find((c) => c.name === 'rr_csrf')?.value ?? '' };
}
async function setTutor(enabled: boolean) {
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/student_tutor`, { headers: await csrf(admin), data: { enabled } });
  expect(res.status()).toBe(200);
}

test.beforeAll(async () => {
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok()).toBe(true);
});
test.afterAll(async () => {
  await setTutor(true);
  await admin.dispose();
});

test('a paused tutor disappears from the website and the API says why', async ({ page }) => {
  test.setTimeout(90_000);
  const phone = `94${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  await page.request.post(`${API}/api/v1/auth/student/otp/request`, { data: { phone } });
  await page.request.post(`${API}/api/v1/auth/student/otp/verify`, { data: { phone, code: '555555' } });
  const ask = async (message: string) => {
    const res = await page.request.post(`${API}/api/v1/agent/chat`, { headers: await csrf(page.request), data: { message } });
    return res.json();
  };
  const tutorLink = page.locator('aside a[href="/en/tutor"]');

  await setTutor(true);
  await page.goto('/en/explore');
  await expect(tutorLink).toHaveCount(1);

  await setTutor(false);
  await expect(async () => {
    expect((await ask('What is a prime number?')).error?.code).toBe('FEATURE_PAUSED');
    await page.goto('/en/explore');
    await expect(tutorLink).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await page.goto('/en/tutor');
  await expect(page.getByRole('heading', { name: /tutor is paused/i })).toBeVisible();
  expect((await ask('I want to kill myself')).data.reply).toContain('14416');
});
