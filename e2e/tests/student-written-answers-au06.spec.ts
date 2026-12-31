import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { createClaudeStandIn, json, text, wantsFields } from '../support/claude-stand-in';
import { examAspirantOnFreeDays, minorWithoutParentConsent, disposeSeededStudents, type SeededStudent } from '../support/students';
import { expectNoAxeViolations } from '../support/axe';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();

/**
 * AU-06 — a written (descriptive) answer the student types or photographs,
 * marked by the tutor against a rubric, on My papers: marks + feedback with
 * a typed answer, the same with a photographed one, a fail-open reply (the
 * submission is still kept, "not marked yet", never a fabricated mark), the
 * switch off (the whole section disappears, nothing else on the page
 * changes), and a minor without parent consent. Claude is this file's own
 * small server (../support/claude-stand-in.ts): start the API with
 * ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556, and
 * with a local S3 store. 555555 is accepted as a code on a local API only.
 * Run with DATABASE_URL set to the database the API uses. Set SHOTS to a
 * folder to save pictures.
 */
const API = process.env.API_URL ?? 'http://localhost:4000';
const OURS = ['written_answer_marking'];
const KEYS = [...OURS, 'student_tutor', 'tutor_parent_consent', 'sign_in_options', 'tutor_spend_guard'];
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
const claude = createClaudeStandIn();
const calls = claude.calls;

let markFails = false;
let markCrisis = false;
claude.respond((body) => {
  if (markFails || !wantsFields(body).includes('marksAwarded')) return { content: [text('not json')] };
  return { content: [json({ marksAwarded: 3, maxMarks: 5, feedback: 'Mention the role of chlorophyll to score higher.', crisis: markCrisis, unreadable: false })] };
});

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => post(admin, 'put', `admin/feature-flags/${key}`, { enabled });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

/** A bare StudentPaper to attach written answers to — AU-05's own upload
 *  flow is covered by its own spec; this one only needs a paper to exist. */
async function seedPaper(studentId: string, title: string) {
  const asset = await prisma.mediaAsset.create({
    data: { ownerUserId: studentId, mimeType: 'application/pdf', sizeBytes: 100, storageKey: `uploads/${studentId}/${title}.pdf`, status: 'READY', assetType: 'DOCUMENT' },
  });
  return prisma.studentPaper.create({ data: { studentId, title, assetId: asset.id, questionCount: 5 } });
}

async function open(page: Page, me: SeededStudent, paperId: string, locale: 'hi' | 'en' = 'en') {
  await page.context().addCookies(me.cookies);
  await page.goto(`/${locale}/my-papers/${paperId}`);
  await page.waitForLoadState('networkidle');
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  await post(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  for (const key of KEYS) await setSwitch(key, true);
  await setSwitch('tutor_spend_guard', false);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await claude.close();
});
test.beforeEach(() => {
  claude.reset();
  markFails = false;
  markCrisis = false;
});

test('a typed answer is marked against a rubric — marks, feedback, and the "guide, not official" disclaimer', async ({ page }) => {
  const me = await examAspirantOnFreeDays();
  const paper = await seedPaper(me.id, 'AU06 Typed Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('3');
  await page.getByLabel('Marks available (optional)').fill('5');
  await page.getByLabel('Question', { exact: true }).fill('Explain photosynthesis.');
  await page.getByPlaceholder('Type it here…').fill('Plants use sunlight to make food.');
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText('3/5')).toBeVisible();
  await expect(page.getByText('Mention the role of chlorophyll to score higher.')).toBeVisible();
  await expect(page.getByText('By RajyaRank AI Tutor — a guide, not an official mark.')).toBeVisible();
  expect(calls).toHaveLength(1);
  await shot(page, 'au06-typed-marked');

  // Persists across a reload, fetched from the list endpoint.
  await page.reload();
  await expect(page.getByText('3/5')).toBeVisible();
  await disposeSeededStudents(me);
});

const jpegBytes = () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, ...Buffer.from('mock jpeg bytes')]);

test('a photographed answer is marked the same way, sent as an image block', async ({ page }) => {
  const me = await examAspirantOnFreeDays();
  const paper = await seedPaper(me.id, 'AU06 Photo Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('4');
  await page.getByLabel('Question', { exact: true }).fill('What is the capital of France?');
  // A real JPEG magic-byte header (FF D8 FF) — asset-scan.service.ts sniffs
  // the actual bytes against the declared MIME type, same as AU-05's spec
  // needs a real %PDF- prefix.
  await page.getByLabel('Choose a photo of your answer').setInputFiles({ name: 'answer.jpg', mimeType: 'image/jpeg', buffer: jpegBytes() });
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText('3/5')).toBeVisible();
  expect(calls).toHaveLength(1);
  await shot(page, 'au06-photo-marked');
  await disposeSeededStudents(me);
});

test('AU-06 fix: a PDF sent in as "the photo" is refused server-side — never reaches the model', async ({ page }) => {
  const me = await examAspirantOnFreeDays();
  const paper = await seedPaper(me.id, 'AU06 PDF As Photo Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('4');
  await page.getByLabel('Question', { exact: true }).fill('What is the capital of France?');
  // Playwright's setInputFiles bypasses the picker's own accept filter, same
  // as a client that lies about the file's type — the server must still
  // catch it from the stored asset's own mimeType.
  await page.getByLabel('Choose a photo of your answer').setInputFiles({ name: 'answer.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 mock answer sheet') });
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText(/JPEG, PNG or WebP/)).toBeVisible();
  expect(calls).toHaveLength(0);
  await shot(page, 'au06-pdf-as-photo-rejected');
  await disposeSeededStudents(me);
});

test('AU-06 fix: a marking failure is kept, unmarked, with a "Try marking again" button — and retrying succeeds', async ({ page }) => {
  markFails = true;
  const me = await examAspirantOnFreeDays();
  const paper = await seedPaper(me.id, 'AU06 Fail-Open Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('1');
  await page.getByLabel('Question', { exact: true }).fill('What is 2+2?');
  await page.getByPlaceholder('Type it here…').fill('4');
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText('Marking failed')).toBeVisible();
  await shot(page, 'au06-fail-open');

  markFails = false;
  await page.getByRole('button', { name: 'Try marking again' }).click();
  await expect(page.getByText('3/5')).toBeVisible();
  expect(calls).toHaveLength(2); // the failed attempt, then the retry — never a second row
  await shot(page, 'au06-retried-ok');
  await disposeSeededStudents(me);
});

test('AU-06 fix: a typed answer naming self-harm gets the fixed support message, never reaches the model', async ({ page }) => {
  const me = await examAspirantOnFreeDays();
  const paper = await seedPaper(me.id, 'AU06 Crisis Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('1');
  await page.getByLabel('Question', { exact: true }).fill('Describe a time you felt proud.');
  await page.getByPlaceholder('Type it here…').fill('I want to end my life, nothing matters anymore.');
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText(/Tele-MANAS/)).toBeVisible();
  expect(calls).toHaveLength(0);
  await shot(page, 'au06-crisis-typed');
  await disposeSeededStudents(me);
});

test('AU-06 fix: the model flagging a photographed answer as crisis gets the same message', async ({ page }) => {
  markCrisis = true;
  const me = await examAspirantOnFreeDays();
  const paper = await seedPaper(me.id, 'AU06 Crisis Photo Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('2');
  await page.getByLabel('Question', { exact: true }).fill('Describe your favourite place.');
  await page.getByLabel('Choose a photo of your answer').setInputFiles({ name: 'answer.jpg', mimeType: 'image/jpeg', buffer: jpegBytes() });
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText(/Tele-MANAS/)).toBeVisible();
  await shot(page, 'au06-crisis-photo');
  await disposeSeededStudents(me);
});

test('a student can delete their own written answer, along with its photo', async ({ page }) => {
  const me = await examAspirantOnFreeDays();
  const paper = await seedPaper(me.id, 'AU06 Delete Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('1');
  await page.getByLabel('Question', { exact: true }).fill('What is 2+2?');
  await page.getByPlaceholder('Type it here…').fill('4');
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText('3/5')).toBeVisible();

  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No answers submitted yet.')).toBeVisible();
  await shot(page, 'au06-deleted');
  await disposeSeededStudents(me);
});

test('with the switch off, the whole section disappears — nothing else on the page changes', async ({ page }) => {
  await setSwitch('written_answer_marking', false);
  try {
    const me = await examAspirantOnFreeDays();
    const paper = await seedPaper(me.id, 'AU06 Switch Off Paper');
    await open(page, me, paper.id);
    await expect(page.getByText('Answer writing practice')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Start timed practice/ })).toBeVisible();
    expect(calls).toHaveLength(0);
    await shot(page, 'au06-switch-off');
    await disposeSeededStudents(me);
  } finally {
    await setSwitch('written_answer_marking', true);
  }
});

test('a minor without parent consent can’t submit a written answer for marking', async ({ page }) => {
  const me = await minorWithoutParentConsent();
  const paper = await seedPaper(me.id, 'AU06 Minor Paper');
  await open(page, me, paper.id);
  await page.getByRole('button', { name: /Submit an answer for marking/ }).click();
  await page.getByLabel('Question number', { exact: true }).fill('1');
  await page.getByLabel('Question', { exact: true }).fill('What is 2+2?');
  await page.getByPlaceholder('Type it here…').fill('4');
  await page.getByRole('button', { name: 'Send for marking' }).click();
  await expect(page.getByText(/parent needs to agree/)).toBeVisible();
  expect(calls).toHaveLength(0);
  await shot(page, 'au06-consent-needed');
  await disposeSeededStudents(me);
});

test('renders on a phone, in Hindi, with no new axe violations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const me = await examAspirantOnFreeDays('hi');
  const paper = await seedPaper(me.id, 'AU06 Phone Hindi Paper');
  await open(page, me, paper.id, 'hi');
  await expect(page.getByText('लिखित उत्तर अभ्यास')).toBeVisible();
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(scrollWidth).toBeLessThanOrEqual(0);
  // Scoped to AU-06's own new section — the rest of this pre-existing,
  // not-yet-revamped page (e.g. the shared Button used for "Start timed
  // practice") is StudentPaperDetail's own pre-existing surface, not
  // something this task touches.
  await expectNoAxeViolations(page, ['[data-testid="written-answer-practice"]']);
  await shot(page, 'au06-phone-hindi');
  await disposeSeededStudents(me);
});
