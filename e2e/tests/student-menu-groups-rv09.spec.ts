import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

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
type Student = { id: string; ctx: APIRequestContext; cookies: Parameters<BrowserContext['addCookies']>[0] };

let admin: APIRequestContext;
let csrf: string;
let savedGroupsFlag: boolean;
let savedTutorFlag: boolean;
let savedMySubjectsFlag: boolean;

async function setFlag(key: string, enabled: boolean) {
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': csrf }, data: { enabled, orgIds: [], percent: null } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function student(tag: string, classLevel: string | null, orgId: string | null = null, targetExamId: string | null = null): Promise<Student> {
  const email = `menu-grp-${tag}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  const res = await ctx.post(`${API}/api/v1/auth/student/email-code/verify`, { data: { email, code: '555555', locale: 'en' } });
  expect(res.ok(), await res.text()).toBe(true);
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  if (orgId) await prisma.user.update({ where: { id }, data: { orgId } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), classLevel, targetExamId } });
  return { id, ctx, cookies: (await ctx.storageState()).cookies as Student['cookies'] };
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
  csrf = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  savedGroupsFlag = flags.find((f) => f.key === 'student_menu_groups')!.enabled;
  savedTutorFlag = flags.find((f) => f.key === 'student_tutor')!.enabled;
  savedMySubjectsFlag = flags.find((f) => f.key === 'my_subjects')!.enabled;
  // My subjects is its own item behind its own switch (RV-01) — turn it on so
  // these tests see the age-group grid's own effect, not that unrelated one.
  await setFlag('my_subjects', true);
});
test.afterAll(async () => {
  if (savedGroupsFlag !== undefined) await setFlag('student_menu_groups', savedGroupsFlag);
  if (savedTutorFlag !== undefined) await setFlag('student_tutor', savedTutorFlag);
  if (savedMySubjectsFlag !== undefined) await setFlag('my_subjects', savedMySubjectsFlag);
  await admin?.dispose();
  await prisma.$disconnect();
});

const W = {
  pyq: 'Previous year papers', currentAffairs: 'Current affairs', examNotices: 'Exam notices',
  myQuizzes: 'My practice tests', tests: 'Tests', batch: 'My batch', tutor: 'RajyaRank AI Tutor',
  studyPlan: 'Study plan', mySubjects: 'My subjects', myCourses: 'My courses', live: 'Live classes',
  doubts: 'My doubts', revision: 'Revision',
};

async function menuOn(page: Page, cookies: Student['cookies']) {
  // The project's default device (Pixel 5) is a phone, where the desktop
  // side nav is hidden entirely — force a desktop viewport to reach it.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.context().addCookies(cookies);
  await page.goto('/en/dashboard');
  return page.locator('aside[aria-label]');
}

for (const [tag, classLevel, expectShown, expectHidden] of [
  ['group1', 'UKG', [W.mySubjects, W.studyPlan, W.myCourses, W.live, W.tutor], [W.myQuizzes, W.revision, W.pyq, W.tests, W.doubts, W.currentAffairs, W.examNotices, W.batch]],
  ['group2', '8', [W.mySubjects, W.myQuizzes, W.tutor, W.doubts], [W.pyq, W.currentAffairs, W.examNotices]],
  ['group3', '11', [W.mySubjects, W.myQuizzes, W.tutor, W.doubts], [W.pyq, W.currentAffairs, W.examNotices]],
  ['group4-no-class', null, [W.pyq, W.currentAffairs, W.examNotices, W.myQuizzes, W.tutor], []],
] as const) {
  test(`${tag}: an independent student with classLevel=${classLevel} sees the right items`, async ({ page }) => {
    await setFlag('student_menu_groups', true);
    const s = await student(tag, classLevel);
    try {
      const side = await menuOn(page, s.cookies);
      for (const label of expectShown) await expect(side.getByRole('link', { name: label, exact: true })).toBeVisible();
      for (const label of expectHidden) await expect(side.getByRole('link', { name: label, exact: true })).toHaveCount(0);
      // Me and Help are footer links the grid can never hide (Home has no
      // separate side-menu entry of its own — nothing to hide in the first
      // place, since the logo always goes to the dashboard).
      await expect(page.getByRole('link', { name: 'Profile and settings', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Help', exact: true })).toBeVisible();
      await shot(page, `menu-groups-${tag}`);
    } finally {
      await s.ctx.dispose();
    }
  });
}

test('a class 11/12 student with a target exam counts as group 4, not group 3', async ({ page }) => {
  await setFlag('student_menu_groups', true);
  const exam = await prisma.exam.findFirstOrThrow({ select: { id: true } });
  const s = await student('g3-with-exam', '12', null, exam.id);
  try {
    const side = await menuOn(page, s.cookies);
    await expect(side.getByRole('link', { name: W.pyq, exact: true })).toBeVisible();
    await expect(side.getByRole('link', { name: W.currentAffairs, exact: true })).toBeVisible();
  } finally {
    await s.ctx.dispose();
  }
});

test('an institute student keeps Tests/My batch from the institute rule, on top of their group', async ({ page }) => {
  await setFlag('student_menu_groups', true);
  const org = await prisma.organization.findFirstOrThrow({ where: { status: 'ACTIVE' }, select: { id: true } });
  const s = await student('institute', '10', org.id);
  try {
    const side = await menuOn(page, s.cookies);
    await expect(side.getByRole('link', { name: W.tests, exact: true })).toBeVisible();
    await expect(side.getByRole('link', { name: W.batch, exact: true })).toBeVisible();
    // Group 2/3's own grid still hides the government-exam items.
    await expect(side.getByRole('link', { name: W.pyq, exact: true })).toHaveCount(0);
  } finally {
    await s.ctx.dispose();
  }
});

test("an item's own feature switch still hides it even when the student's group would show it", async ({ page }) => {
  await setFlag('student_menu_groups', true);
  await setFlag('student_tutor', false);
  const s = await student('tutor-off', null); // group 4 — the grid shows the tutor
  try {
    const side = await menuOn(page, s.cookies);
    await expect(side.getByRole('link', { name: W.tutor, exact: true })).toHaveCount(0);
  } finally {
    await setFlag('student_tutor', true);
    await s.ctx.dispose();
  }
});

test('the student_menu_groups switch off shows every student the full menu, regardless of class', async ({ page }) => {
  await setFlag('student_menu_groups', false);
  const s = await student('switch-off', 'UKG'); // would be group 1 if the switch were on
  try {
    const side = await menuOn(page, s.cookies);
    for (const label of [W.pyq, W.currentAffairs, W.examNotices, W.myQuizzes, W.revision, W.doubts]) {
      await expect(side.getByRole('link', { name: label, exact: true })).toBeVisible();
    }
  } finally {
    await s.ctx.dispose();
  }
});
