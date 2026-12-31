import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../support/axe';

/** RajyaRank's own courses are view-only for an institute, which can suggest a
 *  change (switch shared_course_changes). Needs the API and the admin site,
 *  AUTH_DEV_SKIP_MFA=true on the API, and DATABASE_URL set to the database it
 *  uses (a copy: this adds courses). Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
const HEAD = 'head@greenvalley.dev';
const RAJYARANK = 'content-admin@rajyarank.dev';
let run = '';
let admin: APIRequestContext;
let wasOn = false;
let shared: string;
let own: string;

async function setSwitch(enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/shared_course_changes`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function signIn(page: Page, who: string) {
  await page.context().clearCookies();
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
  wasOn = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[]).find((f) => f.key === 'shared_course_changes')!.enabled;
  const { orgId } = await prisma.user.findFirstOrThrow({ where: { email: HEAD } });
  // The state RajyaRank's seeded Content Admin looks after.
  const { userId, stateId: seededState } = await prisma.staffAssignment.findFirstOrThrow({ where: { deletedAt: null, user: { email: RAJYARANK } } });
  const state = seededState ? { id: seededState } : await prisma.state.findFirstOrThrow();
  const exam = await prisma.exam.findFirstOrThrow({ where: { orgId: null } });
  const add = async (code: string, titleHi: string, titleEn: string, owner: string | null) =>
    (await prisma.course.create({
      data: {
        code, stateId: state.id, examId: exam.id, orgId: owner, titleHi, titleEn, status: 'ACTIVE', visibility: 'PUBLIC', sequence: -Number(run),
        descHi: 'दारोगा परीक्षा की पूरी तैयारी।', descEn: 'Full preparation for the inspector exam.',
        subjects: { create: { nameHi: 'गणित', nameEn: 'Maths', chapters: { create: { nameHi: 'प्रतिशत', nameEn: 'Percentages', topics: { create: { nameHi: 'मूल बातें', nameEn: 'Basics', lessons: { create: { lessonType: 'TEXT', createdBy: userId } } } } } } } },
      },
    })).id;
  shared = await add(`SHARED${run}`, `दारोगा कोर्स ${run}`, `Inspector course ${run}`, null);
  own = await add(`OWN${run}`, `हमारा कोर्स ${run}`, `Our own course ${run}`, orgId);
});
test.afterAll(async () => {
  await setSwitch(wasOn);
  await prisma.course.updateMany({ where: { id: { in: [shared, own] } }, data: { deletedAt: new Date() } });
  await admin.dispose();
  await prisma.$disconnect();
});
const row = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name: `${name} ${run}` }) });

test('a Head can view a shared course but not change it, with the switch off too', async ({ page }) => {
  await setSwitch(false);
  await signIn(page, HEAD);
  await page.goto('/en/admin/courses');
  const locked = row(page, 'Inspector course');
  await expect(locked.getByText('RajyaRank course · view only')).toBeVisible();
  await expect(locked.getByRole('button')).toHaveCount(0);
  await expect(row(page, 'Our own course').getByRole('button', { name: 'Delete' })).toBeVisible();
  await look(page, 'en-courses');

  await locked.getByRole('link', { name: 'View', exact: true }).click();
  await expect(page.getByText('This is a RajyaRank course')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suggest a change' })).toHaveCount(0);
  await expect(page.getByLabel('Title (English)')).toBeDisabled();
  await expect(page.getByText(/Pricing|Audience/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByLabel('Course promise (English)')).toBeDisabled();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: /Percentages/ }).click();
  await expect(page.getByRole('button', { name: '+ Add lesson' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Move up|Move down/ })).toHaveCount(0);
  await expect(page.getByPlaceholder(/Subject name|New chapter name|New topic name/)).toHaveCount(0);
  await look(page, 'en-curriculum');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('button', { name: 'Open student preview' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Publish/ })).toHaveCount(0);

  // Their own course is unchanged.
  await page.goto(`/en/admin/courses/studio/${own}`);
  await expect(page.getByLabel('Title (English)')).toBeEnabled();
  await expect(page.getByText('This is a RajyaRank course')).toHaveCount(0);
});

test('off: the suggestions page is closed and not in the menu', async ({ page }) => {
  await setSwitch(false);
  await signIn(page, RAJYARANK);
  await page.goto('/en/admin/explore/all');
  await expect(page.getByText('Manage Courses').first()).toBeVisible();
  await expect(page.getByText('Course Suggestions')).toHaveCount(0);
  await page.goto('/en/admin/course-suggestions');
  await expect(page.getByText('This page is off.')).toBeVisible();
});

for (const lang of ['en', 'hi'] as const) {
  const L = (h: string, e: string) => (lang === 'hi' ? h : e);
  test(`on (${lang}): a Head suggests, RajyaRank approves one and declines another`, async ({ page }) => {
    await setSwitch(true);
    await prisma.courseChangeRequest.deleteMany({ where: { courseId: shared } });
    await prisma.course.update({ where: { id: shared }, data: { descEn: 'Full preparation for the inspector exam.' } });
    const better = `Full inspector preparation with weekly tests (${lang}).`;
    await signIn(page, HEAD);
    await page.goto(`/${lang}/admin/courses/studio/${shared}`);
    const suggest = page.getByRole('button', { name: L('बदलाव सुझाएँ', 'Suggest a change') });
    const send = page.getByRole('button', { name: L('सुझाव भेजें', 'Send suggestion') });
    const box = page.getByRole('region', { name: L('RajyaRank का कोर्स', 'RajyaRank course') });
    await suggest.click();
    await expect(send).toBeDisabled();
    await box.getByLabel(L('विवरण (English)', 'Description (English)')).fill(better);
    await look(page, `${lang}-suggest`);
    await expectNoAxeViolations(page, ['main'], ['color-contrast']);
    await send.click();
    await expect(page.getByText(L('सुझाव भेज दिया गया।', 'Suggestion sent.'))).toBeVisible();
    await suggest.click();
    await box.getByLabel(L('RajyaRank टीम के लिए संदेश (वैकल्पिक)', 'Message to the RajyaRank team (optional)')).fill('Please add a chapter on ratios.');
    await send.click();
    await expect(box.getByText(L('जवाब का इंतज़ार', 'Waiting for an answer'))).toHaveCount(2);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: shared } })).descEn).toBe('Full preparation for the inspector exam.');

    await signIn(page, RAJYARANK);
    await page.goto(`/${lang}/admin/course-suggestions`);
    const card = (text: string) => page.getByRole('listitem').filter({ has: page.getByRole('link', { name: L(`दारोगा कोर्स ${run}`, `Inspector course ${run}`) }) }).filter({ hasText: text });
    await expect(card(better)).toContainText('Full preparation for the inspector exam.');
    await look(page, `${lang}-answer`);
    await expectNoAxeViolations(page, ['main'], ['color-contrast']);
    await card(better).getByRole('button', { name: L('मंज़ूर करें', 'Approve') }).click();
    await expect(card(better)).toContainText(L('मंज़ूर', 'Approved'));
    await expect(card(better).getByRole('button')).toHaveCount(0);
    const other = card('Please add a chapter on ratios.');
    await other.getByRole('button', { name: L('अस्वीकार करें', 'Decline') }).click();
    await expect(other.getByText(L('अस्वीकार करने का कारण लिखें', 'Write a reason for declining'))).toBeVisible();
    await other.getByRole('textbox').fill('Ratios are in the next course.');
    await other.getByRole('button', { name: L('अस्वीकार करें', 'Decline') }).click();
    await expect(other.getByRole('button')).toHaveCount(0);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: shared } })).descEn).toBe(better);

    await signIn(page, HEAD);
    await page.goto(`/${lang}/admin/courses/studio/${shared}`);
    await expect(box.getByText('Ratios are in the next course.')).toBeVisible();
    await look(page, `${lang}-answered`);
    await page.goto(`/${lang}/admin/course-suggestions`);
    await expect(page.getByText(better)).toHaveCount(0);
  });
}

test('a course that students bought can’t be deleted, and the Head is told why', async ({ page }) => {
  await signIn(page, HEAD);
  const { id: productId } = await prisma.product.create({ data: { kind: 'COURSE', courseId: own, titleHi: 'x', titleEn: 'x', priceMinor: 100 } });
  const student = await prisma.user.create({ data: { kind: 'STUDENT', status: 'ACTIVE', email: `buyer-${run}@example.com` } });
  await prisma.order.create({ data: { userId: student.id, productId, amountMinor: 100, status: 'PAID' } });
  await page.goto('/en/admin/courses');
  await row(page, 'Our own course').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Students have bought this course, so it can’t be deleted.')).toBeVisible();
  await expect(row(page, 'Our own course')).toBeVisible();
});
