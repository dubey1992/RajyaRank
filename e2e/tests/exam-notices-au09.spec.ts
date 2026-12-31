import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { createClaudeStandIn, json, text, wantsFields } from '../support/claude-stand-in';
import { disposeSeededStudents, examAspirantOnFreeDays, type SeededStudent } from '../support/students';

/**
 * AU-09 — a staff member with content.create picks an exam and taps "Check
 * for an update (AI)" on the admin official-notices page; it checks the
 * official-sites allowlist for a genuinely new notice about that exam and,
 * if found, saves it as an ordinary DRAFT row — which still goes through
 * the same submit / Approve & Publish steps (and, unchanged, the same
 * exam-calendar update + exam-scoped student notification on publish) as
 * any hand-written notice before a student sees it. Start the API with
 * ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556; this
 * file's own Claude stand-in listens there. Run with DATABASE_URL set to
 * the database the API uses. Set SHOTS to save pictures.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
// sign_in_options is needed too: examAspirantOnFreeDays() signs a student
// in with an email code, which that switch gates.
const KEY = ['ai_exam_notices', 'sign_in_options'];
let admin: APIRequestContext;
let reviewer: APIRequestContext;
let superAdmin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let siteId: string;
let ownSite = false;
let examId: string;
let student: SeededStudent | undefined;
const claude = createClaudeStandIn();
const calls = claude.calls;

const DRAFT = {
  hasUpdate: true,
  noticeNumber: 'BPSC/2027/14',
  publishedDate: '2027-01-14',
  titleHi: 'आवेदन तिथि बढ़ी', titleEn: 'Application window extended',
  bodyHi: 'आयोग ने आवेदन की अंतिम तिथि बढ़ा दी है।', bodyEn: 'The commission extended the last date to apply.',
  sourceUrl: 'https://bpsc.bihar.gov.in/notice/14',
  proposedApplicationDeadline: '2027-02-01',
};
const NO_UPDATE = { hasUpdate: false, noticeNumber: '', publishedDate: '', titleHi: '', titleEn: '', bodyHi: '', bodyEn: '', sourceUrl: '' };
claude.respond((body) => (wantsFields(body).includes('sourceUrl') ? { content: [json(DRAFT)] } : { content: [text('not used')] }));

async function setSwitch(ctx: APIRequestContext, key: string, enabled: boolean) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
const signedIn = async (context: BrowserContext, ctx: APIRequestContext) => context.addCookies((await ctx.storageState()).cookies);
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, actionTimeout: 15_000 });
test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'content-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok(), await res.text()).toBe(true);
  reviewer = await request.newContext();
  const res2 = await reviewer.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'reviewer@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res2.ok(), await res2.text()).toBe(true);
  superAdmin = await request.newContext();
  const res3 = await superAdmin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res3.ok(), await res3.text()).toBe(true);
  before = ((await (await superAdmin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEY.includes(f.key));
  for (const key of KEY) await setSwitch(superAdmin, key, true);
  await prisma.officialNotice.deleteMany({ where: { titleEn: DRAFT.titleEn } }); // leftovers from a previous failed run
  // Another spec (or a previous failed run) may already have this domain on
  // the shared dev DB's allowlist — reuse it (and make sure it's active)
  // rather than fight a unique-constraint error; only clean it up ourselves
  // in afterAll if we were the one who created it.
  const existing = await prisma.officialSite.findUnique({ where: { domain: 'bpsc.bihar.gov.in' } });
  if (existing) {
    siteId = existing.id;
    if (!existing.active) await prisma.officialSite.update({ where: { id: siteId }, data: { active: true } });
  } else {
    const site = await prisma.officialSite.create({ data: { domain: 'bpsc.bihar.gov.in', nameHi: 'बीपीएससी', nameEn: 'BPSC', active: true } });
    siteId = site.id;
    ownSite = true;
  }
  const exam = await prisma.exam.findFirstOrThrow({ where: { code: 'BPSC_CCE' }, select: { id: true } });
  examId = exam.id;
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(superAdmin, f.key, f.enabled);
  if (ownSite) await prisma.officialSite.delete({ where: { id: siteId } }).catch(() => undefined);
  await disposeSeededStudents(student);
  await admin?.dispose();
  await reviewer?.dispose();
  await superAdmin?.dispose();
  await claude.close();
});
test.beforeEach(() => claude.reset());

test('a staff member checks an exam for an update, submits, a reviewer publishes it, and the targeted student is told', async ({ page, context }) => {
  // A student who has already chosen this exam, seeded before publish, so
  // publish()'s existing exam-scoped notification (unchanged by this PR)
  // has someone real to notify.
  student = await examAspirantOnFreeDays('en');
  await prisma.studentProfile.update({ where: { userId: student.id }, data: { targetExamId: examId } });

  await signedIn(context, admin);
  await page.goto('/en/admin/official-notices');
  await page.getByRole('combobox', { name: 'Exam for AI check' }).selectOption({ value: examId });
  await page.getByRole('button', { name: 'Check for an update (AI)' }).click();
  await expect(page.getByText('Application window extended')).toBeVisible();
  await expect(page.getByText('AI', { exact: true })).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0].tools?.[0]?.allowed_domains).toContain('bpsc.bihar.gov.in');
  await shot(page, 'au09-draft');

  const row = page.getByRole('row').filter({ hasText: 'Application window extended' });
  await row.getByRole('button', { name: 'Submit' }).click();
  await expect(row.getByText('SUBMITTED')).toBeVisible();

  const notifiedBeforePublish = await prisma.notification.findFirst({ where: { userId: student.id, category: 'EXAM_NOTICE' } });
  expect(notifiedBeforePublish).toBeNull(); // not yet published — nothing sent yet

  const reviewerContext = await context.browser()!.newContext();
  const reviewerPage = await reviewerContext.newPage();
  await signedIn(reviewerContext, reviewer);
  await reviewerPage.goto('/en/admin/official-notices');
  await reviewerPage.getByRole('row').filter({ hasText: 'Application window extended' }).getByRole('button', { name: 'Approve & Publish' }).click();
  await expect(reviewerPage.getByRole('row').filter({ hasText: 'Application window extended' }).getByText('PUBLISHED')).toBeVisible();
  const notice = await prisma.officialNotice.findFirstOrThrow({ where: { titleEn: 'Application window extended' } });
  await reviewerContext.close();

  // The exam calendar is updated, unchanged behaviour of publish().
  const exam = await prisma.exam.findUniqueOrThrow({ where: { id: examId } });
  expect(exam.applicationDeadline?.toISOString().slice(0, 10)).toBe('2027-02-01');

  // publish() notified the targeted student — unchanged behaviour, now
  // exercised for the first time by any e2e spec for this model.
  const notified = await prisma.notification.findFirstOrThrow({ where: { userId: student.id, category: 'EXAM_NOTICE' } });
  expect(notified.titleEn).toBe('Application window extended');

  const studentContext = await context.browser()!.newContext();
  const studentPage = await studentContext.newPage();
  await signedIn(studentContext, student.ctx);
  await studentPage.goto(`${WEB}/en/exam-notices`);
  await expect(studentPage.getByText('Application window extended')).toBeVisible();
  await expect(studentPage.getByText('BPSC/2027/14')).toBeVisible();
  await shot(studentPage, 'au09-student-exam-notice');
  await studentContext.close();

  await prisma.officialNotice.delete({ where: { id: notice.id } });
});

test('with the switch off, the "Check for an update" control disappears — nothing else on the page changes', async ({ page, context }) => {
  await setSwitch(superAdmin, 'ai_exam_notices', false);
  try {
    await signedIn(context, admin);
    await page.goto('/en/admin/official-notices');
    await expect(page.getByRole('button', { name: /Check for an update/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Official Notices', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create draft' })).toBeVisible();
    expect(calls).toHaveLength(0);
    await shot(page, 'au09-switch-off');
  } finally {
    await setSwitch(superAdmin, 'ai_exam_notices', true);
  }
});

test('nothing genuinely new is found — a toast says so, nothing is saved', async ({ page, context }) => {
  claude.respond(() => ({ content: [json(NO_UPDATE)] }));
  await signedIn(context, admin);
  await page.goto('/en/admin/official-notices');
  await page.getByRole('combobox', { name: 'Exam for AI check' }).selectOption({ value: examId });
  await page.getByRole('button', { name: 'Check for an update (AI)' }).click();
  await expect(page.getByText(/no new notice/i)).toBeVisible();
  const saved = await prisma.officialNotice.findFirst({ where: { examId, draftedByAi: true, status: 'DRAFT' } });
  expect(saved).toBeNull();
});
