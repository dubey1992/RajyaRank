import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** OL-02: a new student says what they want and starts, whatever they pick.
 *  555555 is accepted as a code on a local API only.
 *  Run with DATABASE_URL set to the database the API uses: it adds questions to
 *  make Class 7 ready, and removes them again. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEYS = ['sign_in_options', 'simple_start', 'tutor_parent_consent'];
const CHILD = '2017-05-04';
const ADULT = '1999-05-04';
let admin: APIRequestContext;
let cookies: Parameters<BrowserContext['addCookies']>[0];
let studentId: string;
const questionIds: string[] = [];
let before: { key: string; enabled: boolean }[];

async function post(ctx: APIRequestContext, method: 'post' | 'put', path: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${path}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${path}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => post(admin, 'put', `admin/feature-flags/${key}`, { enabled });

/** One account, signed in once (five sign-ins a minute is the limit) and made new again for each test. */
async function signUp() {
  const email = `ol02-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale: 'en' });
  cookies = (await ctx.storageState()).cookies;
  studentId = (await prisma.user.findFirstOrThrow({ where: { email } })).id;
  await ctx.dispose();
}
async function newStudent(page: Page, path = 'dashboard') {
  await prisma.studentProfile.update({
    where: { userId: studentId },
    data: { onboardedAt: null, dateOfBirth: null, isMinor: false, targetExamId: null, customExamName: null, learningGoal: null, stateId: null, classLevel: null, board: null, collegeCourse: null },
  });
  await page.context().addCookies(cookies);
  await page.goto(`/en/${path}`);
  if (path === 'dashboard') await expect(page.getByRole('heading', { name: 'What do you want to do?' })).toBeVisible();
  await page.waitForLoadState('networkidle'); // a click before the page is ready is lost
}
const pick = (page: Page, name: string) => page.getByRole('button', { name }).click();
const dob = (page: Page, value: string) => page.getByLabel('Date of birth').fill(value);

/** Gives every Class 7 topic enough published questions for the placement test. */
async function makeClass7Ready() {
  const course = await prisma.course.findFirstOrThrow({ where: { classLevel: 7, status: 'ACTIVE', deletedAt: null } });
  const topics = await prisma.topic.findMany({ where: { deletedAt: null, chapter: { subject: { courseId: course.id } } }, include: { chapter: true } });
  const createdBy = (await prisma.user.findFirstOrThrow({ where: { email: 'super-admin@rajyarank.dev' } })).id;
  const each = Math.max(2, Math.ceil(20 / topics.length));
  for (const topic of topics) {
    for (let i = 0; i < each; i++) {
      const q = await prisma.question.create({
        data: {
          subjectId: topic.chapter.subjectId, chapterId: topic.chapterId, topicId: topic.id, duplicateFingerprint: `ol02-${topic.id}-${i}`, createdBy,
          versions: { create: { versionNumber: 1, status: 'PUBLISHED', type: 'SINGLE_CHOICE', textHi: '2 + 2 = ?', textEn: '2 + 2 = ?', options: [{ key: 'A', hi: '4', en: '4' }, { key: 'B', hi: '5', en: '5' }], correctAnswer: ['A'], createdBy } },
        },
        include: { versions: true },
      });
      questionIds.push(q.id);
      await prisma.question.update({ where: { id: q.id }, data: { currentVersionId: q.versions[0].id } });
    }
  }
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await request.newContext();
  await post(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  for (const key of KEYS) await setSwitch(key, true);
  await makeClass7Ready();
  await signUp();
});
test.afterAll(async () => {
  for (const f of before) await setSwitch(f.key, f.enabled);
  await admin.dispose();
  await prisma.question.updateMany({ where: { id: { in: questionIds } }, data: { currentVersionId: null } });
  await prisma.question.deleteMany({ where: { id: { in: questionIds } } });
  await prisma.$disconnect();
});
test.beforeEach(() => test.setTimeout(90_000));

test('school: Nursery and Class 12 can be picked, and the class can be changed later', async ({ page }) => {
  await newStudent(page);
  await pick(page, 'Study my school subjects');
  await expect(page.getByText(/soon/i)).toHaveCount(0);
  await pick(page, 'Continue');
  await expect(page.getByText('Choose your class.')).toBeVisible();
  await expect(page.getByText('Enter the correct date of birth.')).toBeVisible();
  await pick(page, 'Nursery');
  await expect(page.getByText('a parent sits with the child')).toBeVisible();
  // Scoped to #main-content: the shell's own header logo link now has an
  // aria-label ("...go to dashboard") that contains "board" as a substring
  // and would otherwise match getByLabel('Board') too (RV-??, clickable logo).
  await page.locator('#main-content').getByLabel('Board').selectOption('ICSE');
  await dob(page, CHILD);
  await pick(page, 'Continue');
  await expect(page.getByText('Nursery · ICSE')).toBeVisible();
  await expect(page.getByRole('link', { name: /placement test/ })).toHaveCount(0);

  await page.goto('/en/account');
  await page.locator('section', { hasText: 'Class and date of birth' }).getByRole('link', { name: 'Change' }).click();
  await page.waitForURL(/start\?edit=school/);
  await page.waitForLoadState('networkidle');
  await expect(page.getByLabel('Date of birth')).toHaveValue(CHILD);
  await page.getByRole('button', { name: 'Class 12' }).click();
  await pick(page, 'Continue');
  await expect(page.getByText('Class 12 · ICSE')).toBeVisible();
  // The tutor waits for a parent; the student's own topics don't.
  await page.getByRole('link', { name: /Learn with RajyaRank AI Tutor/ }).click();
  await expect(page.getByRole('heading', { name: 'Ask your parent to confirm' })).toBeVisible();
  await page.goto('/en/study-plan');
  await expect(page.getByText('Class 12 · ICSE')).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Add topic' })).toBeVisible();
});

test('the placement test shows only for a ready class, and is optional', async ({ page }) => {
  await newStudent(page);
  await pick(page, 'Study my school subjects');
  await page.getByRole('button', { name: 'Class 7', exact: true }).click();
  await dob(page, ADULT);
  await pick(page, 'Continue');
  await page.getByRole('link', { name: /placement test \(optional\)/ }).click();
  await expect(page.getByText(/Question 1 of/)).toBeVisible({ timeout: 30_000 });
  await pick(page, '← Back');
  await pick(page, 'Leave');
  await expect(page.getByRole('heading', { name: 'What’s next?' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await pick(page, 'Change: Class');
  await page.getByRole('button', { name: 'Class 6', exact: true }).click();
  await pick(page, 'Continue');
  await expect(page.getByRole('heading', { name: 'What’s next?' })).toBeVisible();
  await expect(page.getByRole('link', { name: /placement test/ })).toHaveCount(0);
});

test('exam: a listed exam, or one typed in', async ({ page }) => {
  await newStudent(page);
  await pick(page, 'Prepare for an exam');
  await expect(page.getByRole('combobox', { name: 'Exam' }).locator('option')).not.toHaveCount(1);
  await page.getByRole('combobox', { name: 'Exam' }).selectOption({ index: 1 });
  await pick(page, 'My exam isn’t in the list');
  await page.getByLabel('Exam name').fill('SBI PO');
  await dob(page, ADULT);
  await pick(page, 'Continue');
  await expect(page.getByText('SBI PO')).toBeVisible();
  await page.getByRole('link', { name: /Learn with RajyaRank AI Tutor/ }).click();
  await expect(page.getByRole('heading', { name: 'RajyaRank AI Tutor' })).toBeVisible();
});

test('doubt: one question, then the tutor', async ({ page }) => {
  await newStudent(page);
  await pick(page, 'Just ask a doubt');
  await dob(page, ADULT);
  await pick(page, 'Open the tutor');
  await expect(page.getByRole('heading', { name: 'RajyaRank AI Tutor' })).toBeVisible();
});

for (const path of ['Study my school subjects', 'Prepare for an exam', 'Just ask a doubt', null]) {
  test(`skip: ${path ?? 'the first screen'}`, async ({ page }) => {
    await newStudent(page);
    if (path) await pick(page, path);
    await pick(page, 'Skip for now');
    await page.waitForURL(/\/en\/dashboard/);
    // The greeting is time-of-day (RV-03's Home), not a fixed string — any of
    // the three is fine here; this is only checking that Home itself loaded.
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening)/ })).toBeVisible();
    if (path !== 'Just ask a doubt') return;
    // Nobody's age is guessed: the tutor asks before it opens.
    await page.goto('/en/tutor');
    await page.waitForLoadState('networkidle');
    await dob(page, CHILD);
    await pick(page, 'Open the tutor');
    await expect(page.getByRole('heading', { name: 'Ask your parent to confirm' })).toBeVisible();
  });
}

test('with the switch off, the old start screen is back', async ({ page }) => {
  await setSwitch('simple_start', false);
  try {
    await newStudent(page, 'dashboard?old');
    await page.waitForURL(/self-learning\/start/);
    await expect(page.getByRole('heading', { name: 'What brings you here?' })).toBeVisible();
    await page.goto('/en/start');
    await page.waitForURL(/self-learning\/start/);
    await page.goto('/en/tutor');
    await expect(page.getByRole('heading', { name: 'RajyaRank AI Tutor' })).toBeVisible();
  } finally {
    await setSwitch('simple_start', true);
  }
});
