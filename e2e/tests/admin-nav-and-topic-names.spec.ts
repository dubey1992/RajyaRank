import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/**
 * Two small admin fixes, unrelated to each other beyond both living on the
 * Syllabus Coverage page:
 *
 * 1. Super Admin already has syllabus.moderate/shared_content.moderate and
 *    the page itself already let them in, but SUPER_ADMIN_NAV in
 *    apps/admin/lib/nav.tsx never listed /admin/exam-syllabus-coverage — no
 *    way to reach the page from the menu.
 * 2. SharedTopicContentPanel.tsx showed a raw topicId instead of the
 *    topic's own name.
 *
 * Needs no Claude stand-in — content is inserted straight into the database
 * via Prisma. Run with DATABASE_URL set to the database the API uses.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const word = [...String(Date.now())].map((d) => 'abcdefghij'[Number(d)]).join('').slice(-8);

let admin: APIRequestContext;
let courseId: string;
let topicId: string;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

/** A school-track topic (so classLevel is set, exercising the "with subject
 *  and class if available" part) — same recipe as AU-03/OL's own
 *  officialTopic() int-spec helper, with classLevel added. */
async function schoolTopic(tag: string): Promise<{ courseId: string; topicId: string }> {
  const like = await prisma.course.findFirstOrThrow({ where: { status: 'ACTIVE' } });
  const made = await prisma.course.create({
    data: {
      code: `e2e-${tag}`, titleHi: tag, titleEn: tag, stateId: like.stateId, examId: like.examId, status: 'ACTIVE', classLevel: 9,
      subjects: { create: { nameHi: 'गणित', nameEn: 'Maths', chapters: { create: { nameHi: 'अ', nameEn: 'A', topics: { create: { nameHi: `${tag} हिंदी`, nameEn: tag } } } } } },
    },
    include: { subjects: { include: { chapters: { include: { topics: true } } } } },
  });
  return { courseId: made.id, topicId: made.subjects[0]!.chapters[0]!.topics[0]!.id };
}

test.beforeAll(async () => {
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok()).toBe(true);
  const made = await schoolTopic(word);
  courseId = made.courseId;
  topicId = made.topicId;
  await prisma.sharedTopicLesson.create({
    data: { topicId, locale: 'en', ageMode: 'standard', level: 'Class 9', lessonId: 'NONE', promptVersion: 1, content: { explanation: 'E', examples: [] }, timesUsed: 0 },
  });
  await prisma.sharedTopicQuestionSet.create({
    data: {
      topicId, locale: 'en', ageMode: 'standard', level: 'Class 9', lessonId: 'NONE', promptVersion: 1, kind: 'check', timesUsed: 0,
      questions: [{ working: 'w', question: 'q', options: ['a', 'b', 'c', 'd'], correct: 0, explanation: 'e' }],
    },
  });
});
test.afterAll(async () => {
  await prisma.course.delete({ where: { id: courseId } }); // cascades through subject/chapter/topic/shared rows
  await admin?.dispose();
  await prisma.$disconnect();
});

test('Super Admin now sees Syllabus Coverage in the side menu, matching the access the page already granted', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.context().addCookies((await admin.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);
  await page.goto('/en/admin/exam-syllabus-coverage');
  await page.waitForLoadState('networkidle');
  await shot(page, 'nav-syllabus-coverage');
  // Landing on the page makes its own category the active one in the side
  // panel — the link being visible there at all is the fix: before it,
  // Super Admin had no menu path to this page despite the page allowing them.
  await expect(page.getByRole('navigation', { name: 'Content' }).getByRole('link', { name: 'Syllabus Coverage' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Syllabus Coverage' })).toBeVisible();
});

test('the shared topic-session content panel shows the topic\u2019s own name, subject and class — not a raw id — in the viewer\u2019s language', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.context().addCookies((await admin.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);

  await page.goto('/en/admin/exam-syllabus-coverage');
  await page.waitForLoadState('networkidle');
  await shot(page, 'topic-name-en');
  const panel = page.getByRole('region', { name: 'Shared topic-session content' });
  if (process.env.SHOTS) await panel.screenshot({ path: path.join(process.env.SHOTS, 'topic-name-en-panel.png') });
  await expect(panel.getByText(word, { exact: false }).first()).toBeVisible();
  await expect(panel.getByText('Maths', { exact: false }).first()).toBeVisible();
  await expect(panel.getByText('Class 9', { exact: false }).first()).toBeVisible();
  await expect(panel.getByText(topicId)).toHaveCount(0); // the raw id is never shown once a name is available

  await page.goto('/hi/admin/exam-syllabus-coverage');
  await page.waitForLoadState('networkidle');
  const panelHi = page.getByRole('region', { name: 'साझा टॉपिक सेशन कंटेंट' });
  await expect(panelHi.getByText(`${word} हिंदी`, { exact: false }).first()).toBeVisible();
  await expect(panelHi.getByText('गणित', { exact: false }).first()).toBeVisible();
  await expect(panelHi.getByText('कक्षा 9', { exact: false }).first()).toBeVisible();
});
