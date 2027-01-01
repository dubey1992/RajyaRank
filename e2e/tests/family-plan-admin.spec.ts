import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';

/** The Family plan (SS-03) for a Super Admin: the number of children, one row
 *  for a family, and removing a child with a reason. Run with DATABASE_URL set
 *  to the database the API uses (a copy: this adds students). Set SHOTS to a
 *  folder to save pictures. Runs at phone and at desktop width. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const DAY = 86_400_000;
const OURS = ['one_student_plan', 'self_learning', 'fair_limits', 'family_plan'];
const soon = (days: number) => new Date(Date.now() + days * DAY);
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];

async function setSwitch(key: string, enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  const width = test.info().project.name.endsWith('desktop') ? 'desktop' : 'phone';
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${width}-${name}.png`), fullPage: true });
}

/** A family of two that has already paid, with some tutor use each. */
async function family(run: string) {
  const plan = await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'FAMILY' } });
  const person = (name: string, n: number) => prisma.user.create({
    data: {
      kind: 'STUDENT', status: 'ACTIVE', email: `familyadmin-${name.toLowerCase()}-${run}@example.com`, phone: `+9197${n}${run.slice(-7)}`, emailVerified: true, displayName: `${name} ${run}`,
      studentProfile: { create: { fullName: `${name} ${run}`, onboardedAt: new Date() } },
      studentFreeDays: { create: { startsAt: soon(-40), endsAt: soon(-10) } },
    },
  });
  const [first, second] = [await person('Tara', 1), await person('Veer', 2)];
  await prisma.studentSubscription.create({ data: { userId: first.id, planId: plan.id, billingCycle: 'MONTHLY', status: 'ACTIVE', months: 1, examAccess: 'ALL_EXAMS', currentPeriodStart: soon(-10), currentPeriodEnd: soon(20) } });
  await prisma.studentFamily.create({ data: { holderId: first.id, managerEmail: `familyadmin-parent-${run}@example.com`, maxChildren: 2, members: { create: [{ userId: first.id, joinedAt: soon(-10) }, { userId: second.id, joinedAt: soon(-5) }] } } });
  const day = new Date(Date.now() - 30 * 60_000).toISOString().slice(0, 10);
  await prisma.tutorUsageDay.createMany({ data: [{ userId: first.id, day, questions: 30, costUsd: 0.2 }, { userId: second.id, day, questions: 12, costUsd: 0.1 }] });
  return { first, second, plan };
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok(), await res.text()).toBe(true);
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => OURS.includes(f.key));
  for (const key of OURS) await setSwitch(key, true);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await prisma.user.updateMany({ where: { email: { startsWith: 'familyadmin-' } }, data: { deletedAt: new Date() } });
  await admin?.dispose();
  await prisma.$disconnect();
});

const W = {
  en: {
    tab: 'Student Plans', children: 'Children on this plan', whole: (each: number, all: number) => `${each} questions a day for each child. The whole family could ask up to ${all} a day.`, range: 'Set 1 to 6 children on this plan.', save: 'Save', saved: 'Saved.',
    search: 'Name, mobile or email…', rows: '1 student', together: (name: string) => `2 children, with ${name}`, view: (name: string) => `View ${name}`, box: 'Family', head: 'Family: 2 of 2 children', total: /Total, 7 days: 42 questions/,
    remove: 'Remove', confirm: 'Remove from the plan', needs: 'Write a reason of at least 5 characters.', reason: 'Reason', why: 'Asked by the parent', done: 'The child was removed from the plan. They have been told.', left: 'Family: 1 of 2 children', log: 'Removed from a Family plan',
  },
  hi: {
    tab: 'छात्र योजनाएँ', children: 'इस प्लान पर बच्चे', whole: (each: number, all: number) => `हर बच्चे को रोज़ ${each} सवाल। पूरा परिवार एक दिन में ज़्यादा से ज़्यादा ${all} सवाल पूछ सकता है।`, range: 'इस प्लान पर 1 से 6 बच्चे रख सकते हैं।', save: 'सेव करें', saved: 'सेव हो गया।',
    search: 'नाम, मोबाइल या ईमेल…', rows: '1 छात्र', together: (name: string) => `2 बच्चे, साथ में ${name}`, view: (name: string) => `${name} को देखें`, box: 'परिवार', head: 'परिवार: 2 में से 2 बच्चे', total: /कुल, 7 दिन: 42 सवाल/,
    remove: 'हटाएँ', confirm: 'प्लान से हटाएँ', needs: 'कारण लिखें (कम से कम 5 अक्षर)।', reason: 'कारण', why: 'अभिभावक ने कहा', done: 'बच्चा प्लान से हटा दिया गया। उन्हें बता दिया गया है।', left: 'परिवार: 2 में से 1 बच्चे', log: 'परिवार प्लान से हटाए गए',
  },
} as const;

for (const locale of ['en', 'hi'] as const) {
  test(`the number of children, one row for a family, and removing a child (${locale})`, async ({ page, context }) => {
    test.setTimeout(90_000);
    const t = W[locale];
    const run = Date.now().toString().slice(-8);
    const { first, second, plan } = await family(run);
    await context.addCookies((await admin.storageState()).cookies);

    await page.goto(`/${locale}/admin/billing/plans`);
    await page.getByRole('button', { name: t.tab }).or(page.getByRole('tab', { name: t.tab })).first().click();
    await page.locator('summary').filter({ hasText: locale === 'hi' ? plan.nameHi : plan.nameEn }).click();
    const box = page.getByLabel(t.children);
    try {
      await expect(box).toHaveValue('2');
      await expect(page.getByTestId('family-questions')).toHaveText(t.whole(plan.tutorMessagesPerDay, plan.tutorMessagesPerDay * 2));
      await look(page, `admin-settings-${locale}`);
      await box.fill('7');
      await page.locator('details[open]').getByRole('button', { name: t.save }).click();
      await expect(page.getByText(t.range)).toBeVisible();
      await box.fill('3');
      await expect(page.getByTestId('family-questions')).toHaveText(t.whole(plan.tutorMessagesPerDay, plan.tutorMessagesPerDay * 3));
      await page.locator('details[open]').getByRole('button', { name: t.save }).click();
      await expect(page.getByText(t.saved)).toBeVisible();
      expect((await prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { id: plan.id } })).maxChildren).toBe(3);
    } finally {
      await prisma.studentSubscriptionPlan.update({ where: { id: plan.id }, data: { maxChildren: 2 } });
    }

    await page.goto(`/${locale}/admin/student-plans`);
    await page.getByPlaceholder(t.search).fill(run);
    await expect(page.getByRole('status').filter({ hasText: t.rows })).toBeVisible();
    await expect(page.getByRole('row')).toHaveCount(2); // the heading, and one row for both children
    await expect(page.getByRole('row').nth(1)).toContainText(t.together(second.displayName));
    await page.getByRole('button', { name: t.view(first.displayName) }).click();
    const panel = page.getByRole('complementary', { name: first.displayName });
    const block = panel.getByRole('region', { name: t.box });
    await expect(block.getByText(t.head)).toBeVisible();
    await expect(block.getByText(t.total)).toBeVisible();
    await look(page, `admin-family-${locale}`);

    // Each child can be removed, and only with a reason.
    await expect(block.getByRole('button', { name: t.remove, exact: true })).toHaveCount(2);
    await block.getByRole('listitem').filter({ hasText: second.displayName }).getByRole('button', { name: t.remove, exact: true }).click();
    await block.getByRole('button', { name: t.confirm }).click();
    await expect(block.getByText(t.needs)).toBeVisible();
    await block.getByLabel(t.reason).fill(t.why);
    await look(page, `admin-remove-${locale}`);
    await block.getByRole('button', { name: t.confirm }).click();
    await expect(panel.getByText(t.done)).toBeVisible();
    await expect(block.getByText(t.left)).toBeVisible();
    await expect(block.getByRole('button', { name: t.remove, exact: true })).toHaveCount(0); // nobody could take the plan
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'student_plan.family_removed', targetId: second.id } });
    expect(log.after.reason).toBe(t.why);
    expect(log.actorUserId).toBeTruthy();
    await page.goto(`/${locale}/admin/activities`);
    await expect(page.getByText(t.log).first()).toBeVisible();
  });
}

for (const locale of ['en', 'hi'] as const) {
  test(`removing the first child moves the plan to the other (${locale})`, async ({ page, context }) => {
    const t = W[locale];
    const moved = locale === 'hi' ? 'बच्चा हटा दिया गया, और प्लान परिवार के दूसरे बच्चे के खाते पर चला गया। दोनों को बता दिया गया है।' : 'The child was removed, and the plan moved to another child in the family. Both have been told.';
    const run = Date.now().toString().slice(-8);
    const { first, second } = await family(run);
    await prisma.user.update({ where: { id: second.id }, data: { studentProfile: { update: { isMinor: false } } } });
    await context.addCookies((await admin.storageState()).cookies);
    await page.goto(`/${locale}/admin/student-plans`);
    await page.getByPlaceholder(t.search).fill(run);
    await page.getByRole('button', { name: t.view(first.displayName) }).click();
    const panel = page.getByRole('complementary', { name: first.displayName });
    const mine = panel.getByRole('region', { name: t.box }).getByRole('listitem').filter({ hasText: first.displayName });
    await mine.getByRole('button', { name: t.remove, exact: true }).click();
    await expect(mine.getByText(locale === 'hi' ? /बचे हुए समय के साथ/ : /it moves, with the time left on it/)).toBeVisible();
    await mine.getByLabel(t.reason).fill(t.why);
    await look(page, `admin-remove-first-${locale}`);
    await mine.getByRole('button', { name: t.confirm }).click();
    await expect(panel.getByText(moved)).toBeVisible();
    await look(page, `admin-moved-${locale}`);
    expect(await prisma.studentFamily.findUnique({ where: { holderId: second.id } })).toBeTruthy();
    expect((await prisma.studentSubscription.findUniqueOrThrow({ where: { userId: second.id } })).currentPeriodEnd.getTime()).toBeGreaterThan(Date.now() + 19 * DAY);
  });
}
