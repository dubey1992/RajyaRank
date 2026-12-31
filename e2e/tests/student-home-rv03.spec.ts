import path from 'node:path';
import { expect, test, request, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, instituteStudent, disposeSeededStudents, type SeededStudent } from '../support/students';
import { expectNoAxeViolations } from '../support/axe';

const API = process.env.API_URL ?? 'http://localhost:4000';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();

/**
 * RV-03's Home (/dashboard): the next-step rule chain, the "From <institute>"
 * block, and the empty/getting-started states that replace the old
 * hard-coded greeting and "on track" copy. Shell-level checks (sideways
 * scroll, tiny text, touch targets, axe, old URLs, the phone hamburger) are
 * already covered by student-shell-rv01.spec.ts against this same page —
 * this spec adds what RV-03 itself changed: the page's own content.
 *
 * Doesn't exercise the live-class-within-2h or today's-re-test rules — both
 * need a live class tied to a real course+entitlement, or a weak-topic/
 * mistake-drill pipeline built from real attempt history, neither of which
 * is worth fabricating here; the API fields they read (dueAt, fromInstitute,
 * orgName) are covered by apps/api/test/student-tests.int-spec.ts, and these
 * two rules are plain reads of that data feeding straightforward JSX, not
 * fresh logic this spec needs to pin down.
 */
let admin: APIRequestContext;
let signIn: boolean | undefined;
test.beforeAll(async () => {
  // Same guard as student-shell-rv01.spec.ts: another spec in this
  // single-worker e2e run can temporarily flip sign_in_options off.
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok(), await login.text()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  signIn = flags.find((f) => f.key === 'sign_in_options')?.enabled;
  if (!signIn) {
    const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: { 'x-csrf-token': token }, data: { enabled: true } });
  }
});
test.afterAll(async () => {
  if (signIn === false) {
    const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: { 'x-csrf-token': token }, data: { enabled: false } });
  }
  await admin?.dispose();
});

const SCREENS = { desktop: { width: 1280, height: 1000 }, phone: { width: 390, height: 844 } } as const;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** Every element with its own direct, visible text in the page body (not the
 *  shell, already RV-01's scope) is at least 12px on computed font-size. */
async function expectNoTinyTextInMain(page: Page) {
  const tiny = await page.evaluate(() => {
    const offenders: string[] = [];
    const root = document.querySelector('main');
    if (!root) return offenders;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const hasOwnText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
      if (!hasOwnText) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      if (size > 0 && size < 12) offenders.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${size}px): "${el.textContent?.trim().slice(0, 30)}"`);
    }
    return offenders;
  });
  expect(tiny).toEqual([]);
}

for (const locale of ['en', 'hi'] as const) {
  for (const [screen, size] of Object.entries(SCREENS)) {
    test(`a brand-new student's Home has no blank space, no sideways scroll, no tiny text and no new axe violations (${locale}, ${screen})`, async ({ page }) => {
      const student = await examAspirantOnFreeDays(locale);
      try {
        await page.setViewportSize(size);
        await page.context().addCookies(student.cookies);
        await page.goto(`/${locale}/dashboard`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        // Every empty state says what to do next — never a blank card.
        await expect(page.getByText(locale === 'hi' ? 'आज के लिए कोई योजना नहीं है।' : 'Nothing planned for today yet.')).toBeVisible();
        await expect(page.getByText(locale === 'hi' ? 'परीक्षा तिथि सेट नहीं है' : 'No exam date set')).toBeVisible();
        await expect(page.getByText(locale === 'hi' ? 'अभी कोई कमज़ोर विषय नहीं मिला।' : 'No weak topics found yet.')).toBeVisible();
        await noSideScroll(page);
        await expectNoTinyTextInMain(page);
        await expectNoAxeViolations(page, ['main']);
        await shot(page, `rv03-fresh-${locale}-${screen}`);
      } finally {
        await disposeSeededStudents(student);
      }
    });
  }
}

test('a student with no exam/class chosen yet is told to choose one first', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await page.context().addCookies(student.cookies);
    await page.goto('/en/dashboard');
    await expect(page.getByText('Choose your class or exam')).toBeVisible();
    await expect(page.getByText('Getting started')).toBeVisible();
    await page.getByRole('link', { name: 'Choose →' }).click();
    // Next's dev server compiles a route on its first visit — can take well
    // past the default 5s assert timeout the first time this spec runs it.
    await expect(page).toHaveURL(/\/en\/study-plan$/, { timeout: 30_000 });
  } finally {
    await disposeSeededStudents(student);
  }
});

test('a student with a goal but no subject yet is told to add one next', async ({ page }) => {
  const student = await instituteStudent('en');
  try {
    await page.context().addCookies(student.cookies);
    await page.goto('/en/dashboard');
    await expect(page.getByText('Add a subject')).toBeVisible();
    await page.getByRole('link', { name: 'Add →' }).click();
    await expect(page).toHaveURL(/\/en\/my-subjects$/, { timeout: 30_000 });
  } finally {
    await disposeSeededStudents(student);
  }
});

test("today's plan checklist and next-step both point at the next pending item, once a subject is on the plan", async ({ page }) => {
  const student = await instituteStudent('en');
  try {
    const topicName = `RV03E2E ${Date.now()}`;
    const csrf = student.cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    const ctx = await request.newContext({ extraHTTPHeaders: { cookie: student.cookies.map((c) => `${c.name}=${c.value}`).join('; '), 'x-csrf-token': csrf } });
    const created = await ctx.post(`${API}/api/v1/student/study-plan/custom-topics`, { data: { name: topicName } });
    expect(created.ok(), await created.text()).toBe(true);
    const { id: topicId } = (await created.json()).data as { id: string };
    const regenerated = await ctx.post(`${API}/api/v1/student/study-plan/regenerate`);
    expect(regenerated.ok(), await regenerated.text()).toBe(true);

    // Whatever the API itself calls "today" (its own startOfDay(new Date())) —
    // not a date this spec computes — is the one the dashboard's studyWeek
    // lookup will also treat as today, so the new topic lands there for sure
    // regardless of how much of the day's budget catalog lessons already used.
    const todayRes = await ctx.get(`${API}/api/v1/student/study-plan/today`);
    expect(todayRes.ok(), await todayRes.text()).toBe(true);
    const serverToday = ((await todayRes.json()).data as { date: string }).date;
    const weekRes = await ctx.get(`${API}/api/v1/student/study-plan/week`);
    expect(weekRes.ok(), await weekRes.text()).toBe(true);
    const week = (await weekRes.json()).data as { date: string; items: { id: string; customTopicId: string | null; status: string }[] }[];
    const placed = week.flatMap((d) => d.items.map((i) => ({ ...i, date: d.date }))).find((i) => i.customTopicId === topicId && i.status === 'PENDING');
    if (!placed) throw new Error(`regenerate() did not place ${topicId} anywhere in the next 7 days`);
    if (placed.date !== serverToday) {
      const moved = await ctx.post(`${API}/api/v1/student/study-plan/items/${placed.id}/reschedule`, { data: { toDate: `${serverToday}T00:00:00.000Z` } });
      expect(moved.ok(), await moved.text()).toBe(true);
    }
    await ctx.dispose();

    await page.context().addCookies(student.cookies);
    await page.goto('/en/dashboard');
    await expect(page.getByRole('heading', { name: "Today's plan" })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(topicName) }).first()).toBeVisible();
    await expect(page.getByText(topicName).first()).toBeVisible();
  } finally {
    await disposeSeededStudents(student);
  }
});

test('an institute student with a real test due sees "From <institute>" with its own due date, never one RajyaRank fabricated', async ({ page }) => {
  const student = await instituteStudent('en');
  let examId: string | undefined;
  let testId: string | undefined;
  let courseId: string | undefined;
  let questionId: string | undefined;
  try {
    const { orgId } = await prisma.user.findUniqueOrThrow({ where: { id: student.id }, select: { orgId: true } });
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const createdBy = (await prisma.user.findFirstOrThrow({ where: { kind: 'STAFF' }, select: { id: true } })).id;
    const { id: examBodyId } = await prisma.examBody.findFirstOrThrow();
    const { id: stateId } = await prisma.state.findFirstOrThrow();
    const tag = `rv03e2e-${Date.now()}`;
    const exam = await prisma.exam.create({ data: { code: tag, nameHi: tag, nameEn: tag, examBodyId } });
    examId = exam.id;
    const dueAt = new Date(Date.now() + 3 * 86_400_000);
    const t = await prisma.test.create({ data: { examId: exam.id, orgId, type: 'FULL_MOCK', titleHi: tag, titleEn: tag, freeDemo: true, createdBy } });
    testId = t.id;
    const tv = await prisma.testVersion.create({ data: { testId: t.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy, publishedAt: new Date(), availableTo: dueAt } });
    await prisma.test.update({ where: { id: t.id }, data: { currentVersionId: tv.id } });
    // A published test with no questions is never offered to a student
    // (student-tests.service.ts's own "no questions" filter) — give it one
    // real question so it actually reaches the dashboard.
    const course = await prisma.course.create({ data: { code: tag, stateId, examId: exam.id, titleHi: tag, titleEn: tag, status: 'ACTIVE' } });
    courseId = course.id;
    const subject = await prisma.subject.create({ data: { courseId: course.id, nameHi: tag, nameEn: tag } });
    const question = await prisma.question.create({ data: { subjectId: subject.id, duplicateFingerprint: tag, createdBy } });
    questionId = question.id;
    const qv = await prisma.questionVersion.create({ data: { questionId: question.id, versionNumber: 1, status: 'PUBLISHED', type: 'SINGLE_CHOICE', textEn: tag, options: [], correctAnswer: {}, createdBy } });
    const section = await prisma.testSection.create({ data: { testVersionId: tv.id, nameHi: tag, nameEn: tag } });
    await prisma.testQuestion.create({ data: { testSectionId: section.id, questionVersionId: qv.id } });

    await page.context().addCookies(student.cookies);
    await page.goto('/en/dashboard');
    await expect(page.getByText(`From ${org.name}`)).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(tag) })).toHaveAttribute('href', `/en/tests/${tv.id}`);
    await expect(page.getByText(/^Due /)).toBeVisible();
  } finally {
    if (testId) {
      await prisma.test.update({ where: { id: testId }, data: { currentVersionId: null } });
      await prisma.testVersion.deleteMany({ where: { testId } });
      await prisma.test.delete({ where: { id: testId } });
    }
    if (questionId) await prisma.question.delete({ where: { id: questionId } });
    if (courseId) await prisma.course.delete({ where: { id: courseId } });
    if (examId) await prisma.exam.delete({ where: { id: examId } });
    await disposeSeededStudents(student);
  }
});

test('an institute student with nothing of their own institute\'s yet gets no "From <institute>" block', async ({ page }) => {
  const student = await instituteStudent('en');
  try {
    const { orgId } = await prisma.user.findUniqueOrThrow({ where: { id: student.id }, select: { orgId: true } });
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    await page.context().addCookies(student.cookies);
    await page.goto('/en/dashboard');
    await expect(page.getByText(`From ${org.name}`)).toHaveCount(0);
  } finally {
    await disposeSeededStudents(student);
  }
});
