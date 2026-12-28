import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Full lifecycle e2e for the Mock Tests approval workflow:
 *
 *   Academic Head bulk-uploads questions into a new Mock Test
 *   → Academic Reviewer approves (single-approval, role-based — either an
 *     Academic Head or an Academic Reviewer's approval alone moves the test
 *     to APPROVED; see test-builder.service.ts#approve's docstring — so the
 *     Head below does not need to separately "approve" what the Reviewer
 *     already approved)
 *   → Academic Head publishes
 *   → the test becomes visible to a student ENROLLED in that institute
 *   → the test stays INVISIBLE to a student with no institute affiliation
 *     (mock tests are "assigned" to the owning institute's own students,
 *     not broadcast platform-wide — see student-tests.service.ts's
 *     orgScopeFilter()).
 *
 * Reuses the already-generated Prisma client from apps/api (no separate
 * `prisma generate` needed for this workspace) for setup/teardown that has
 * no real UI (deriving IDs, enrolling a student into an institute, creating
 * throwaway student accounts) — the actual scenario under test (create,
 * approve, publish, visibility) is driven entirely through the real UI.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const argon2 = require(path.resolve(__dirname, '../../apps/api/node_modules/argon2'));
const prisma = new (PrismaClient as new () => any)();

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const API = process.env.API_URL ?? 'http://localhost:4000';
const STAFF_PASSWORD = 'RajyaRank@Dev1';
const STUDENT_PASSWORD = 'RajyaRank@Dev1';

const runId = Date.now().toString().slice(-8);
const testTitle = `E2E Bulk Mock Test ${runId}`;
const instituteStudentEmail = `e2e-bulk-institute-${runId}@rajyarank.dev`; // enrolled in Green Valley
const outsiderStudentEmail = `e2e-bulk-outsider-${runId}@rajyarank.dev`; // no institute — must NOT see the test

let greenValleyOrgId: string;
let greenValleyAccessCode: string;
let courseId: string;
let subjectId: string;
let headMfaWasEnabled: boolean;
let instituteStudentId: string;
let outsiderStudentId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const org = await prisma.organization.findFirst({ where: { name: { contains: 'Green Valley' } } });
  if (!org) throw new Error('Seed data missing: Green Valley Institute');
  greenValleyOrgId = org.id;
  greenValleyAccessCode = org.accessCode;
  if (!greenValleyAccessCode) throw new Error('Green Valley Institute has no access code set in seed data');

  const course = await prisma.course.findFirst({ where: { titleEn: { contains: 'BPSC Prelims' } } });
  if (!course) throw new Error('Seed data missing: BPSC Prelims course');
  courseId = course.id;

  const subject = await prisma.subject.findFirst({ where: { courseId } });
  if (!subject) throw new Error('Seed data missing: a subject on the BPSC Prelims course');
  subjectId = subject.id;

  // Publishing is content.publish + AAL2 (MFA step-up). head@greenvalley.dev
  // has no MFA enrolled in seed data; AUTH_DEV_SKIP_MFA (already on in this
  // sandbox) grants AAL2 straight through login for any account WITH MFA
  // enabled, so flipping this flag is the same trick used for manual testing
  // earlier in this session — reverted in afterAll.
  const head = await prisma.user.findFirst({ where: { email: 'head@greenvalley.dev' } });
  if (!head) throw new Error('Seed data missing: head@greenvalley.dev');
  headMfaWasEnabled = head.mfaEnabled;
  await prisma.user.update({ where: { id: head.id }, data: { mfaEnabled: true } });

  // Two throwaway students with email+password — phone/OTP is hidden from
  // the login UI by SHOW_STUDENT_PHONE_LOGIN (apps/web/.../login/LoginClient.tsx),
  // so email+password is the only way to reach student login via the UI.
  const state = await prisma.state.findFirst();
  const exam = await prisma.exam.findFirst();
  if (!state || !exam) throw new Error('Seed data missing: at least one State and Exam');
  const passwordHash = await argon2.hash(STUDENT_PASSWORD, { type: argon2.argon2id });
  const studentRole = await prisma.role.findUniqueOrThrow({ where: { key: 'STUDENT' } });

  const instituteStudent = await prisma.user.create({
    data: {
      kind: 'STUDENT', status: 'ACTIVE', email: instituteStudentEmail, emailVerified: true, passwordHash,
      displayName: 'E2E Institute Student',
      studentProfile: { create: { fullName: 'E2E Institute Student', stateId: state.id, targetExamId: exam.id, onboardedAt: new Date() } },
    },
  });
  instituteStudentId = instituteStudent.id;
  await prisma.userRole.create({ data: { userId: instituteStudentId, roleId: studentRole.id } });

  const outsiderStudent = await prisma.user.create({
    data: {
      kind: 'STUDENT', status: 'ACTIVE', email: outsiderStudentEmail, emailVerified: true, passwordHash,
      displayName: 'E2E Outsider Student',
      studentProfile: { create: { fullName: 'E2E Outsider Student', stateId: state.id, targetExamId: exam.id, onboardedAt: new Date() } },
    },
  });
  outsiderStudentId = outsiderStudent.id;
  await prisma.userRole.create({ data: { userId: outsiderStudentId, roleId: studentRole.id } });
});

test.afterAll(async () => {
  // Restore the Head's MFA flag exactly as found.
  await prisma.user.updateMany({ where: { email: 'head@greenvalley.dev' }, data: { mfaEnabled: headMfaWasEnabled } });

  // Remove everything this run created.
  const test_ = await prisma.test.findFirst({ where: { titleEn: testTitle } });
  if (test_) {
    const versions = await prisma.testVersion.findMany({ where: { testId: test_.id }, select: { id: true } });
    const versionIds = versions.map((v: { id: string }) => v.id);
    const sections = await prisma.testSection.findMany({ where: { testVersionId: { in: versionIds } }, select: { id: true } });
    const sectionIds = sections.map((s: { id: string }) => s.id);
    const testQuestions = await prisma.testQuestion.findMany({ where: { testSectionId: { in: sectionIds } }, select: { questionVersionId: true } });
    const questionVersionIds = testQuestions.map((q: { questionVersionId: string }) => q.questionVersionId);
    const questionVersions = await prisma.questionVersion.findMany({ where: { id: { in: questionVersionIds } }, select: { questionId: true } });
    const questionIds = [...new Set(questionVersions.map((qv: { questionId: string }) => qv.questionId))];

    await prisma.attemptAnswer.deleteMany({ where: { attempt: { testVersionId: { in: versionIds } } } });
    await prisma.attempt.deleteMany({ where: { testVersionId: { in: versionIds } } });
    await prisma.test.delete({ where: { id: test_.id } }); // cascades version/section/testQuestion
    if (questionIds.length) await prisma.question.deleteMany({ where: { id: { in: questionIds } } }); // cascades questionVersion
  }

  for (const id of [instituteStudentId, outsiderStudentId]) {
    if (!id) continue;
    await prisma.planItem.deleteMany({ where: { plan: { studentId: id } } }).catch(() => {});
    await prisma.studyPlan.deleteMany({ where: { studentId: id } }).catch(() => {});
    await prisma.loginSession.deleteMany({ where: { userId: id } });
    await prisma.studentProfile.deleteMany({ where: { userId: id } });
    await prisma.user.delete({ where: { id } });
  }

  await prisma.$disconnect();
});

// ── Helpers ──────────────────────────────────────────────────────────────

async function loginStaff(page: Page, email: string) {
  await page.goto(`${ADMIN}/en/admin/login`);
  await page.getByLabel(/Work email/).fill(email);
  await page.getByLabel(/Password/).fill(STAFF_PASSWORD);
  await page.getByRole('button', { name: /Sign in/ }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 15_000 });
}

async function loginStudentByEmail(page: Page, email: string) {
  await page.goto(`${WEB}/en/login`);
  // With "More ways to sign in" on, the password form is behind a bottom link.
  const passwordLink = page.getByRole('button', { name: 'Sign in with a password' });
  if (await passwordLink.isVisible()) await passwordLink.click();
  await page.getByPlaceholder('you@example.com').fill(email);
  await page.getByPlaceholder('••••••••').fill(STUDENT_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

// ── The scenario ─────────────────────────────────────────────────────────

test('bulk-created mock test → dual approval → publish → institute-scoped student visibility', async ({ browser }) => {
  test.setTimeout(180_000);

  // ── 1) Academic Head creates the test, bulk-uploading questions via CSV ──
  const headCtx = await browser.newContext();
  const headPage = await headCtx.newPage();
  await loginStaff(headPage, 'head@greenvalley.dev');
  await headPage.goto(`${ADMIN}/en/admin/mock-tests`);

  await headPage.getByRole('button', { name: '+ Create content' }).click();
  const dialog = headPage.getByRole('dialog');
  await expect(dialog).toBeVisible();

  // Step 1: content type → Mock Test
  await dialog.getByLabel('Content type').selectOption({ label: 'Mock Test' });
  await dialog.getByRole('button', { name: 'Next' }).click();

  // Step 2: quiz setup — course, subject, title, then bulk-upload CSV
  const selects = dialog.locator('select');
  await selects.nth(0).locator(`option[value="${courseId}"]`).waitFor({ state: 'attached', timeout: 15_000 });
  await selects.nth(0).selectOption(courseId);
  await selects.nth(1).locator(`option[value="${subjectId}"]`).waitFor({ state: 'attached', timeout: 15_000 });
  await selects.nth(1).selectOption(subjectId);
  await dialog.getByLabel('Title (Hindi)').fill(`${testTitle} हिन्दी`);
  await dialog.getByLabel('Title (English)').fill(testTitle);
  await dialog.getByRole('button', { name: 'Next' }).click();

  // Step 3: bulk upload — write a small CSV and attach it via the file input
  const csv = [
    'type,subjectId,textEn,textHi,optionA,optionB,optionC,optionD,correct,difficulty,marks,negativeMarks',
    `SINGLE_CHOICE,ignored,In which part of the Constitution are Fundamental Rights? (${runId}),मौलिक अधिकार संविधान के किस भाग में हैं? (${runId}),Part I,Part II,Part III,Part IV,C,MEDIUM,1,0.25`,
    `SINGLE_CHOICE,ignored,Who was the first President of India? (${runId}),भारत के पहले राष्ट्रपति कौन थे? (${runId}),Nehru,Rajendra Prasad,Patel,Gandhi,B,EASY,1,0.25`,
    `TRUE_FALSE,ignored,India is a federal state. (${runId}),भारत एक संघीय राज्य है। (${runId}),,,,,TRUE,EASY,1,0`,
  ].join('\n');
  const csvPath = path.join(os.tmpdir(), `e2e-bulk-questions-${runId}.csv`);
  fs.writeFileSync(csvPath, csv);
  await dialog.getByLabel('Upload CSV').setInputFiles(csvPath);
  await expect(dialog.getByText(/Parsed 3 question/)).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('button', { name: 'Next' }).click();

  // Step 4: review & create — the wizard now offers "Save as Draft" or
  // "Submit for Review" (not a single "Create content" button); this
  // scenario needs it in the approval workflow, so submit for review.
  await expect(dialog.getByText(/3 \(3 bulk-uploaded\)/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Submit for Review' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  fs.unlinkSync(csvPath);

  const row = headPage.locator('li', { hasText: testTitle });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row.getByText('SUBMITTED', { exact: true })).toBeVisible();

  // ── 2) Academic Reviewer approves ──
  const reviewerCtx = await browser.newContext();
  const reviewerPage = await reviewerCtx.newPage();
  await loginStaff(reviewerPage, 'reviewer@rajyarank.dev');
  await reviewerPage.goto(`${ADMIN}/en/admin/mock-tests`);
  const reviewerRow = reviewerPage.locator('li', { hasText: testTitle });
  await expect(reviewerRow).toBeVisible({ timeout: 10_000 });
  await reviewerRow.getByRole('button', { name: 'Approve as Reviewer' }).click();
  await expect(reviewerRow.getByText('Reviewer ✓')).toBeVisible({ timeout: 10_000 });

  // ── 3) Reviewer's approval alone already moved the test to APPROVED ──
  await headPage.reload();
  const headRow = headPage.locator('li', { hasText: testTitle });
  await expect(headRow).toBeVisible({ timeout: 10_000 });
  await expect(headRow.getByText('APPROVED', { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(headRow.getByText('Reviewer ✓')).toBeVisible();

  // ── 4) Academic Head publishes ──
  await headRow.getByRole('button', { name: 'Publish to students' }).click();
  await expect(headRow.getByText('PUBLISHED', { exact: true })).toBeVisible({ timeout: 10_000 });

  await headCtx.close();
  await reviewerCtx.close();

  // ── 5) Enroll one student into Green Valley, leave the other unaffiliated ──
  const studentCtx1 = await browser.newContext();
  const studentPage1 = await studentCtx1.newPage();
  await loginStudentByEmail(studentPage1, instituteStudentEmail);
  // Through the real endpoint (not a raw Prisma write) so the cached
  // Principal actually gets invalidated (authz.invalidate) — writing orgId
  // directly would leave this student's already-issued session resolving to
  // the stale orgId for up to ~5 minutes (see student.service.ts's
  // joinInstitution comment), which would make the very next assertion flaky.
  // Double-submit CSRF (CsrfGuard) — going through the raw API rather than
  // the app's apiFetch wrapper, so the rr_csrf cookie has to be echoed back
  // as X-CSRF-Token by hand.
  const csrfCookie = (await studentCtx1.cookies()).find((c) => c.name === 'rr_csrf');
  const joinRes = await studentPage1.request.post(`${API}/api/v1/student/institution/join`, {
    data: { accessCode: greenValleyAccessCode },
    headers: csrfCookie ? { 'x-csrf-token': csrfCookie.value } : {},
  });
  expect(joinRes.ok()).toBeTruthy();

  const studentCtx2 = await browser.newContext();
  const studentPage2 = await studentCtx2.newPage();
  await loginStudentByEmail(studentPage2, outsiderStudentEmail);
  // (outsider stays with orgId: null — the default)

  // ── 6) Enrolled student SEES the test ──
  await studentPage1.goto(`${WEB}/en/tests`);
  await expect(studentPage1.getByText(testTitle)).toBeVisible({ timeout: 10_000 });

  // ── 7) Unaffiliated student does NOT see the test (institute-scoped) ──
  await studentPage2.goto(`${WEB}/en/tests`);
  await expect(studentPage2.getByText(testTitle)).toHaveCount(0);

  await studentCtx1.close();
  await studentCtx2.close();
});
