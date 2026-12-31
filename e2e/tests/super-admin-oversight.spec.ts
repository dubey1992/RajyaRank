import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';

/** All Students and All Tests (switch super_admin_oversight). Needs the API and
 *  the admin site, AUTH_DEV_SKIP_MFA=true on the API, and DATABASE_URL set to
 *  the database it uses (a copy: this adds institutes, students and tests).
 *  Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
let run = '';
let admin: APIRequestContext;
let wasOn = false;
let ids: Record<'riya' | 'test' | 'org', string>;

async function setSwitch(enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/super_admin_oversight`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function signIn(page: Page, who: string) {
  const res = await page.request.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: who, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBe(true);
}
/** Every page is also checked for sideways scrolling. */
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${test.info().project.name}-${name}.png`), fullPage: true });
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  run = Date.now().toString().slice(-8);
  admin = await request.newContext();
  expect((await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: PASSWORD } })).ok()).toBe(true);
  wasOn = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[]).find((f) => f.key === 'super_admin_oversight')!.enabled;

  const org = await prisma.organization.create({ data: { name: `Sunrise ${run}`, code: `SUN${run}` } });
  const demo = await prisma.organization.create({ data: { name: `Showroom ${run}`, code: `SHOW${run}`, isDemo: true } });
  const add = (name: string, orgId: string | null, phone: string | null, more: object = {}) => prisma.user.create({
    data: { kind: 'STUDENT', status: 'ACTIVE', email: `${name.toLowerCase()}-${run}@example.com`, phone, displayName: `${name} ${run}`, orgId, studentProfile: { create: { fullName: `${name} ${run}`, ...more } } },
  });
  const riya = await add('Riya', org.id, `+9198${run}`, { classLevel: '10', board: 'CBSE' });
  const dev = await add('Dev', demo.id, null);
  await add('Kabir', null, null, { customExamName: 'State Forest Guard' });
  await prisma.user.createMany({ data: Array.from({ length: 52 }, (_, i) => ({ kind: 'STUDENT', status: 'ACTIVE', displayName: `Learner${i} ${run}`, orgId: org.id })) });

  const { id: examId, courses } = await prisma.exam.findFirstOrThrow({ where: { courses: { some: {} } }, include: { courses: true } });
  const batch = await prisma.batch.create({ data: { courseId: courses[0].id, orgId: org.id, code: `M${run}`, nameHi: 'सुबह का बैच', nameEn: 'Morning batch', memberships: { create: { studentId: riya.id } } } });
  for (const [days, status] of [[1, 'PRESENT'], [2, 'ABSENT'], [3, 'PRESENT']] as const) {
    const at = new Date(Date.now() - days * 86_400_000);
    await prisma.batchSession.create({ data: { batchId: batch.id, startsAt: at, endsAt: at, attendance: { create: { studentId: riya.id, status } } } });
  }
  const subject = await prisma.subject.findFirstOrThrow();
  const question = async (type: string, textHi: string, textEn: string, options: object[], correctAnswer: unknown) => {
    const q = await prisma.question.create({ data: { subjectId: subject.id, duplicateFingerprint: `${run}-${type}`, createdBy: 'x' } });
    return prisma.questionVersion.create({ data: { questionId: q.id, versionNumber: 1, status: 'PUBLISHED', type, textHi, textEn, options, correctAnswer, explanationHi: 'यह सीधे सूत्र से मिलता है।', explanationEn: 'This follows from the formula.', createdBy: 'x' } });
  };
  const questions = [
    await question('SINGLE_CHOICE', '7 × 8 कितना होता है?', 'What is 7 × 8?', [{ key: 'A', hi: '54', en: '54' }, { key: 'B', hi: '56', en: '56' }], ['B']),
    await question('NUMERIC', '12 का वर्ग लिखिए।', 'Write the square of 12.', [], { value: 144 }),
    await question('TRUE_FALSE', '2 अभाज्य संख्या है।', '2 is a prime number.', [], ['TRUE']),
  ];
  const made = await prisma.test.create({ data: { examId, orgId: org.id, type: 'CHAPTER', titleHi: `गुणा टेस्ट ${run}`, titleEn: `Multiplication test ${run}`, createdBy: 'x' } });
  const version = await prisma.testVersion.create({
    data: { testId: made.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy: 'x', publishedAt: new Date(), sections: { create: { nameHi: 'गणित', nameEn: 'Maths', questions: { create: questions.map((q, i) => ({ questionVersionId: q.id, sequence: i })) } } } },
  });
  await prisma.test.update({ where: { id: made.id }, data: { currentVersionId: version.id } });
  for (const [studentId, score] of [[riya.id, 2], [dev.id, 3]] as const) await prisma.attempt.create({ data: { studentId, testVersionId: version.id, status: 'SUBMITTED', score, maxScore: 3, expiresAt: new Date(), submittedAt: new Date() } });
  ids = { riya: riya.id, test: made.id, org: org.id };
});
test.afterAll(async () => {
  await setSwitch(wasOn);
  await admin.dispose();
  await prisma.$disconnect();
});

test('off: no menu items, and the pages say how to turn them on', async ({ page }) => {
  await setSwitch(false);
  await signIn(page, 'super-admin@rajyarank.dev');
  await page.goto('/en/admin/explore/all');
  await expect(page.getByText('Independent Students').first()).toBeVisible();
  await expect(page.getByText('All Students', { exact: true })).toHaveCount(0);
  for (const at of ['all-students', 'all-tests', `all-students/${ids.riya}`, `all-tests/${ids.test}`]) {
    await page.goto(`/en/admin/${at}`);
    await expect(page.getByText('This page is off.')).toBeVisible();
    await expect(page.getByText(`Riya ${run}`)).toHaveCount(0);
  }
  await look(page, 'en-off');
  await page.goto('/en/admin/independent-students');
  await expect(page.getByText('Kabir', { exact: false }).first()).toBeVisible();
});

test('on: search, filters in the address, and pages of 50', async ({ page }) => {
  await setSwitch(true);
  await signIn(page, 'super-admin@rajyarank.dev');
  await page.goto('/en/admin/explore/all');
  await expect(page.getByText('All Students', { exact: true }).first()).toBeAttached();
  await expect(page.getByText('All Tests', { exact: true }).first()).toBeAttached();

  await page.goto('/en/admin/all-students');
  await page.getByRole('searchbox', { name: 'Search' }).fill(run);
  await expect(page.getByText('54 students')).toBeVisible();
  await expect(page.getByText('1 more in demo institutes, not counted')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(50);
  await page.getByRole('link', { name: 'Next' }).click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await expect(page.locator('tbody')).toContainText('Demo');
  await look(page, 'en-page2');

  // A new filter starts again from page 1.
  await page.getByRole('combobox', { name: 'Institute', exact: true }).fill(`Sunrise ${run} (SUN${run})`);
  await expect(page).toHaveURL(new RegExp(`org=${ids.org}`));
  await expect(page.getByText('53 students')).toBeVisible();
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
  await page.getByRole('combobox', { name: 'Class or exam' }).selectOption('class:10');
  await expect(page.getByText('1 student', { exact: true })).toBeVisible();
  const row = page.locator('tbody tr');
  await expect(row).toContainText(`Riya ${run}`);
  await expect(row).toContainText('ri•••@example.com');
  await expect(row).toContainText(`•••••${run.slice(-3)}`);
  await expect(row).not.toContainText(`riya-${run}`);
  await expect(row).not.toContainText(`98${run}`);
  await look(page, 'en-filtered');

  await page.goBack();
  await expect(page.getByText('53 students')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Class or exam' })).toHaveValue('');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL(/all-students$/);
  await expect(page.getByRole('searchbox', { name: 'Search' })).toHaveValue('');
  await page.getByRole('combobox', { name: 'Institute', exact: true }).fill('No institute');
  await expect(page).toHaveURL(/org=NONE/);
  await expect(page.locator('tbody')).toContainText('State Forest Guard');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toBe('all-students.csv');
});

test('a student opens in both languages, view only, and it is recorded', async ({ page }) => {
  await signIn(page, 'super-admin@rajyarank.dev');
  for (const [locale, words] of [['en', ['Morning batch', 'Present: 2', 'Absent: 1', 'Test results (1)', `Multiplication test ${run}`, 'Class 10']], ['hi', ['सुबह का बैच', 'उपस्थित: 2', 'टेस्ट परिणाम (1)', `गुणा टेस्ट ${run}`, 'कक्षा 10']]] as const) {
    await page.goto(`/${locale}/admin/all-students?q=${run}&org=${ids.org}&study=class:10`);
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await look(page, `${locale}-students`);
    await page.getByRole('link', { name: `Riya ${run}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: `Riya ${run}` })).toBeVisible();
    await expect(page.getByText(`+9198${run}`)).toBeVisible();
    await expect(page.getByText(`riya-${run}@example.com`)).toBeVisible();
    for (const w of words) await expect(page.getByText(w, { exact: false }).first()).toBeVisible();
    await expect(page.locator('main').getByRole('button')).toHaveCount(0);
    await look(page, `${locale}-student`);
  }
  // Listing never counts as opening: one entry for each language above.
  expect(await prisma.auditLog.count({ where: { action: 'oversight.student_opened', targetId: ids.riya } })).toBe(2);
  await page.goto('/en/admin/activities');
  await expect(page.getByText('Opened a student').first()).toBeVisible();
});

test('a test shows its questions, answers and results', async ({ page }) => {
  await signIn(page, 'super-admin@rajyarank.dev');
  for (const [locale, name, words] of [['en', `Multiplication test ${run}`, ['✓ Correct answer', 'Answer: 144', 'Answer: True', 'Demo students are listed here']], ['hi', `गुणा टेस्ट ${run}`, ['✓ सही उत्तर', 'उत्तर: 144', 'उत्तर: सही']]] as const) {
    await page.goto(`/${locale}/admin/all-tests?org=${ids.org}&status=PUBLISHED&type=CHAPTER`);
    const row = page.locator('tbody tr');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('67%'); // the demo student's 100% is left out
    await look(page, `${locale}-tests`);
    await page.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    for (const w of words) await expect(page.getByText(w, { exact: false }).first()).toBeVisible();
    await expect(page.locator('main').getByRole('button')).toHaveCount(0);
    await look(page, `${locale}-test`);
  }
});

test('an Academic Head is refused', async ({ page }) => {
  await signIn(page, 'head@greenvalley.dev');
  for (const at of ['all-students', `all-tests/${ids.test}`]) {
    await page.goto(`/en/admin/${at}`);
    await expect(page.getByText('Access denied')).toBeVisible();
  }
});
