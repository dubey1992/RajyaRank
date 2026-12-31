import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { createClaudeStandIn, json, text, wantsFields } from '../support/claude-stand-in';
import { examAspirantOnFreeDays, minorWithoutParentConsent, disposeSeededStudents, type SeededStudent } from '../support/students';

/**
 * AU-05 — a previous-year paper read by the tutor itself, in a real browser:
 * reading questions and a printed key from an uploaded file, the tutor
 * marking an attempt itself when there's no key, the switch off (manual
 * typing still works, nothing in the page promises automatic reading), a
 * failed read (nothing lost, the file is still there to type the key for),
 * and a minor without parent consent. Claude is this file's own small
 * server (../support/claude-stand-in.ts): start the API with
 * ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556, and
 * with a local S3 store. 555555 is accepted as a code on a local API only.
 * Run with DATABASE_URL set to the database the API uses. Set SHOTS to a
 * folder to save pictures.
 */
const API = process.env.API_URL ?? 'http://localhost:4000';
const OURS = ['ai_paper_reading'];
const KEYS = [...OURS, 'student_tutor', 'tutor_parent_consent', 'sign_in_options', 'tutor_spend_guard'];
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
const claude = createClaudeStandIn();
const calls = claude.calls;

/** Every question read() finds (no printed key) gets the same correctness
 *  pattern from the AnswerCheckService stand-in call below — only what this
 *  spec needs to tell "marked right" from "marked wrong" apart. */
let checkOks: boolean[] = [true, false];
/** Set by a test that wants the read itself to fail (truncated, max_tokens),
 *  same stand-in-failure pattern topic-session.spec.ts already uses. */
let readFails = false;
let readHasKey = true;
/** Set by a test that wants the read to also surface a question that looks
 *  like it has a phone/roll/Aadhaar number, so the reader drops it and the
 *  page reports the drop (AU-05 fix point 2). */
let includeDroppedQuestion = false;
claude.respond((body) => {
  if (wantsFields(body).includes('results')) return { content: [json({ results: checkOks.map((ok) => ({ ok })) })] };
  if (readFails) return { content: [text('{"tit')], stopReason: 'max_tokens' };
  return {
    content: [json({
      title: 'Mock Prelims 2024',
      year: 2024,
      questions: [
        { number: '1', text: 'What is 2+2?', options: [{ label: 'A', text: '3' }, { label: 'B', text: '4' }] },
        { number: '2', text: 'Capital of France?', options: [{ label: 'A', text: 'Paris' }, { label: 'B', text: 'Rome' }] },
        ...(includeDroppedQuestion ? [{ number: '3', text: 'Call 9876543210 for the answer to this question.', options: [] }] : []),
      ],
      answerKey: readHasKey ? [{ number: '1', key: 'B' }, { number: '2', key: 'A' }] : [],
    })],
  };
});

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => post(admin, 'put', `admin/feature-flags/${key}`, { enabled });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

async function open(page: Page, me: SeededStudent, locale: 'hi' | 'en' = 'en') {
  await page.context().addCookies(me.cookies);
  await page.goto(`/${locale}/my-papers`);
  await page.waitForLoadState('networkidle');
}
const pdfFile = () => ({ name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 mock previous-year paper') });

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
  readHasKey = true;
  readFails = false;
  includeDroppedQuestion = false;
  checkOks = [true, false];
});

test('reads a printed key and scores instantly by it — the tutor is never asked to mark', async ({ page }) => {
  const me = await examAspirantOnFreeDays();
  await open(page, me);
  await page.getByRole('button', { name: /Upload a paper/ }).click();
  await page.getByLabel('Choose a file').setInputFiles(pdfFile());
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await page.getByRole('button', { name: /Let RajyaRank AI Tutor read it/ }).click();
  await expect(page.getByPlaceholder('Title, e.g. BPSC 2023 Prelims Paper')).toHaveValue('Mock Prelims 2024');
  await expect(page.getByPlaceholder('e.g. 1:A, 2:C, 3:B')).toHaveValue('1:B, 2:A');
  await shot(page, 'au05-read-with-key');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const row = page.getByRole('link', { name: /Mock Prelims 2024/ });
  await expect(row.getByText('Has answer key')).toBeVisible();
  await row.click();
  await page.getByRole('button', { name: /Start timed practice/ }).click();
  await page.getByLabel('Question 1').fill('B');
  await page.getByLabel('Question 2').fill('A');
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('2/2')).toBeVisible();
  expect(calls).toHaveLength(1); // the read — marking was never called, the key did it
  await shot(page, 'au05-key-scored');
  await disposeSeededStudents(me);
});

test('with no printed key, the tutor marks the attempt itself', async ({ page }) => {
  readHasKey = false;
  const me = await examAspirantOnFreeDays();
  await open(page, me);
  await page.getByRole('button', { name: /Upload a paper/ }).click();
  await page.getByLabel('Choose a file').setInputFiles(pdfFile());
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await page.getByRole('button', { name: /Let RajyaRank AI Tutor read it/ }).click();
  await expect(page.getByText('2 questions read')).toBeVisible();
  await page.getByPlaceholder('Title, e.g. BPSC 2023 Prelims Paper').fill('No-Key Mock Test');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const row = page.getByRole('link', { name: /No-Key Mock Test/ });
  await expect(row.getByText('AI Tutor will mark it')).toBeVisible();
  await row.click();
  await expect(page.getByText('AI Tutor will mark it')).toBeVisible();
  await page.getByRole('button', { name: /Start timed practice/ }).click();
  await page.getByLabel('Question 1').fill('4'); // right, per checkOks[0]
  await page.getByLabel('Question 2').fill('Rome'); // wrong, per checkOks[1]
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.getByText('1/2')).toBeVisible();
  await expect(page.getByText('Marked by RajyaRank AI Tutor')).toBeVisible();
  await shot(page, 'au05-ai-marked');
  expect(calls).toHaveLength(2); // the read, then the marking check
  await disposeSeededStudents(me);
});

test('with the switch off, the page is as it was — manual typing, no promise of automatic reading', async ({ page }) => {
  await setSwitch('ai_paper_reading', false);
  try {
    const me = await examAspirantOnFreeDays();
    await open(page, me);
    await page.getByRole('button', { name: /Upload a paper/ }).click();
    await page.getByLabel('Choose a file').setInputFiles(pdfFile());
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page.getByRole('button', { name: /Let RajyaRank AI Tutor read it/ })).toHaveCount(0);
    await page.getByPlaceholder('Title, e.g. BPSC 2023 Prelims Paper').fill('Manual Paper');
    await page.getByPlaceholder('e.g. 1:A, 2:C, 3:B').fill('1:A');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('link', { name: /Manual Paper/ })).toBeVisible();
    expect(calls).toHaveLength(0);
    await shot(page, 'au05-switch-off');
    await disposeSeededStudents(me);
  } finally {
    await setSwitch('ai_paper_reading', true);
  }
});

test('a failed read loses nothing — the file is still there to type the key for', async ({ page }) => {
  readFails = true;
  const me = await examAspirantOnFreeDays();
  await open(page, me);
  await page.getByRole('button', { name: /Upload a paper/ }).click();
  await page.getByLabel('Choose a file').setInputFiles(pdfFile());
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await page.getByRole('button', { name: /Let RajyaRank AI Tutor read it/ }).click();
  await expect(page.getByText(/too much on this paper/)).toBeVisible();
  await shot(page, 'au05-read-failed');
  await page.getByPlaceholder('Title, e.g. BPSC 2023 Prelims Paper').fill('Typed After Failure');
  await page.getByPlaceholder('e.g. 1:A, 2:C, 3:B').fill('1:A');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('link', { name: /Typed After Failure/ })).toBeVisible();
  await disposeSeededStudents(me);
});

test('a minor without parent consent can’t have the tutor read their paper', async ({ page }) => {
  const me = await minorWithoutParentConsent();
  await open(page, me);
  await page.getByRole('button', { name: /Upload a paper/ }).click();
  await page.getByLabel('Choose a file').setInputFiles(pdfFile());
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await page.getByRole('button', { name: /Let RajyaRank AI Tutor read it/ }).click();
  await expect(page.getByText(/parent needs to agree/)).toBeVisible();
  expect(calls).toHaveLength(0);
  await shot(page, 'au05-consent-needed');
  await disposeSeededStudents(me);
});

test('a question that looks like it has a phone/roll/Aadhaar number is dropped, and the page says so', async ({ page }) => {
  includeDroppedQuestion = true;
  const me = await examAspirantOnFreeDays();
  await open(page, me);
  await page.getByRole('button', { name: /Upload a paper/ }).click();
  await page.getByLabel('Choose a file').setInputFiles(pdfFile());
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await page.getByRole('button', { name: /Let RajyaRank AI Tutor read it/ }).click();
  await expect(page.getByText('2 questions read')).toBeVisible(); // the 3rd (dropped) one never counts
  await expect(page.getByText(/1 question\(s\) were skipped/)).toBeVisible();
  await shot(page, 'au05-dropped-for-privacy');
  await disposeSeededStudents(me);
});

test('a student can correct a read question before saving, and the correction is what gets practiced', async ({ page }) => {
  readHasKey = false;
  const me = await examAspirantOnFreeDays();
  await open(page, me);
  await page.getByRole('button', { name: /Upload a paper/ }).click();
  await page.getByLabel('Choose a file').setInputFiles(pdfFile());
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await page.getByRole('button', { name: /Let RajyaRank AI Tutor read it/ }).click();
  await expect(page.getByText('2 questions read')).toBeVisible();
  await page.getByLabel('Question number').first().fill('1A'); // the student's own correction
  await page.getByPlaceholder('Title, e.g. BPSC 2023 Prelims Paper').fill('Corrected Mock Test');
  await shot(page, 'au05-correcting-question');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const row = page.getByRole('link', { name: /Corrected Mock Test/ });
  await row.click();
  await page.getByRole('button', { name: /Start timed practice/ }).click();
  await expect(page.getByLabel('Question 1A')).toBeVisible(); // the correction, not the original "1"
  await shot(page, 'au05-corrected-in-practice');
  await disposeSeededStudents(me);
});
