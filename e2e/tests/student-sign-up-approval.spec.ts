import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';

/** Approval of new student sign-ups on the website (docs/sign-up-approval.md):
 *  sign up, wait, leave a number, get approved, and the page opens by itself.
 *  Needs the API, the website and a seeded database; it turns
 *  student_sign_up_approval and sign_in_options on, and puts both back. 555555
 *  is accepted as a code on a local API only. */
const API = process.env.API_URL ?? 'http://localhost:4000';
const SWITCHES = ['sign_in_options', 'student_sign_up_approval'] as const;
const before: Record<string, boolean> = {};
let admin: APIRequestContext;

const TEXT = {
  hi: {
    note: 'खाता बनाने के बाद हम उसे मंज़ूर करेंगे, फिर आप शुरू कर सकते हैं।',
    name: 'आपका नाम', email: 'ईमेल', send: 'कोड भेजें', code: '6 अंकों का कोड', create: 'खाता बनाएँ',
    waiting: 'आपका खाता अप्रूवल में है', call: 'कॉल करें +91 92053 13831', whatsapp: 'WhatsApp पर लिखें',
    phone: 'मोबाइल नंबर', save: 'नंबर सेव करें', saved: 'नंबर सेव है। हम इसी पर कॉल करेंगे।', badPhone: 'भारत (+91) के नंबर में 10 अंक होते हैं। इसमें 5 हैं।',
    again: 'फिर से देखें', still: 'अभी अप्रूवल बाकी है।', free: 'संस्थान की ज़रूरत नहीं। मुफ़्त शुरू करें।',
    message: (name: string) => `नमस्ते RajyaRank! मैंने RajyaRank पर खाता बनाया है। मेरा नाम ${name} है।`,
  },
  en: {
    note: 'After you sign up, we approve your account and then you can start.',
    name: 'Your name', email: 'Email', send: 'Send code', code: '6-digit code', create: 'Create account',
    waiting: 'Your account is waiting for approval', call: 'Call +91 92053 13831', whatsapp: 'Write on WhatsApp',
    phone: 'Mobile number', save: 'Save number', saved: 'Number saved. We’ll call you on it.', badPhone: 'Numbers for India (+91) have 10 digits. This one has 5.',
    again: 'Check again', still: 'Still waiting for approval.', free: 'No institute needed. Start free.',
    message: (name: string) => `Hello RajyaRank! I have made an account on RajyaRank. My name is ${name}.`,
  },
};
type Locale = keyof typeof TEXT;

async function csrf(ctx: APIRequestContext) {
  const { cookies } = await ctx.storageState();
  return { 'x-csrf-token': cookies.find((c) => c.name === 'rr_csrf')?.value ?? '' };
}
async function setSwitch(key: string, enabled: boolean) {
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: await csrf(admin), data: { enabled } });
  expect(res.status()).toBe(200);
}
const me = async (page: Page) => (await (await page.request.get(`${API}/api/v1/auth/me`)).json()).data as { userId: string; locale: string };
async function decide(page: Page, what: 'approve' | 'reject') {
  const res = await admin.post(`${API}/api/v1/admin/sign-up-approvals/${(await me(page)).userId}/${what}`, { headers: await csrf(admin), data: {} });
  expect(res.ok()).toBe(true);
}
const newEmail = () => `approval-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
async function enterCode(page: Page, t: (typeof TEXT)[Locale], button: string) {
  await page.getByLabel(t.code).fill('555555');
  await page.locator('form').getByRole('button', { name: button, exact: true }).click();
}
async function signUp(page: Page, locale: Locale, name: string, email = newEmail(), query = '') {
  const t = TEXT[locale];
  await page.goto(`/${locale}/signup${query}`);
  await expect(page.getByText(t.note)).toBeVisible();
  await page.getByLabel(t.name).fill(name);
  await page.getByLabel(t.email, { exact: true }).fill(email);
  await page.getByRole('button', { name: t.send }).click();
  await enterCode(page, t, t.create);
  await page.waitForURL(`**/${locale}/waiting`, { timeout: 45_000 });
  return email;
}

test.use({ viewport: { width: 390, height: 844 } });
test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  test.setTimeout(150_000);
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  for (const key of SWITCHES) {
    before[key] = flags.find((f) => f.key === key)!.enabled;
    await setSwitch(key, true);
  }
  // The website keeps each answer for a minute.
  const page = await browser.newPage();
  await expect(async () => {
    await page.goto('/en/signup');
    await expect(page.getByText(TEXT.en.note)).toBeVisible({ timeout: 1000 });
    await expect(page.getByRole('button', { name: TEXT.en.send })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 120_000, intervals: [3000] });
  await page.close();
});
test.afterAll(async () => {
  for (const key of SWITCHES) await setSwitch(key, before[key]!);
  await admin.dispose();
});
test.beforeEach(() => test.setTimeout(120_000));

for (const locale of ['hi', 'en'] as const) {
  test(`${locale}: sign up, wait, leave a number, get approved, and the page opens by itself`, async ({ page }) => {
    const t = TEXT[locale];
    await page.clock.install();
    await page.goto(`/${locale}`);
    await expect(page.getByText(t.free)).toBeVisible();

    await signUp(page, locale, 'Asha Kumari');
    await expect(page.getByRole('heading', { level: 1, name: t.waiting })).toBeVisible();
    await expect(page.getByText('Asha Kumari')).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('link', { name: t.call })).toHaveAttribute('href', 'tel:+919205313831');
    // The name and nothing else about the student, and no second WhatsApp button.
    await expect(page.locator('a[href*="wa.me"]')).toHaveCount(1);
    const href = (await page.getByRole('link', { name: t.whatsapp }).getAttribute('href'))!;
    expect(href).toBe(`https://wa.me/919205313831?text=${encodeURIComponent(t.message('Asha Kumari'))}`);

    await page.getByLabel(t.phone).fill('98765');
    await page.getByRole('button', { name: t.save }).click();
    await expect(page.getByText(t.badPhone)).toBeVisible();
    await page.getByLabel(t.phone).fill('9876543210');
    await page.getByRole('button', { name: t.save }).click();
    await expect(page.getByText(t.saved)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel(t.phone)).toHaveValue('9876543210');
    await expect(page.getByText(t.saved)).toBeVisible();

    await page.getByRole('button', { name: t.again }).click();
    await expect(page.getByText(t.still)).toBeVisible();
    await page.clock.fastForward(31_000);
    await expect(page).toHaveURL(new RegExp(`/${locale}/waiting$`));

    await decide(page, 'approve');
    await page.clock.fastForward(31_000);
    await page.waitForURL(new RegExp(`/${locale}/(start|dashboard|self-learning)`), { timeout: 45_000 });
    await page.goto(`/${locale}/waiting`);
    await expect(page).not.toHaveURL(/waiting/);
  });
}

test('signed-in pages lead to the waiting page and public ones stay open', async ({ page }) => {
  const email = await signUp(page, 'en', 'Ravi', undefined, '?next=%2Fen%2Fpricing');
  for (const path of ['dashboard', 'support', 'revision', 'onboarding', 'tutor', 'my-courses', 'tests/abc']) {
    await page.goto(`/en/${path}`);
    await expect(page, path).toHaveURL(/\/en\/waiting$/);
  }
  for (const path of ['', '/pricing', '/courses', '/exams', '/blog', '/faq', '/contact', '/privacy', '/login', '/my-family']) {
    expect((await page.goto(`/en${path}`))!.status(), path).toBe(200);
    expect(new URL(page.url()).pathname, path).toBe(`/en${path}`);
  }
  // No app menu on a public page: every item in it would lead back to waiting.
  await page.goto('/en/courses');
  await expect(page.locator('a[href="/en/tutor"]')).toHaveCount(0);
  await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await page.waitForURL('**/en/waiting');

  // Google's way back is a redirect to the home route, always in Hindi.
  await page.goto('/hi/dashboard');
  await expect(page).toHaveURL(/\/hi\/waiting$/);

  // Signing in again, with a public page to go back to, still ends up waiting.
  await page.getByRole('button', { name: 'साइन आउट' }).click();
  await page.waitForURL('**/hi/login');
  await page.goto('/en/waiting');
  await expect(page).toHaveURL(/\/en\/login$/);
  await page.goto('/en/login?next=%2Fen%2Fpricing');
  await expect(page.getByText('We approve it, and then you can start.')).toBeVisible();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  await enterCode(page, TEXT.en, 'Sign in');
  await page.waitForURL('**/en/waiting', { timeout: 45_000 });
});

test('the language is remembered, deletion can be asked for, and a rejected student sees so', async ({ page }) => {
  await signUp(page, 'en', 'Meena');
  await page.getByRole('button', { name: 'हिं' }).click();
  await page.waitForURL('**/hi/waiting');
  // Our messages are then in this language too.
  await expect.poll(async () => (await me(page)).locale).toBe('hi');
  await page.getByRole('button', { name: 'EN' }).click();
  await page.waitForURL('**/en/waiting');

  await page.getByRole('button', { name: 'Delete my account' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText('Request received.')).toBeVisible();

  await decide(page, 'reject');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your account hasn’t been opened' })).toBeVisible();
  await expect(page.getByRole('link', { name: TEXT.en.call })).toBeVisible();
  await expect(page.getByRole('link', { name: TEXT.en.whatsapp })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expect(page.getByLabel('Mobile number')).toHaveCount(0);
  await page.goto('/en/dashboard');
  await expect(page).toHaveURL(/\/en\/waiting$/);
});
