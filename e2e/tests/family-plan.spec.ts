import { createHash, createHmac, randomBytes } from 'node:crypto';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';

/** The Family plan (SS-03): a parent pays for one child, opens "My family"
 *  with an emailed code, and a second child joins from their own account.
 *  Start the API as student-plans.spec.ts says, and run with DATABASE_URL set
 *  to the database it uses (a copy: this adds students). Set SHOTS to a folder
 *  to save pictures. Runs at phone and at desktop width. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const DAY = 86_400_000;
const OURS = ['one_student_plan', 'self_learning', 'sign_in_options', 'parent_pays', 'fair_limits', 'family_plan'];
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let made = 0;

async function send(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => send(admin, 'put', `admin/feature-flags/${key}`, { enabled });
/** Every page is also checked for sideways scrolling. */
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  const width = test.info().project.name.endsWith('desktop') ? 'desktop' : 'phone';
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${width}-${name}.png`), fullPage: true });
}

async function student(name: string, profile: object = {}, locale = 'en') {
  const email = `family-${name.toLowerCase()}-${Date.now()}-${made++}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await send(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.user.update({ where: { id }, data: { displayName: `${name} Kumar` } });
  const saved = await prisma.studentProfile.update({ where: { userId: id }, data: { fullName: `${name} Kumar`, onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), classLevel: '7', ...profile } });
  // Free days have their own spec, student-free-days. Here they are over.
  const over = { startsAt: new Date(Date.now() - 40 * DAY), endsAt: new Date(Date.now() - DAY) };
  await prisma.studentFreeDays.upsert({ where: { userId: id }, update: over, create: { userId: id, ...over } });
  const cookies = (await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0];
  await ctx.dispose();
  return { id, email, profileId: saved.id as string, cookies };
}
const CHILD = { dateOfBirth: new Date('2014-05-04'), isMinor: true };

/** Another person's browser, the same size as this run's. */
async function browserFor(browser: Browser, cookies: Parameters<BrowserContext['addCookies']>[0] = []) {
  const { viewport, baseURL, userAgent, isMobile, hasTouch } = test.info().project.use;
  const ctx = await browser.newContext({ viewport, baseURL, userAgent, isMobile, hasTouch });
  ctx.setDefaultTimeout(15_000);
  if (cookies.length) await ctx.addCookies(cookies);
  return ctx.newPage();
}
/** Razorpay's window, paid the moment it opens. */
async function payAtOnce(page: Page) {
  await page.exposeFunction('signFor', (order: string, payment: string) => createHmac('sha256', 'local').update(`${order}|${payment}`).digest('hex'));
  await page.addInitScript(() => {
    (window as any).Razorpay = class {
      constructor(private o: any) {}
      async open() {
        const id = `pay_${Date.now()}`;
        this.o.handler({ razorpay_payment_id: id, razorpay_signature: await (window as any).signFor(this.o.order_id, id) });
      }
    };
  });
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await request.newContext();
  await send(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => OURS.includes(f.key));
  for (const key of OURS) await setSwitch(key, true);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
});

const W = {
  en: {
    each: (n: number) => `${n} RajyaRank AI Tutor questions a day for each child, up to 2 children`, choose: 'Choose this plan', link: /we email your parent a link/, own: /If a child already has a paid plan/,
    next: 'Continue', ask: 'Ask my parent to pay', waiting: 'Waiting for your parent', after: /After you pay, you can add another child/, pay: /^Pay ₹/, open: 'Open My family',
    email: 'Your email', sendCode: 'Send me a code', code: 'Code from the email', enter: 'Open my family', one: 'Children (1 of 2)', two: 'Children (2 of 2)', make: 'Make a code', refresh: 'See who has joined',
    join: 'Join it', childCode: 'Code', bad: /This code doesn’t work/, today: 'This plan opens for you now.', joinNow: 'Join the plan', joined: 'You’re on a Family plan.', see: 'See my plan', count: /2 of 2 children are on this plan/, noNeed: /You’re on a Family plan, so you don’t need to buy one/,
    parentEmail: 'Parent’s email', askJoin: 'Ask', asked: /^Request sent/, full: /There’s no place on the plan now/, no: 'No', consent: /They need your consent/, first: /so they can’t be removed/,
    remove: 'Remove Rohan', confirm: 'Remove', place: /The removed child’s place opens on/, none: /Runs until/,
  },
  hi: {
    each: (n: number) => `हर बच्चे को रोज़ ${n} RajyaRank AI ट्यूटर सवाल, 2 बच्चों तक`, choose: 'यह प्लान लें', link: /अभिभावक को ईमेल पर एक लिंक/, own: /पहले से प्लान है/,
    next: 'आगे बढ़ें', ask: 'अभिभावक से भुगतान कराएँ', waiting: 'अभिभावक के भुगतान का इंतज़ार है', after: /भुगतान के बाद आप दूसरे बच्चे को जोड़ सकते हैं/, pay: /का भुगतान करें$/, open: 'मेरा परिवार खोलें',
    email: 'आपका ईमेल', sendCode: 'मुझे कोड भेजें', code: 'ईमेल में आया कोड', enter: 'मेरा परिवार खोलें', one: 'बच्चे (2 में से 1)', two: 'बच्चे (2 में से 2)', make: 'कोड बनाएँ', refresh: 'देखें कि कौन जुड़ा',
    join: 'उससे जुड़ें', childCode: 'कोड', bad: /यह कोड काम नहीं करता/, today: 'यह प्लान अभी से खुल जाएगा।', joinNow: 'प्लान से जुड़ें', joined: 'आप परिवार प्लान पर हैं।', see: 'मेरा प्लान देखें', count: /2 में से 2 बच्चे हैं/, noNeed: /आप परिवार प्लान पर हैं, इसलिए/,
    parentEmail: 'अभिभावक का ईमेल', askJoin: 'पूछें', asked: /^अनुरोध भेज दिया/, full: /अभी प्लान पर जगह नहीं है/, no: 'नहीं', consent: /आपकी सहमति चाहिए/, first: /इसलिए इन्हें हटाया नहीं जा सकता/,
    remove: 'Rohan को हटाएँ', confirm: 'हटाएँ', place: /हटाए गए बच्चे की जगह/, none: /तक चलेगा/,
  },
} as const;

for (const locale of ['en', 'hi'] as const) {
  test(`a parent pays once, a second child joins, a third is refused (${locale})`, async ({ page, browser }) => {
    test.setTimeout(150_000);
    const w = W[locale];
    const family = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'FAMILY' } });
    expect(family.maxChildren).toBe(2);
    const parentEmail = `family-parent-${Date.now()}@example.com`;

    // The first child sees each child's own limit, and asks a parent to pay.
    const asha = await student('Asha', CHILD, locale);
    await prisma.parentConsent.create({ data: { studentId: asha.profileId, parentPhone: '', parentEmail, otpVerifiedAt: new Date(), verifiedBy: 'EMAIL' } });
    await page.context().addCookies(asha.cookies);
    await page.goto(`/${locale}/self-learning/plans`);
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: locale === 'hi' ? family.nameHi : family.nameEn, exact: true }) });
    await expect(card.getByText(w.each(family.tutorMessagesPerDay))).toBeVisible();
    await look(page, `plans-${locale}`);
    await card.getByRole('button', { name: w.choose }).click();
    await expect(page.getByText(w.link)).toBeVisible();
    await expect(page.getByText(w.own)).toBeVisible();
    await look(page, `checkout-${locale}`);
    await page.getByRole('button', { name: w.next, exact: true }).click();
    await page.getByRole('button', { name: w.ask }).click();
    await expect(page.getByText(w.waiting).first()).toBeVisible();

    // The real link is only in the email, so give this one a token we know.
    const token = randomBytes(32).toString('base64url');
    const link = await prisma.parentPaymentLink.findFirstOrThrow({ where: { userId: asha.id }, orderBy: { createdAt: 'desc' } });
    await prisma.parentPaymentLink.update({ where: { id: link.id }, data: { tokenHash: createHash('sha256').update(token).digest('hex') } });
    const parent = await browserFor(browser);
    await payAtOnce(parent);
    await parent.goto(`/${locale}/pay#${token}`);
    await expect(parent.getByText(w.after)).toBeVisible();
    await look(parent, `parent-pays-${locale}`);
    await parent.getByRole('button', { name: w.pay }).click();
    await parent.getByRole('link', { name: w.open }).click();

    // "My family" needs a code sent to the same email, every time.
    const openPage = async () => {
      await parent.getByLabel(w.email).fill(parentEmail);
      await parent.getByRole('button', { name: w.sendCode }).click();
      await expect.poll(() => prisma.otpChallenge.count({ where: { destination: parentEmail, purpose: 'FAMILY_PLAN', consumedAt: null } })).toBe(1);
      await parent.getByLabel(w.code).fill('555555');
      await parent.getByRole('button', { name: w.enter }).click();
    };
    await look(parent, `my-family-code-${locale}`);
    await openPage();
    await expect(parent.getByRole('heading', { name: w.one })).toBeVisible();
    await expect(parent.getByText(w.first)).toBeVisible();
    await parent.reload();
    await expect(parent.getByRole('heading', { name: w.one })).toHaveCount(0);
    await openPage();
    await parent.getByRole('button', { name: w.make, exact: true }).click();
    const code = await parent.getByTestId('family-code').innerText();
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    await look(parent, `my-family-add-${locale}`);

    // The second child joins from their own account.
    const rohan = await student('Rohan', CHILD, locale);
    const second = await browserFor(browser, rohan.cookies);
    await second.goto(`/${locale}/self-learning/plans`);
    await second.getByRole('link', { name: w.join, exact: true }).click();
    const codeBox = (p: Page) => p.getByLabel(w.childCode, { exact: true });
    await codeBox(second).fill('ABCD-2345');
    await second.getByRole('button', { name: w.next, exact: true }).click();
    await expect(second.getByText(w.bad)).toBeVisible();
    await codeBox(second).fill(code.toLowerCase());
    await second.getByRole('button', { name: w.next, exact: true }).click();
    await expect(second.getByText(w.today)).toBeVisible();
    await look(second, `join-family-${locale}`);
    await second.getByRole('button', { name: w.joinNow }).click();
    await expect(second.getByText(w.joined).first()).toBeVisible();
    await second.getByRole('link', { name: w.see }).click();
    await expect(second.getByText(w.count)).toBeVisible();
    await expect(second.getByText(w.noNeed)).toBeVisible();
    await expect(second.getByRole('button', { name: w.choose })).toHaveCount(0);
    await expect(second.locator('body')).not.toContainText('Asha'); // children never see each other
    await look(second, `second-child-plan-${locale}`);

    // The third is refused with the used code, and can only ask.
    const mira = await student('Mira', CHILD, locale);
    const third = await browserFor(browser, mira.cookies);
    await third.goto(`/${locale}/join-family`);
    await codeBox(third).fill(code);
    await third.getByRole('button', { name: w.next, exact: true }).click();
    await expect(third.getByText(w.bad)).toBeVisible();
    await third.getByLabel(w.parentEmail).fill(parentEmail);
    await third.getByRole('button', { name: w.askJoin, exact: true }).click();
    await expect(third.getByText(w.asked)).toBeVisible();
    await look(third, `ask-to-join-${locale}`);

    // The parent sees both children, no room for a third, and removes one.
    await parent.getByRole('button', { name: w.refresh }).click();
    await expect(parent.getByRole('heading', { name: w.two })).toBeVisible();
    await expect(parent.getByText(w.consent)).toBeVisible();
    await expect(parent.getByText(w.full)).toBeVisible();
    await expect(parent.getByRole('button', { name: w.make, exact: true })).toHaveCount(0);
    await look(parent, `my-family-full-${locale}`);
    await parent.getByRole('button', { name: w.no, exact: true }).click();
    await expect(parent.getByText(w.full)).toHaveCount(0);
    await parent.getByRole('button', { name: w.remove }).click();
    await parent.getByRole('dialog').getByRole('button', { name: w.confirm, exact: true }).click();
    await expect(parent.getByRole('heading', { name: w.one })).toBeVisible();
    await expect(parent.getByText(w.place)).toBeVisible();
    await expect(parent.getByRole('button', { name: w.make, exact: true })).toHaveCount(0);
    await look(parent, `my-family-removed-${locale}`);
    await second.reload();
    await expect(second.getByText(w.count)).toHaveCount(0);
    expect(await prisma.studentFamilyMember.count({ where: { userId: mira.id } })).toBe(0);
    for (const p of [parent, second, third]) await p.context().close();
  });
}

test('an adult buys Family, and switched off it is not sold but theirs stays', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const w = W.en;
  const me = await student('Neha');
  await payAtOnce(page);
  await page.context().addCookies(me.cookies);
  await page.goto('/en/self-learning/plans?plan=FAMILY&months=1');
  await expect(page.getByText(/After you pay, we email you a link/)).toBeVisible();
  await page.getByRole('button', { name: w.pay }).click();
  await expect(page.getByText('Payment received. Thank you.')).toBeVisible();
  await expect(page.getByText(/1 of 2 children is on this plan/)).toBeVisible();
  await look(page, 'first-child-plan-en');

  await setSwitch('family_plan', false);
  try {
    await page.goto('/en/account');
    await expect(page.getByText(/1 of 2 children is on this plan/)).toBeVisible();
    await expect(page.getByText(w.none).first()).toBeVisible();
    const other = await student('Off');
    const off = await browserFor(browser, other.cookies);
    await off.goto('/en/self-learning/plans');
    await expect(off.getByRole('button', { name: w.choose }).first()).toBeVisible();
    await expect(off.getByRole('heading', { name: 'Family', exact: true })).toHaveCount(0);
    await expect(off.getByRole('link', { name: w.join, exact: true })).toHaveCount(0);
    await look(off, 'plans-switch-off-en');
    await off.context().close();
  } finally {
    await setSwitch('family_plan', true);
  }
});
