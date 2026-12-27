import { createHash, createHmac, randomBytes } from 'node:crypto';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** One student plan: buying, the account card, a parent's link, and the pages
 *  that show prices. No real payment: start the API with
 *  `node -r ./e2e/razorpay-stand-in.cjs` and RAZORPAY_KEY_ID=rzp_test_local
 *  RAZORPAY_KEY_SECRET=local. Run with DATABASE_URL set to the database the API
 *  uses. Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const OURS = ['one_student_plan', 'self_learning', 'sign_in_options', 'parent_pays'];
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let exam: { nameEn: string; nameHi: string };

async function send(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => send(admin, 'put', `admin/feature-flags/${key}`, { enabled });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

async function student(name: string, profile: object = {}) {
  const email = `plan-${name}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await send(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale: 'en' });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), classLevel: '7', ...profile } });
  // Free days have their own spec, student-free-days. Here they are over.
  const over = { startsAt: new Date(Date.now() - 40 * 86_400_000), endsAt: new Date(Date.now() - 86_400_000) };
  await prisma.studentFreeDays.upsert({ where: { userId: id }, update: over, create: { userId: id, ...over } });
  return { id, ctx, cookies: (await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0] };
}
/** Razorpay's window, paid the moment it opens. Keeps what it was given. */
async function payAtOnce(page: Page) {
  await page.exposeFunction('signFor', (order: string, payment: string) => createHmac('sha256', 'local').update(`${order}|${payment}`).digest('hex'));
  await page.addInitScript(() => {
    (window as any).Razorpay = class {
      constructor(private o: any) {}
      async open() {
        sessionStorage.setItem('opened', JSON.stringify({ amount: this.o.amount, order: this.o.order_id, subscription: this.o.subscription_id }));
        const id = `pay_${Date.now()}`;
        this.o.handler({ razorpay_payment_id: id, razorpay_signature: await (window as any).signFor(this.o.order_id, id) });
      }
    };
  });
}
const opened = async (page: Page) => JSON.parse((await page.evaluate(() => sessionStorage.getItem('opened'))) ?? 'null');

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  admin = await request.newContext();
  await send(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => OURS.includes(f.key));
  for (const key of OURS) await setSwitch(key, true);
  [exam] = (await (await admin.get(`${API}/api/v1/self-learning/plans/exams`)).json()).data;
  expect(exam, 'the database needs one published RajyaRank course').toBeTruthy();
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
});

const W = {
  en: { choose: 'Choose this plan', total: 'Total you pay, taxes included', autopay: /Turn on autopay/, picker: 'Which exam or subject', months: '3 months', done: 'Payment received. Thank you.', none: 'Choose one exam or one school subject.', charged: /Nothing is charged by itself/, mine: 'My plan', see: 'See plans', subject: 'Maths' },
  hi: { choose: 'यह प्लान लें', total: 'कुल भुगतान, टैक्स सहित', autopay: /ऑटोपे चालू करें/, picker: 'कौन सी परीक्षा या विषय', months: '3 महीने', done: 'भुगतान हो गया। धन्यवाद।', none: 'एक परीक्षा या एक विषय चुनें।', charged: /अपने आप कोई पैसा नहीं कटेगा/, mine: 'मेरा प्लान', see: 'प्लान देखें', subject: 'गणित' },
} as const;
for (const locale of ['en', 'hi'] as const) {
  test(`Subject, then Class or Exam, are bought and shown on one account card (${locale})`, async ({ page }) => {
    const w = W[locale];
    const me = await student(`buy-${locale}`);
    const plans = await prisma.studentSubscriptionPlan.findMany();
    const by = (code: string) => plans.find((p: any) => p.code === code);
    const name = (code: string) => (locale === 'hi' ? by(code).nameHi : by(code).nameEn);
    await payAtOnce(page);
    await page.context().addCookies(me.cookies);

    await page.goto(`/${locale}/account`);
    await expect(page.getByRole('heading', { name: w.mine, exact: true })).toHaveCount(1);
    await expect(page.getByText(/My entitlements|Self-learning plan|मेरी सदस्यताएँ/)).toHaveCount(0);
    await shot(page, `account-none-${locale}`);
    await page.getByRole('link', { name: w.see, exact: true }).click();

    // Every card shows its price, and Family isn't sold yet.
    const card = (code: string) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: name(code), exact: true }) });
    await expect(card('SUBJECT').getByText(`₹${by('SUBJECT').priceMonthlyMinor / 100}`)).toBeVisible();
    await expect(card('FAMILY')).toHaveCount(0);
    await noSideScroll(page);
    await shot(page, `plans-${locale}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await noSideScroll(page);
    await shot(page, `plans-wide-${locale}`);
    await page.setViewportSize({ width: 390, height: 844 });

    // Subject: something must be picked, and autopay is off unless ticked.
    await card('SUBJECT').getByRole('button', { name: w.choose }).click();
    await expect(page.getByRole('checkbox', { name: w.autopay })).not.toBeChecked();
    await page.getByRole('radio', { name: new RegExp(`^${w.months}`) }).check();
    await expect(page.getByText(`₹${by('SUBJECT').priceQuarterlyMinor / 100}`, { exact: true })).toBeVisible();
    const pay = page.getByRole('button', { name: /₹/ });
    await pay.click();
    await expect(page.getByText(w.none)).toBeVisible();
    expect(await opened(page)).toBeNull();
    await page.getByLabel(w.picker).selectOption({ label: w.subject });
    await noSideScroll(page);
    await shot(page, `checkout-${locale}`);
    await pay.click();
    await expect(page.getByText(w.done)).toBeVisible();
    expect((await opened(page)).amount).toBe(by('SUBJECT').priceQuarterlyMinor);
    await expect(page.getByText(`${name('SUBJECT')} (${w.subject})`).first()).toBeVisible();
    await expect(page.getByText(w.charged)).toBeVisible();

    const next = new RegExp(`(Next plan|अगला प्लान): ${name('CLASS')}`);
    // Class or Exam, bought early, waits for the first plan to end.
    await page.getByRole('radio', { name: w.months, exact: true }).check();
    await card('CLASS').getByRole('button', { name: w.choose }).click();
    await expect(page.getByRole('checkbox', { name: w.autopay })).toHaveCount(0);
    await page.getByRole('button', { name: /₹/ }).click();
    await expect(page.getByText(next)).toBeVisible();
    expect((await opened(page)).amount).toBe(by('CLASS').priceQuarterlyMinor);
    await shot(page, `plans-bought-${locale}`);
    await page.goto(`/${locale}/account`);
    await expect(page.getByText(next)).toBeVisible();
    await noSideScroll(page);
    await shot(page, `account-plan-${locale}`);
    const bought = await prisma.studentPlanPurchase.findMany({ where: { userId: me.id } });
    expect(bought).toHaveLength(2);
    await me.ctx.dispose();
  });
}

test('Class or Exam bought first starts at once', async ({ page }) => {
  const me = await student('class');
  await payAtOnce(page);
  await page.context().addCookies(me.cookies);
  const klass = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'CLASS' } });
  await page.goto('/en/self-learning/plans?plan=CLASS&months=12');
  await expect(page.getByText('Your plan starts as soon as you pay.')).toBeVisible();
  await page.getByRole('button', { name: /^Pay ₹/ }).click();
  await expect(page.getByText('Payment received. Thank you.')).toBeVisible();
  expect((await opened(page)).amount).toBe(klass.priceAnnualMinor);
  const sub = await prisma.studentSubscription.findUniqueOrThrow({ where: { userId: me.id } });
  expect([sub.planId, sub.status]).toEqual([klass.id, 'ACTIVE']);
  await me.ctx.dispose();
});

test('a student under 18 asks a parent, who can choose another length', async ({ page, browser }) => {
  const me = await student('child', { dateOfBirth: new Date('2014-05-04'), isMinor: true });
  const profile = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: me.id } });
  await prisma.parentConsent.create({ data: { studentId: profile.id, parentPhone: '', parentEmail: 'plan-parent@example.com', otpVerifiedAt: new Date(), verifiedBy: 'EMAIL' } });
  await page.context().addCookies(me.cookies);
  await page.goto('/en/self-learning/plans?plan=SUBJECT&months=1');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByLabel('Which exam or subject').selectOption({ label: 'Maths' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Ask my parent to pay' }).click();
  await expect(page.getByText('Waiting for your parent').first()).toBeVisible();
  await shot(page, 'child-asked');

  // The real link is only in the email, so give this one a token we know.
  const token = randomBytes(32).toString('base64url');
  const link = await prisma.parentPaymentLink.findFirstOrThrow({ where: { userId: me.id }, orderBy: { createdAt: 'desc' } });
  await prisma.parentPaymentLink.update({ where: { id: link.id }, data: { tokenHash: createHash('sha256').update(token).digest('hex') } });
  const subject = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'SUBJECT' } });
  const parent = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await payAtOnce(parent);
  await parent.goto(`${test.info().project.use.baseURL}/en/pay#${token}`);
  await expect(parent.getByRole('radio', { name: /1 month/ })).toBeChecked();
  // The plan's name (e.g. "Subject" vs. "Subject or One Exam") depends on
  // whether applyLaunchPrices has already renamed it in this run.
  await expect(parent.getByText(`${subject.nameEn} plan (Maths)`).first()).toBeVisible();
  await parent.getByRole('radio', { name: /3 months/ }).check();
  await noSideScroll(parent);
  await shot(parent, 'parent-pays');
  await parent.getByRole('button', { name: /Pay/ }).click();
  await expect(parent.getByText('Thank you, payment received')).toBeVisible();
  expect((await opened(parent)).amount).toBe(subject.priceQuarterlyMinor);
  await page.goto('/en/account');
  await expect(page.getByText(`${subject.nameEn} (Maths)`, { exact: false }).first()).toBeVisible();
  await parent.context().close();
  await me.ctx.dispose();
});

test('price pages show one list when the switch is on, and today’s pages when it is off', async ({ page }) => {
  test.setTimeout(120_000);
  // The website reuses a signed-out answer for a minute.
  await expect(async () => {
    await page.goto('/en/pricing');
    await expect(page.getByRole('heading', { name: 'Student plans' })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 75_000, intervals: [3000] });
  await expect(page.getByText(/RajyaRank (Plus|Pro)/)).toHaveCount(0);
  await noSideScroll(page);
  await shot(page, 'pricing-on');
  await page.getByRole('link', { name: 'Choose this plan' }).first().click();
  await expect(page).toHaveURL(/login\?next=.*plans%3Fplan/);
  await page.goto('/en/ai-tutor');
  await expect(page.getByText(/doesn’t renew unless you turn on autopay/)).toBeVisible();
  await page.locator('#plans').scrollIntoViewIfNeeded();
  await noSideScroll(page);
  await shot(page, 'ai-tutor-on');
  await page.goto('/hi');
  await noSideScroll(page);
  await shot(page, 'home-on');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/pricing');
  await shot(page, 'pricing-on-desktop');

  await setSwitch('one_student_plan', false);
  const me = await student('off');
  await page.context().addCookies(me.cookies);
  await page.goto('/en/pricing');
  await expect(page.getByRole('heading', { name: 'Student plans' })).toHaveCount(0);
  await page.goto('/en/self-learning/plans');
  await expect(page.getByRole('radio')).toHaveCount(0);
  // The plan's name (e.g. "Subject" vs. "Subject or One Exam") depends on
  // whether applyLaunchPrices has already renamed it in this run.
  const subjectPlan = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'SUBJECT' } });
  await expect(page.getByRole('heading', { name: subjectPlan.nameEn, exact: true })).toBeVisible();
  // Side by side on a computer, one below another on a phone.
  const columns = async () => new Set(await page.getByRole('button', { name: 'Subscribe monthly' }).evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().left)))).size;
  await page.setViewportSize({ width: 1900, height: 960 });
  expect(await columns()).toBe(4);
  await noSideScroll(page);
  await shot(page, 'plans-off-wide');
  await page.setViewportSize({ width: 1024, height: 800 });
  await noSideScroll(page);
  await shot(page, 'plans-off');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await columns()).toBe(1);
  await noSideScroll(page);
  await page.goto('/en/account');
  await expect(page.getByRole('heading', { name: 'My plan', exact: true })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'See plans', exact: true })).toHaveAttribute('href', '/en/pricing');
  await shot(page, 'account-off');
  await setSwitch('one_student_plan', true);
  await me.ctx.dispose();
});

test('a Super Admin changes a price and the plan card follows', async ({ browser }) => {
  const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
  const was = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'EARLY_YEARS' } });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, storageState: await admin.storageState() });
  const page = await ctx.newPage();
  try {
    await page.goto(`${ADMIN}/en/admin/billing/plans`);
    await page.getByRole('button', { name: 'Student Plans' }).or(page.getByRole('tab', { name: 'Student Plans' })).first().click();
    await page.getByText(was.nameEn, { exact: false }).first().click();
    await page.locator('input[name="EARLY_YEARS-quarter"]').fill('289');
    await page.locator('details[open]').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await shot(page, 'admin-settings');
    const me = await student('price');
    await ctx.clearCookies();
    await ctx.addCookies(me.cookies);
    await page.goto(`${test.info().project.use.baseURL}/en/self-learning/plans`);
    await page.getByRole('radio', { name: '3 months' }).check();
    await expect(page.getByText('₹289')).toBeVisible();
    expect(await prisma.auditLog.count({ where: { action: 'student_plan.settings_updated', targetId: was.id } })).toBeGreaterThan(0);
  } finally {
    await prisma.studentSubscriptionPlan.update({ where: { id: was.id }, data: { priceQuarterlyMinor: was.priceQuarterlyMinor } });
    await ctx.close();
  }
});
