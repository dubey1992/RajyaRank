import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** Tests & Practice and My Batch are for an institute's students; Live Classes
 *  and My Practice Tests are for everyone. 555555 is accepted as a code on a
 *  local API only. Run with DATABASE_URL set to the database the API uses. Set
 *  SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
type Student = { id: string; ctx: APIRequestContext; cookies: Parameters<BrowserContext['addCookies']>[0] };
let independent: Student;
let institute: Student;
let admin: APIRequestContext;
let signIn: boolean;

async function setSignIn(enabled: boolean) {
  const token = (await admin.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/sign_in_options`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function student(orgId: string | null): Promise<Student> {
  const email = `menu-${orgId ? 'institute' : 'independent'}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  const res = await ctx.post(`${API}/api/v1/auth/student/email-code/verify`, { data: { email, code: '555555', locale: 'en' } });
  expect(res.ok(), await res.text()).toBe(true);
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.user.update({ where: { id }, data: { orgId } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  return { id, ctx, cookies: (await ctx.storageState()).cookies as Student['cookies'] };
}
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  admin = await request.newContext();
  const login = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(login.ok(), await login.text()).toBe(true);
  const flags = (await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as { key: string; enabled: boolean }[];
  signIn = flags.find((f) => f.key === 'sign_in_options')!.enabled;
  await setSignIn(true);
  const org = await prisma.organization.findFirstOrThrow({ where: { status: 'ACTIVE' }, select: { id: true } });
  independent = await student(null);
  institute = await student(org.id);
});
test.afterAll(async () => {
  if (signIn !== undefined) await setSignIn(signIn);
  await admin?.dispose();
  await independent?.ctx.dispose();
  await institute?.ctx.dispose();
  await prisma.$disconnect();
});

const W = {
  en: { tests: 'Tests', testsPageHeading: 'Tests & Practice', batch: 'My batch', live: 'Live classes', own: 'My practice tests', tutor: 'RajyaRank AI Tutor', line: 'Tests come from your institute. Join one to take them.', dashboard: 'Go to your dashboard', none: 'No live classes right now', courses: 'See courses with live classes', waiting: /Your institute hasn’t scheduled one yet/, bottomTabs: ['Home', 'Learn', 'Tutor', 'Practice', 'Me'], menu: 'Open navigation', navMenu: 'Navigation menu' },
  hi: { tests: 'टेस्ट', testsPageHeading: 'टेस्ट और अभ्यास', batch: 'मेरा बैच', live: 'लाइव क्लासेस', own: 'मेरे प्रैक्टिस टेस्ट', tutor: 'RajyaRank AI ट्यूटर', line: 'टेस्ट आपके संस्थान से मिलते हैं। उन्हें देने के लिए किसी संस्थान से जुड़ें।', dashboard: 'डैशबोर्ड पर जाएँ', none: 'अभी कोई लाइव क्लास नहीं है', courses: 'लाइव क्लास वाले कोर्स देखें', waiting: /आपके संस्थान ने अभी कोई लाइव क्लास तय नहीं की है/, bottomTabs: ['होम', 'पढ़ाई', 'ट्यूटर', 'अभ्यास', 'मैं'], menu: 'मेन्यू', navMenu: 'मेन्यू' },
} as const;
const SCREENS = { desktop: { width: 1280, height: 1000 }, phone: { width: 390, height: 844 } } as const;

// RV-01: Tests/My batch are gated the same way everywhere the full nav
// shows — the desktop side menu, and the phone hamburger drawer (opened
// below on phone). The phone bottom bar itself is five fixed tabs, the
// same for every student and with no path to Tests/My batch at all.
for (const locale of ['en', 'hi'] as const) {
  const w = W[locale];
  for (const [screen, size] of Object.entries(SCREENS)) {
    for (const kind of ['independent', 'institute'] as const) {
      test(`the menu of an ${kind} student (${locale}, ${screen})`, async ({ page }) => {
        const has = kind === 'institute' ? 1 : 0;
        await page.setViewportSize(size);
        await page.context().addCookies((kind === 'institute' ? institute : independent).cookies);
        await page.goto(`/${locale}/live-classes`);
        const side = page.locator('aside[aria-label]');
        let menuRegion = side;
        if (screen === 'phone') {
          await expect(side).toBeHidden();
          const bar = page.locator('nav').last();
          await expect(bar.getByRole('link')).toHaveText(w.bottomTabs);
          await noSideScroll(page);
          await shot(page, `${kind}-${locale}-phone-bar`);
          await page.getByRole('button', { name: w.menu, exact: true }).click();
          menuRegion = page.getByRole('complementary', { name: w.navMenu });
        }
        await expect(menuRegion.getByRole('link', { name: w.live, exact: true })).toBeVisible();
        await expect(menuRegion.getByRole('link', { name: w.own, exact: true })).toBeVisible();
        await expect(menuRegion.getByRole('link', { name: w.tutor, exact: true })).toBeVisible();
        await expect(menuRegion.getByRole('link', { name: w.tests, exact: true })).toHaveCount(has);
        await expect(menuRegion.getByRole('link', { name: w.batch, exact: true })).toHaveCount(has);
        await shot(page, `${kind}-${locale}-${screen}-menu`);
      });
    }
  }

  test(`an independent student who opens a tests or batch link (${locale})`, async ({ page }) => {
    await page.context().addCookies(independent.cookies);
    const theirs = await prisma.testVersion.findFirst({ where: { status: 'PUBLISHED', test: { orgId: { not: null } } }, select: { id: true } });
    for (const to of ['tests', `tests/${theirs?.id ?? '00000000-0000-4000-8000-000000000000'}`]) {
      await page.goto(`/${locale}/${to}`);
      await expect(page.getByText(w.line)).toBeVisible();
      // exact: true — the phone header's logo link now also has "RajyaRank, <dashboard>"
      // as part of its own aria-label (clickable-logo), which would otherwise substring-match too.
      await expect(page.getByRole('link', { name: w.dashboard, exact: true })).toHaveAttribute('href', `/${locale}/dashboard`);
    }
    await page.goto(`/${locale}/tests`);
    await shot(page, `independent-${locale}-tests`);
    await page.goto(`/${locale}/my-batch`);
    await expect(page).toHaveURL(new RegExp(`/${locale}/dashboard$`));
    await page.goto(`/${locale}/explore`);
    await expect(page.locator('main').getByText(w.live).first()).toBeVisible();
    await expect(page.locator('main').getByText(w.tests, { exact: true })).toHaveCount(0);
  });

  test(`an institute student still opens tests and the join-code form (${locale})`, async ({ page }) => {
    await page.context().addCookies(institute.cookies);
    await page.goto(`/${locale}/tests`);
    await expect(page.getByRole('heading', { name: w.testsPageHeading, exact: true })).toBeVisible();
    await expect(page.getByText(w.line)).toHaveCount(0);
    await page.goto(`/${locale}/my-batch`);
    await expect(page).toHaveURL(new RegExp(`/${locale}/my-batch$`));
    await expect(page.locator('main form')).toBeVisible();
  });

  test(`no live classes (${locale})`, async ({ page }) => {
    await page.context().addCookies(independent.cookies);
    await page.goto(`/${locale}/live-classes`);
    await expect(page.getByRole('heading', { name: w.none })).toBeVisible();
    await shot(page, `independent-${locale}-live-empty`);
    await page.getByRole('link', { name: w.courses }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/courses\\?live=1$`));
    await expect(page.locator('main p[role=status]')).toBeVisible();

    await page.context().clearCookies();
    await page.context().addCookies(institute.cookies);
    await page.goto(`/${locale}/live-classes`);
    await expect(page.getByText(w.waiting)).toBeVisible();
    await expect(page.getByRole('link', { name: w.courses })).toHaveCount(0);
  });
}

test('the course list shows the courses with a live class coming up', async ({ page }) => {
  test.setTimeout(120_000);
  const listed = ((await (await independent.ctx.get(`${API}/api/v1/courses`)).json()).data as { id: string; upcomingLiveClasses: number }[]);
  const priced = ((await (await independent.ctx.get(`${API}/api/v1/products`)).json()).data as { kind: string; courseId: string | null }[]).filter((p) => p.kind === 'COURSE');
  const course = listed.find((c) => c.upcomingLiveClasses === 0 && priced.some((p) => p.courseId === c.id));
  test.skip(!course, 'needs a course on sale with no live class');
  const staff = await prisma.user.findFirstOrThrow({ where: { kind: 'STAFF' }, select: { id: true } });
  const made = await prisma.liveClass.create({ data: { courseId: course!.id, titleHi: 'मेन्यू जाँच', titleEn: 'Menu check', startsAt: new Date(Date.now() + 86_400_000), durationMinutes: 30, embedUrl: 'https://www.youtube.com/embed/x', hostUserId: staff.id, createdBy: staff.id } });
  try {
    await page.context().addCookies(independent.cookies);
    // The website keeps public lists for a minute.
    await expect(async () => {
      await page.goto('/en/courses?live=1');
      await expect(page.getByText('These courses have live classes coming up.')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 80_000, intervals: [5000] });
    await expect(page.locator(`main a[href="/en/courses/${course!.id}"]`)).toBeVisible();
    await shot(page, 'courses-live-en');
  } finally {
    await prisma.liveClass.delete({ where: { id: made.id } });
  }
});
