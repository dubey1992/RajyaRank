import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../support/axe';

/** RV-09: the age-group menu grid. Four groups — Nursery-UKG, Classes 1-10,
 *  Classes 11-12, Graduates & government exams — decide which side-menu
 *  items a student sees, behind the `student_menu_groups` switch (off by
 *  default: every student keeps today's full menu). Builds on top of the
 *  institute (Tests/My batch) and per-item feature-switch rules from RV-01,
 *  never replacing them. 555555 is accepted as a code on a local API only.
 *  Run with DATABASE_URL set to the database the API uses. Set SHOTS to a
 *  folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';

const SWITCHES = ['student_menu_groups', 'student_tutor', 'my_subjects', 'sign_in_options'];
let admin: APIRequestContext;
let student: { id: string; ctx: APIRequestContext; cookies: Parameters<BrowserContext['addCookies']>[0] };
let before: { key: string; enabled: boolean }[] = [];
let savedGrid: { grid: object } | null = null;

const csrf = async () => ({ 'x-csrf-token': (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '' });
async function setFlag(key: string, enabled: boolean) {
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: await csrf(), data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
/** The same student each time: their group follows the profile. */
async function become(profile: { classLevel?: string; targetExamId?: string }, orgId: string | null = null) {
  await prisma.user.update({ where: { id: student.id }, data: { orgId } });
  await prisma.studentProfile.update({ where: { userId: student.id }, data: { classLevel: null, targetExamId: null, customExamName: null, ...profile } });
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok(), await login.text()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  before = flags.filter((f) => SWITCHES.includes(f.key));
  for (const key of SWITCHES) await setFlag(key, true);
  // These tests are about the starting settings.
  savedGrid = await prisma.studentMenuGrid.findFirst();
  const reset = await admin.post(`${API}/api/v1/admin/student-menu-grid/reset`, { headers: await csrf() });
  expect(reset.ok(), await reset.text()).toBe(true);

  const email = `menu-groups-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  const res = await ctx.post(`${API}/api/v1/auth/student/email-code/verify`, { data: { email, code: '555555', locale: 'en' } });
  expect(res.ok(), await res.text()).toBe(true);
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  student = { id, ctx, cookies: (await ctx.storageState()).cookies as typeof student.cookies };
});
test.beforeEach(async ({ context }) => {
  await context.addCookies(student.cookies);
});
test.afterAll(async () => {
  if (savedGrid) await admin.put(`${API}/api/v1/admin/student-menu-grid`, { headers: await csrf(), data: savedGrid.grid });
  for (const f of before) await setFlag(f.key, f.enabled);
  await admin?.dispose();
  await student?.ctx.dispose();
  await prisma.$disconnect();
});

const DESKTOP = { width: 1280, height: 1000 };
const PHONE = { width: 390, height: 844 };
const LEARN = ['/my-subjects', '/study-plan', '/my-courses', '/live-classes'];
const PRACTICE = ['/my-quizzes', '/revision'];
const GOVERNMENT = ['/pyq', '/current-affairs', '/exam-notices'];
const TUTOR = '/tutor';

const GROUPS = [
  { name: 'nursery-ukg', profile: { classLevel: 'UKG' }, shown: [...LEARN, TUTOR], hidden: [...PRACTICE, ...GOVERNMENT, '/doubts', '/explore', '/tests', '/my-batch'], tabs: ['/dashboard', '/learn', '/tutor', '/account'] },
  { name: 'class-1-10', profile: { classLevel: '8' }, shown: [...LEARN, ...PRACTICE, TUTOR, '/doubts', '/explore'], hidden: [...GOVERNMENT, '/tests', '/my-batch'], tabs: ['/dashboard', '/learn', '/tutor', '/practice', '/account'] },
  { name: 'class-11-12', profile: { classLevel: '11' }, shown: [...LEARN, ...PRACTICE, TUTOR, '/doubts', '/explore'], hidden: [...GOVERNMENT, '/tests', '/my-batch'], tabs: ['/dashboard', '/learn', '/tutor', '/practice', '/account'] },
  { name: 'graduate-exams', profile: {}, shown: [...LEARN, ...PRACTICE, ...GOVERNMENT, TUTOR, '/doubts', '/explore'], hidden: ['/tests', '/my-batch'], tabs: ['/dashboard', '/learn', '/tutor', '/practice', '/account'] },
];

async function expectMenu(menu: Locator, locale: string, shown: string[], hidden: string[]) {
  const link = (href: string) => menu.locator(`a[href="/${locale}${href}"]`);
  for (const href of [...shown, '/account', '/support']) await expect(link(href), href).toBeVisible();
  for (const href of hidden) await expect(link(href), href).toHaveCount(0);
}
const sideMenu = (page: Page) => page.locator('aside[aria-label="Side menu"], aside[aria-label="साइड मेन्यू"]');

for (const locale of ['en', 'hi']) {
  for (const g of GROUPS) {
    test(`${g.name}: the side menu, and the phone menu and tabs (${locale})`, async ({ page }) => {
      await become(g.profile);
      await page.setViewportSize(DESKTOP);
      await page.goto(`/${locale}/dashboard`);
      await expectMenu(sideMenu(page), locale, g.shown, g.hidden);
      await shot(page, `${g.name}-desktop-${locale}`);

      await page.setViewportSize(PHONE);
      const bar = page.locator('nav.fixed');
      await expect(bar.getByRole('link')).toHaveCount(g.tabs.length);
      expect(await bar.getByRole('link').evaluateAll((links) => links.map((a) => a.getAttribute('href')))).toEqual(g.tabs.map((t) => `/${locale}${t}`));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await expectNoAxeViolations(page, ['nav.fixed']);
      await shot(page, `${g.name}-phone-${locale}`);
      await page.getByRole('button', { name: locale === 'hi' ? 'मेन्यू' : 'Open navigation', exact: true }).click();
      await expectMenu(page.locator('aside[aria-label="Navigation menu"], aside[aria-label="मेन्यू"]'), locale, g.shown, g.hidden);
      await shot(page, `${g.name}-phone-menu-${locale}`);
    });
  }
}

test('the dashboard, Learn, Practice and All features follow the menu', async ({ page }) => {
  const main = page.locator('#main-content');
  await become({ classLevel: 'UKG' });
  await page.goto('/en/dashboard');
  await expect(main.getByRole('heading', { name: "Today's plan" })).toBeVisible();
  await expect(main.getByRole('heading', { name: 'Topics to revise' })).toHaveCount(0);

  await become({ classLevel: '8' });
  await page.goto('/en/dashboard');
  await expect(main.getByRole('heading', { name: 'Topics to revise' })).toBeVisible();
  await page.goto('/en/practice');
  await expect(main.getByRole('tab')).toHaveText(['My tests', 'Revision']);
  await page.goto('/en/learn');
  await expect(main.getByRole('tab')).toHaveText(['My subjects', 'Study plan', 'Courses']);
  for (const url of ['/en/explore', '/en/explore/all']) {
    await page.goto(url);
    await expect(main.getByText('My Practice Tests').first()).toBeVisible();
    await expect(main.getByText('Previous Year Questions')).toHaveCount(0);
    await expect(main.getByText('Current Affairs')).toHaveCount(0);
  }

  await become({});
  await page.goto('/en/practice');
  await expect(main.getByRole('tab')).toHaveText(['My tests', 'Revision', 'Past papers']);
});

test('a saved link still opens a page the menu leaves out', async ({ page }) => {
  await become({ classLevel: 'UKG' });
  for (const href of ['/pyq', '/current-affairs', '/exam-notices', '/my-quizzes', '/revision', '/practice', '/explore']) {
    const res = await page.goto(`/en${href}`);
    expect(res?.status(), href).toBe(200);
    expect(new URL(page.url()).pathname, href).toBe(`/en${href}`);
    await expect(page.locator('#main-content')).toBeVisible();
  }
});

test('moving up a class, or choosing a government exam, changes the menu on the next page', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await become({ classLevel: 'UKG' });
  await page.goto('/en/dashboard');
  await expectMenu(sideMenu(page), 'en', [TUTOR], PRACTICE);
  await become({ classLevel: '1' });
  await page.reload();
  await expectMenu(sideMenu(page), 'en', PRACTICE, GOVERNMENT);
  // An exam with no school course is a government exam.
  const exam = await prisma.exam.findFirstOrThrow({ where: { courses: { none: { classLevel: { not: null } } } }, select: { id: true } });
  await become({ classLevel: '12', targetExamId: exam.id });
  await page.reload();
  await expectMenu(sideMenu(page), 'en', GOVERNMENT, []);
});

test("an institute's student keeps Tests and My batch, on top of their group", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const org = await prisma.organization.findFirstOrThrow({ where: { status: 'ACTIVE' }, select: { id: true } });
  await become({ classLevel: '10' }, org.id);
  await page.goto('/en/dashboard');
  await expectMenu(sideMenu(page), 'en', ['/tests', '/my-batch', ...PRACTICE], GOVERNMENT);
  await become({ classLevel: 'UKG' }, org.id);
  await page.reload();
  await expectMenu(sideMenu(page), 'en', LEARN, ['/tests', '/my-batch']);
});

test("an item's own switch still hides it when the group would show it", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await become({});
  await setFlag('student_tutor', false);
  try {
    await page.goto('/en/dashboard');
    await expectMenu(sideMenu(page), 'en', GOVERNMENT, [TUTOR]);
  } finally {
    await setFlag('student_tutor', true);
  }
});

test('switched off, every student has the full menu', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await become({ classLevel: 'UKG' });
  await setFlag('student_menu_groups', false);
  try {
    await page.goto('/en/dashboard');
    await expectMenu(sideMenu(page), 'en', [...LEARN, ...PRACTICE, ...GOVERNMENT, TUTOR, '/doubts', '/explore'], []);
    await page.setViewportSize(PHONE);
    await expect(page.locator('nav.fixed').getByRole('link')).toHaveCount(5);
  } finally {
    await setFlag('student_menu_groups', true);
  }
});
