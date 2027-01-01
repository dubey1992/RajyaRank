import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../support/axe';

/** Who an institute's live class is for: Internal or Internal + External
 *  (switch live_class_audience). Needs the API and the admin site,
 *  AUTH_DEV_SKIP_MFA=true on the API, and DATABASE_URL set to the database it
 *  uses (a copy: this adds courses). Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
const HEAD = 'head@greenvalley.dev';
let run = '';
let admin: APIRequestContext;
let wasOn = false;
let shared: string;
let own: string;
let batchId: string;
let head: { id: string; orgId: string };

async function setSwitch(enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/live_class_audience`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function signIn(page: Page) {
  const res = await page.request.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: HEAD, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${test.info().project.name}-${name}.png`) });
}
/** Course Studio has no link to a step, so press Next until Live Classes. */
async function openLiveClasses(page: Page, lang: 'en' | 'hi', courseId: string) {
  await page.goto(`/${lang}/admin/courses/studio/${courseId}`);
  const heading = page.getByRole('heading', { name: lang === 'hi' ? 'लाइव क्लासेस' : 'Live Classes', exact: true });
  const next = page.getByRole('button', { name: lang === 'hi' ? 'आगे' : 'Next' });
  await expect(async () => {
    if (!(await heading.isVisible())) await next.click({ timeout: 1000 });
    await expect(heading).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
}
const addClass = (startsAt: Date, title: string, audience: 'INSTITUTE' | 'PUBLIC') =>
  prisma.liveClass.create({ data: { courseId: shared, orgId: head.orgId, audience, hostUserId: head.id, titleHi: title, titleEn: title, startsAt, durationMinutes: 30, embedUrl: 'https://www.youtube.com/embed/aaaaaaaaaaa', createdBy: head.id } });

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  run = Date.now().toString().slice(-8);
  admin = await request.newContext();
  expect((await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: PASSWORD } })).ok()).toBe(true);
  wasOn = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[]).find((f) => f.key === 'live_class_audience')!.enabled;
  head = await prisma.user.findFirstOrThrow({ where: { email: HEAD }, select: { id: true, orgId: true } });
  const state = await prisma.state.findFirstOrThrow();
  const exam = await prisma.exam.findFirstOrThrow({ where: { orgId: null } });
  const add = async (code: string, orgId: string | null) =>
    (await prisma.course.create({
      data: {
        code, stateId: state.id, examId: exam.id, orgId, titleHi: `दारोगा कोर्स ${code}`, titleEn: `Inspector course ${code}`, status: 'ACTIVE', visibility: 'PUBLIC',
        subjects: { create: { nameHi: 'गणित', nameEn: 'Maths', chapters: { create: { nameHi: 'प्रतिशत', nameEn: 'Percentages', topics: { create: { nameHi: 'मूल बातें', nameEn: 'Basics' } } } } } },
      },
    })).id;
  [shared, own] = [await add(`LS${run}`, null), await add(`LO${run}`, head.orgId)];
  batchId = (await prisma.batch.create({ data: { courseId: shared, orgId: head.orgId, code: `LB${run}`, nameHi: `सुबह का बैच ${run}`, nameEn: `Morning batch ${run}` } })).id;
});
test.afterAll(async () => {
  await setSwitch(wasOn);
  await prisma.liveClass.updateMany({ where: { courseId: { in: [shared, own] } }, data: { deletedAt: new Date() } });
  await prisma.batchSession.deleteMany({ where: { batchId } });
  await prisma.batch.update({ where: { id: batchId }, data: { deletedAt: new Date() } });
  await prisma.course.updateMany({ where: { id: { in: [shared, own] } }, data: { deletedAt: new Date() } });
  await admin.dispose();
  await prisma.$disconnect();
});

for (const lang of ['en', 'hi'] as const) {
  const L = (h: string, e: string) => (lang === 'hi' ? h : e);
  const INTERNAL = L('आंतरिक', 'Internal');
  const BOTH = L('आंतरिक + बाहरी', 'Internal + External');
  const radio = (page: Page, name: string) => page.getByTestId('live-class-audience').getByRole('radio', { name: new RegExp(`^${name.replace('+', '\\+')} ?[^ +]`) });

  test(`on (${lang}): the Head chooses who a class is for, and can change it`, async ({ page }) => {
    await setSwitch(true);
    await signIn(page);
    await openLiveClasses(page, lang, shared);
    const title = `${L('प्रतिशत की क्लास', 'Percentages class')} ${run}`;
    await page.getByRole('button', { name: L('+ शेड्यूल करें', '+ Schedule') }).click();
    await expect(radio(page, INTERNAL)).toBeChecked();
    await page.getByLabel(L('शीर्षक (हिंदी)', 'Title (Hindi)')).fill(title);
    await page.getByLabel(L('शीर्षक (English)', 'Title (English)')).fill(title);
    await page.getByLabel(L('प्रारंभ समय', 'Start time')).fill('2030-01-05T10:00');
    await page.getByLabel(L('YouTube Live लिंक', 'YouTube Live URL')).fill('https://youtu.be/aaaaaaaaaaa');
    await page.getByTestId('live-class-audience').scrollIntoViewIfNeeded();
    await look(page, `${lang}-schedule`);
    await expectNoAxeViolations(page, ['[data-testid="live-class-audience"]']);
    await radio(page, BOTH).check();
    await page.getByRole('button', { name: L('सहेजें', 'Save'), exact: true }).click();
    await expect(page.getByText(title)).toBeVisible();
    await expect(page.getByText(BOTH, { exact: true })).toBeVisible();
    expect((await prisma.liveClass.findFirstOrThrow({ where: { courseId: shared, titleEn: title } })).audience).toBe('PUBLIC');

    await page.getByRole('button', { name: L('संपादित करें', 'Edit') }).click();
    await expect(radio(page, BOTH)).toBeChecked();
    await radio(page, INTERNAL).check();
    await page.getByRole('button', { name: L('सहेजें', 'Save'), exact: true }).click();
    await expect(page.getByTestId('live-class-audience')).toHaveCount(0);
    await expect(page.getByText(BOTH, { exact: true })).toHaveCount(0);
    await expect(page.getByText(INTERNAL, { exact: true })).toBeVisible();
    await look(page, `${lang}-list`);
    expect((await prisma.liveClass.findFirstOrThrow({ where: { courseId: shared, titleEn: title } })).audience).toBe('INSTITUTE');
    await prisma.liveClass.deleteMany({ where: { courseId: shared } });
  });

  test(`on (${lang}): “Go live” asks too, and a recording of an Internal class warns`, async ({ page }) => {
    await setSwitch(true);
    await prisma.batchSession.deleteMany({ where: { batchId } });
    const session = await prisma.batchSession.create({ data: { batchId, teacherId: head.id, startsAt: new Date(), endsAt: new Date(Date.now() + 3_600_000) } });
    await signIn(page);
    await page.goto(`/${lang}/admin/teacher/today`);
    await page.getByRole('button', { name: L('गो लाइव', 'Go live') }).click();
    await expect(radio(page, INTERNAL)).toBeChecked();
    await radio(page, BOTH).check();
    await page.getByLabel(L('YouTube Live लिंक', 'YouTube Live URL')).fill('https://youtu.be/aaaaaaaaaaa');
    await look(page, `${lang}-go-live`);
    await page.getByRole('button', { name: L('लाइव शुरू करें', 'Go live') }).last().click();
    await expect(page.getByText(L('लाइव', 'Live'), { exact: true })).toBeVisible();
    expect((await prisma.liveClass.findFirstOrThrow({ where: { sessionId: session.id } })).audience).toBe('PUBLIC');
    await prisma.liveClass.deleteMany({ where: { courseId: shared } });

    await addClass(new Date(Date.now() - 7_200_000), `Ended ${run}`, 'INSTITUTE');
    await openLiveClasses(page, lang, shared);
    await page.getByRole('button', { name: L('पाठ के रूप में भेजें', 'Send as a lesson') }).click();
    await expect(page.getByText(L('यह क्लास आंतरिक थी', 'This class was Internal'))).toBeVisible();
    await look(page, `${lang}-recording`);
    await prisma.liveClass.deleteMany({ where: { courseId: shared } });
  });
}

test('off: nothing to choose, but the form says who the class is for', async ({ page }) => {
  await setSwitch(false);
  await signIn(page);
  for (const [courseId, text] of [[shared, 'Internal.'], [own, 'Internal + External.']] as const) {
    await openLiveClasses(page, 'en', courseId);
    await page.getByRole('button', { name: '+ Schedule' }).click();
    await expect(page.getByTestId('live-class-audience-note')).toContainText(`Who this class is for: ${text}`);
    await expect(page.getByTestId('live-class-audience')).toHaveCount(0);
  }
  await look(page, 'en-off');
  // Saving with the switch off must still work.
  await page.getByLabel('Title (Hindi)').fill('क्लास');
  await page.getByLabel('Title (English)').fill(`Off ${run}`);
  await page.getByLabel('Start time').fill('2030-01-05T10:00');
  await page.getByLabel('YouTube Live URL').fill('https://youtu.be/aaaaaaaaaaa');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(`Off ${run}`)).toBeVisible();
});
