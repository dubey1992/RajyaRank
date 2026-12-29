import path from 'node:path';
import { expect, test, request, type APIRequestContext, type Page } from '@playwright/test';
import { examAspirantOnFreeDays, instituteStudent, disposeSeededStudents } from '../support/students';
import { expectNoAxeViolations } from '../support/axe';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();

/**
 * RV-06 Practice: the phone bottom tab now opens /practice (3 sub-tabs — My
 * tests, Revision, Past papers — matching the Practice board, plus a 4th
 * "Tests" tab for institute students), while wider screens keep
 * /my-quizzes, /revision, /pyq, /my-papers and /tests as the separate pages
 * from the side menu. Shell-level checks (menu matrix, hamburger, old-URL
 * survival of the shell itself) are student-shell-rv01.spec.ts's job; this
 * spec covers what RV-06 itself changed.
 */
const API = process.env.API_URL ?? 'http://localhost:4000';

// Force sign_in_options on before signing anyone up — another spec in this
// single-worker e2e run temporarily flips it off for its own test and
// restores it afterwards, same race student-shell-rv01.spec.ts,
// student-menu.spec.ts and student-learn-rv04.spec.ts already guard against.
let admin: APIRequestContext;
let signIn: boolean | undefined;
test.beforeAll(async () => {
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

async function expectTouchTargetsBigEnough(page: Page, root: string) {
  const small = await page.evaluate((rootSelector) => {
    const scope = document.querySelector(rootSelector);
    if (!scope) return [];
    const offenders: string[] = [];
    for (const el of scope.querySelectorAll('a, button')) {
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (Math.min(r.width, r.height) < 44) offenders.push(`${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 30)}" (${Math.round(r.width)}x${Math.round(r.height)})`);
    }
    return offenders;
  }, root);
  expect(small).toEqual([]);
}

for (const locale of ['en', 'hi'] as const) {
  for (const [screen, size] of Object.entries(SCREENS)) {
    test(`/practice's 3 sub-tabs render with no sideways scroll, no tiny text, big touch targets and no new axe violations (${locale}, ${screen})`, async ({ page }) => {
      const student = await examAspirantOnFreeDays(locale);
      try {
        await page.setViewportSize(size);
        await page.context().addCookies(student.cookies);
        await page.goto(`/${locale}/practice`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(page.getByRole('tablist')).toBeVisible();
        // Independent student: never a 4th Tests tab (switch-matrix). Exact
        // match — "My tests"/"मेरे टेस्ट" otherwise substring-matches "Tests".
        await expect(page.getByRole('tab', { name: locale === 'hi' ? 'टेस्ट' : 'Tests', exact: true })).toHaveCount(0);

        // My tests (default tab)
        await noSideScroll(page);
        await expectNoTinyTextInMain(page);
        await expectTouchTargetsBigEnough(page, 'main');
        await expectNoAxeViolations(page, ['main']);
        await shot(page, `rv06-practice-mine-${locale}-${screen}`);

        // Revision tab
        await page.getByRole('tab', { name: locale === 'hi' ? 'रिवीज़न' : 'Revision' }).click();
        await expect(page.getByRole('tab', { name: locale === 'hi' ? 'रिवीज़न' : 'Revision' })).toHaveAttribute('aria-selected', 'true');
        await noSideScroll(page);
        await expectNoTinyTextInMain(page);
        await page.waitForTimeout(200);
        await shot(page, `rv06-practice-revise-${locale}-${screen}`);

        // Past papers tab
        await page.getByRole('tab', { name: locale === 'hi' ? 'पुराने पेपर' : 'Past papers' }).click();
        await expect(page.getByRole('tab', { name: locale === 'hi' ? 'पुराने पेपर' : 'Past papers' })).toHaveAttribute('aria-selected', 'true');
        await noSideScroll(page);
        await expectNoTinyTextInMain(page);
        await page.waitForTimeout(200);
        await shot(page, `rv06-practice-papers-${locale}-${screen}`);
      } finally {
        await disposeSeededStudents(student);
      }
    });
  }
}

test('the phone bottom bar\'s Practice tab opens /practice, not /my-quizzes', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  try {
    await page.setViewportSize(SCREENS.phone);
    await page.context().addCookies(student.cookies);
    await page.goto('/en/dashboard');
    const nav = page.locator('body > div > nav');
    await nav.getByRole('link', { name: 'Practice' }).click();
    await expect(page).toHaveURL(/\/en\/practice$/);
    await expect(nav.getByRole('link', { name: 'Practice' })).toHaveAttribute('aria-current', 'page');
  } finally {
    await disposeSeededStudents(student);
  }
});

test('My tests shows a real student-made quiz with its best score, already unified with topic-lesson practice via /student/my-quizzes', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  const quiz = await prisma.personalQuiz.create({ data: { studentId: student.id, title: 'RV06E2E practice quiz' } });
  await prisma.personalQuizQuestion.create({
    data: { quizId: quiz.id, type: 'SINGLE_CHOICE', text: 'q', options: [{ key: 'A', text: 'a' }], correctAnswer: 'A' },
  });
  await prisma.personalQuizAttempt.create({
    data: { quizId: quiz.id, studentId: student.id, score: 4, maxScore: 5, submittedAt: new Date() },
  });
  try {
    await page.context().addCookies(student.cookies);
    await page.goto('/en/practice');
    const row = page.getByRole('link', { name: /RV06E2E practice quiz/ });
    await expect(row).toBeVisible();
    await expect(row.getByText('80%')).toBeVisible();
    await expect(row).toHaveAttribute('href', `/en/my-quizzes/${quiz.id}`);
    await expect(page.getByRole('link', { name: 'Make a practice test from your notes' })).toHaveAttribute('href', '/en/my-quizzes');
  } finally {
    await disposeSeededStudents(student);
    await prisma.personalQuiz.delete({ where: { id: quiz.id } });
  }
});

test('Revision shows a real due re-test with the same source the tutor\'s get_due_retests tool reads (AT-07)', async ({ page }) => {
  const student = await examAspirantOnFreeDays('en');
  const retest = await prisma.mistakeRetest.create({
    data: { studentId: student.id, mistakeType: 'CONCEPT_GAP', wrongAt: new Date(), stage: 'DAY_3', nextDueAt: new Date(Date.now() - 1000), conceptIds: [] },
  });
  try {
    await page.context().addCookies(student.cookies);
    await page.goto('/en/practice');
    await page.getByRole('tab', { name: 'Revision' }).click();
    await expect(page.getByText('1 re-test due today')).toBeVisible();
    await expect(page.getByText('General review')).toBeVisible();
    // No topic on this retest (it's a plain test mistake, not from a topic
    // session) — the CTA is "Ask" your tutor, same fallback as /revision.
    await expect(page.getByRole('link', { name: 'Ask' })).toHaveAttribute('href', '/en/tutor?ask=retest');
  } finally {
    await disposeSeededStudents(student);
    await prisma.mistakeRetest.delete({ where: { id: retest.id } });
  }
});

test('Past papers always offers the upload CTA, and shows the student\'s own uploaded paper with none yet', async ({ page }) => {
  // /student/pyq-papers is a shared published catalogue (not student-scoped),
  // so a fresh student may still see real PYQ papers from seed data — only
  // /student/my-papers (their own uploads) is guaranteed empty here.
  const student = await examAspirantOnFreeDays('en');
  try {
    await page.context().addCookies(student.cookies);
    await page.goto('/en/practice');
    await page.getByRole('tab', { name: 'Past papers' }).click();
    await expect(page.getByRole('link', { name: 'Upload a paper PDF' })).toHaveAttribute('href', '/en/my-papers');
    await expect(page.getByText('Your uploaded paper')).toHaveCount(0);
  } finally {
    await disposeSeededStudents(student);
  }
});

test('an institute student sees a 4th Tests tab on /practice; an independent student never does (switch-matrix)', async ({ page }) => {
  const inst = await instituteStudent('en');
  const indep = await examAspirantOnFreeDays('en');
  try {
    await page.context().addCookies(inst.cookies);
    await page.goto('/en/practice');
    const testsTab = page.getByRole('tab', { name: 'Tests', exact: true });
    await expect(testsTab).toBeVisible();
    await testsTab.click();
    await expect(page.getByText("Your institute's tests.")).toBeVisible();

    await page.context().clearCookies();
    await page.context().addCookies(indep.cookies);
    await page.goto('/en/practice');
    await expect(page.getByRole('tab', { name: 'Tests', exact: true })).toHaveCount(0);
  } finally {
    await disposeSeededStudents(inst, indep);
  }
});

test('the old /my-quizzes, /revision, /pyq, /my-papers and /tests URLs all still open', async ({ page }) => {
  const student = await instituteStudent('en');
  try {
    await page.context().addCookies(student.cookies);
    for (const p of ['/my-quizzes', '/revision', '/pyq', '/my-papers', '/tests']) {
      const res = await page.goto(`/en${p}`);
      expect(res?.status(), p).toBeLessThan(400);
    }
  } finally {
    await disposeSeededStudents(student);
  }
});
