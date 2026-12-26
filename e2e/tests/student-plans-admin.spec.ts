import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** One student plan, part 3: the Super Admin's Student plans page, the activity
 *  log filters, and the parent's "Not now". Start the API as
 *  student-plans.spec.ts says, and run with DATABASE_URL set to the database it
 *  uses (a copy: this adds students). Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const DAY = 86_400_000;
const run = Date.now().toString().slice(-8);
const OURS: Record<string, boolean> = { one_student_plan: true, self_learning: true, parent_pays: true };
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let plan: Record<string, { id: string }>;
let made = 0;

async function setSwitch(key: string, enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
/** Every page is also checked for sideways scrolling. */
const look = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
const soon = (days: number) => new Date(Date.now() + days * DAY);

async function student(name: string, freeDays: number, profile: object = {}) {
  const user = await prisma.user.create({
    data: {
      kind: 'STUDENT', status: 'ACTIVE', email: `plans-${name.toLowerCase()}-${run}@example.com`, phone: `+9198${made++}${run.slice(-7)}`, emailVerified: true, displayName: `${name} ${run}`,
      studentProfile: { create: { fullName: `${name} ${run}`, onboardedAt: new Date(), ...profile } },
      studentFreeDays: { create: { startsAt: soon(-20), endsAt: soon(freeDays) } },
    },
    include: { studentProfile: true },
  });
  await prisma.auditLog.create({ data: { action: 'student_plan.free_days_started', targetType: 'User', targetId: user.id, result: 'SUCCESS', after: { days: 30, endsAt: soon(freeDays) } } });
  return user;
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok(), await res.text()).toBe(true);
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => f.key in OURS);
  for (const [key, on] of Object.entries(OURS)) await setSwitch(key, on);
  plan = Object.fromEntries((await prisma.studentSubscriptionPlan.findMany()).map((p: { code: string }) => [p.code, p]));

  await student('Riya', 12);
  await student('Kavya', -3);
  const ankit = await student('Ankit', -12);
  await prisma.studentSubscription.create({ data: { userId: ankit.id, planId: plan.CLASS!.id, billingCycle: 'MONTHLY', status: 'ACTIVE', months: 1, examAccess: 'ALL_EXAMS', currentPeriodStart: soon(-25), currentPeriodEnd: soon(5) } });
  const product = await prisma.product.findFirstOrThrow({ where: { kind: 'STUDENT_PLAN' } });
  const order = await prisma.order.create({ data: { userId: ankit.id, productId: product.id, amountMinor: 49900, status: 'PAID', payments: { create: { status: 'PAID', amountMinor: 49900, paidAt: new Date(), providerPaymentId: `pay_${run}`, rawMetadata: { method: 'upi' } } } } });
  const bought = await prisma.studentPlanPurchase.create({ data: { orderId: order.id, userId: ankit.id, planId: plan.CLASS!.id, months: 1, examAccess: 'ALL_EXAMS', appliedAt: new Date(), startsAt: soon(-25), endsAt: soon(5) } });
  await prisma.auditLog.create({ data: { actorUserId: ankit.id, action: 'self_learning.plan_paid', targetType: 'StudentPlanPurchase', targetId: bought.id, result: 'SUCCESS', after: { planCode: 'CLASS', months: 1, amountMinor: 49900, endsAt: soon(5) } } });
  const day = new Date(Date.now() - 30 * 60_000).toISOString().slice(0, 10);
  await prisma.tutorUsageDay.create({ data: { userId: ankit.id, day, questions: 212, costUsd: 7.5 } });
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await prisma.user.updateMany({ where: { email: { startsWith: 'plans-', endsWith: `-${run}@example.com` } }, data: { deletedAt: new Date() } });
  await admin?.dispose();
  await prisma.$disconnect();
});

const signedIn = async (context: BrowserContext) => context.addCookies((await admin.storageState()).cookies);
const W = {
  en: { menu: 'Student Plans', all: 'All', ending: 'Ends in 7 days', cost: /more in tutor use this month/, view: 'View', free: 'Add free days', record: 'Record refund', refund: 'Refund', days: 'How many days', reason: 'Reason', needs: 'Write a reason of at least 5 characters.', added: 'Free days added. The student has been told.', remind: 'Resend reminder', send: 'Send reminder', sent: 'Reminder sent in the app and by email.', change: 'Change plan', plan: 'Plan', exam: 'Exam or subject', pick: 'Choose an exam or a subject.', changed: 'Plan changed. The student has been told.', recorded: /Refund recorded\. Now send the money/, paid: 'Paid for a plan', logs: 'Student plans', reminders: 'Reminders', not: 'Not now', none: 'No payment made', again: 'See it again', export: 'Export CSV' },
  hi: { menu: 'छात्र प्लान', all: 'सभी', ending: '7 दिन में खत्म', cost: /ट्यूटर खर्च इस महीने/, view: 'देखें', free: 'मुफ़्त दिन जोड़ें', record: 'धनवापसी दर्ज करें', refund: 'धनवापसी', days: 'कितने दिन', reason: 'कारण', needs: 'कारण लिखें (कम से कम 5 अक्षर)।', added: 'मुफ़्त दिन जोड़ दिए गए। छात्र को बता दिया गया है।', remind: 'रिमाइंडर फिर भेजें', send: 'रिमाइंडर भेजें', sent: 'रिमाइंडर ऐप में और ईमेल पर भेजा गया।', change: 'प्लान बदलें', plan: 'प्लान', exam: 'परीक्षा या विषय', pick: 'परीक्षा या विषय चुनें।', changed: 'प्लान बदल दिया गया। छात्र को बता दिया गया है।', recorded: /धनवापसी दर्ज हो गई/, paid: 'प्लान का भुगतान', logs: 'छात्र प्लान', reminders: 'रिमाइंडर', not: 'अभी नहीं', none: 'कोई भुगतान नहीं हुआ', again: 'फिर से देखें', export: 'CSV डाउनलोड करें' },
} as const;

test('a Super Admin finds a student, sees what happened, and acts with a reason', async ({ page, context }) => {
  test.setTimeout(90_000);
  const t = W.en;
  await signedIn(context);
  await page.goto('/en/admin/dashboard');
  await page.getByRole('button', { name: 'Platform', exact: true }).click();
  await page.getByRole('link', { name: t.menu, exact: true }).first().click();
  await expect(page).toHaveURL(/student-plans/);
  await page.getByPlaceholder('Name, mobile or email…').fill(run);
  await expect(page.getByRole('status').filter({ hasText: '3 students' })).toBeVisible();
  await look(page, 'admin-plans-en');
  await page.getByRole('button', { name: t.ending, exact: true }).click();
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('row').nth(1)).toContainText('Student, UPI');
  expect(await page.locator('table').innerText()).toMatch(/\+91 98•••••\d{3}/);
  await page.getByRole('button', { name: t.cost }).click();
  await expect(page.getByRole('row')).toHaveCount(2); // 212 questions cost more than the plan
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: t.export }).click();
  expect((await download).suggestedFilename()).toBe('student-plans.csv');

  await page.getByRole('button', { name: `View Ankit ${run}` }).click();
  const panel = page.getByRole('complementary', { name: `Ankit ${run}` });
  await expect(panel.getByText(t.paid, { exact: true })).toBeVisible();
  await expect(panel.getByText(new RegExp(`₹499 · 1 month · UPI.*pay_${run}`))).toBeVisible();
  await look(page, 'admin-plans-panel-en');

  await panel.getByRole('button', { name: t.remind }).click();
  await panel.getByRole('button', { name: t.send, exact: true }).click();
  await expect(panel.getByText(t.needs)).toBeVisible();
  await panel.getByLabel(t.reason).fill('Asked on the phone');
  await panel.getByRole('button', { name: t.send, exact: true }).click();
  await expect(panel.getByText(t.sent)).toBeVisible();

  await panel.getByRole('button', { name: t.change }).click();
  await panel.getByRole('combobox', { name: t.plan, exact: true }).selectOption(plan.SUBJECT!.id);
  await panel.getByLabel(t.reason).fill('Needs only Maths');
  await panel.getByRole('button', { name: t.change }).last().click();
  await expect(panel.getByText(t.pick)).toBeVisible();
  await panel.getByRole('combobox', { name: t.exam }).selectOption('subject:MATHS');
  await expect(panel.getByText(t.pick)).toHaveCount(0);
  await look(page, 'admin-plans-change-en');
  await panel.getByRole('button', { name: t.change }).last().click();
  await expect(panel.getByText(t.changed)).toBeVisible();
  await expect(panel.getByText(/Reason: Needs only Maths/)).toBeVisible();

  await panel.getByRole('button', { name: t.refund, exact: true }).click();
  await panel.getByLabel(t.reason).fill('Paid twice by mistake');
  await look(page, 'admin-plans-refund-en');
  await panel.getByRole('button', { name: t.record }).click();
  await expect(panel.getByText(t.recorded)).toBeVisible();
  await expect(panel.getByRole('button', { name: t.refund, exact: true })).toBeDisabled();

  await page.goto('/en/admin/activities');
  await page.locator('select').filter({ hasText: 'All actions' }).selectOption({ label: t.reminders });
  await expect(page.getByText('Reminder sent again').first()).toBeVisible();
  await expect(page.getByText('Plan changed by staff')).toHaveCount(0);
  await page.locator('select').filter({ hasText: 'All actions' }).selectOption({ label: t.logs });
  await expect(page.getByText('Plan changed by staff').first()).toBeVisible();
  await look(page, 'admin-activities-en');
});

test('the page works in Hindi and on a phone', async ({ page, context }) => {
  const t = W.hi;
  await signedIn(context);
  await page.goto('/hi/admin/student-plans');
  await page.getByPlaceholder('नाम, मोबाइल या ईमेल…').fill(run);
  await expect(page.getByRole('status').filter({ hasText: '3 छात्र' })).toBeVisible();
  await page.getByRole('button', { name: `Kavya ${run} को देखें` }).click();
  const panel = page.getByRole('complementary', { name: `Kavya ${run}` });
  await panel.getByRole('button', { name: t.free }).click();
  await panel.getByLabel(t.days).fill('10');
  await panel.getByLabel(t.reason).fill('फ़ोन पर माँगा');
  await panel.getByRole('button', { name: t.free }).last().click();
  await expect(panel.getByText(t.added)).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(`Kavya ${run}`) })).toContainText('मुफ़्त दिन');
  await look(page, 'admin-plans-hi');
  await page.setViewportSize({ width: 390, height: 844 });
  await look(page, 'admin-plans-phone-hi');
});

test('a parent can say "Not now" and still come back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const locale of ['en', 'hi'] as const) {
    const t = W[locale];
    const child = await student(locale === 'en' ? 'Mohit' : 'Sana', 12, { isMinor: true, dateOfBirth: soon(-12 * 365) });
    await prisma.parentConsent.create({ data: { studentId: child.studentProfile.id, parentPhone: '', parentEmail: 'parent@example.com', otpVerifiedAt: new Date(), verifiedBy: 'EMAIL' } });
    const token = randomBytes(32).toString('base64url');
    await prisma.parentPaymentLink.create({ data: { tokenHash: createHash('sha256').update(token).digest('hex'), userId: child.id, planId: plan.CLASS!.id, months: 1, amountMinor: 49900, expiresAt: soon(7) } });
    await page.goto(`${WEB}/${locale}/pay#${token}`);
    await expect(page.getByRole('button', { name: t.not })).toBeVisible();
    await expect(page.getByRole('button', { name: locale === 'en' ? /^Pay ₹/ : /का भुगतान करें$/ })).toBeVisible();
    await look(page, `parent-not-now-${locale}`);
    await page.getByRole('button', { name: t.not }).click();
    await expect(page.getByRole('heading', { name: t.none })).toBeVisible();
    await look(page, `parent-declined-${locale}`);
    await page.getByRole('button', { name: t.again }).click();
    await expect(page.getByRole('button', { name: t.not })).toBeVisible();
    expect(await prisma.notification.count({ where: { userId: child.id } })).toBe(1);
  }
});
