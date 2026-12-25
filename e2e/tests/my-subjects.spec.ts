import http from 'node:http';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** OL-03: the student's own syllabus, typed, spoken or read from a photo.
 *  Claude is this file's own small server, so nothing is ever sent out: start the
 *  API with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556.
 *  555555 is accepted as a code on a local API only. Run with DATABASE_URL set
 *  to the database the API uses. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const KEYS = ['my_subjects', 'voice_typing', 'simple_start', 'tutor_parent_consent', 'sign_in_options'];
const FOUND = [
  { subject: 'Maths', chapter: 'Numbers', topic: 'Counting to 100' },
  { subject: 'Maths', chapter: 'Numbers', topic: 'Adding' },
  { subject: 'English', chapter: '', topic: 'The alphabet' },
];
let admin: APIRequestContext;
let cookies: Parameters<BrowserContext['addCookies']>[0];
let studentId: string;
let before: { key: string; enabled: boolean }[];
let topicsInPhoto: object[] = FOUND;
let claudeCalls: any[] = [];
const claude = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    claudeCalls.push(JSON.parse(body));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ topics: topicsInPhoto }) }] }));
  });
});

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => post(admin, 'put', `admin/feature-flags/${key}`, { enabled });
const savedTopics = () => prisma.customTopic.findMany({ where: { studentId, deletedAt: null }, orderBy: { sequence: 'asc' } });

/** The one account, emptied and given an age, then on My subjects. */
async function open(page: Page, born: string | null = '1999-05-04', url = 'my-subjects') {
  await prisma.customTopic.deleteMany({ where: { studentId } });
  await prisma.studentProfile.update({ where: { userId: studentId }, data: { onboardedAt: new Date(), dateOfBirth: born && new Date(born), isMinor: !!born && born > '2012' } });
  await page.context().addCookies(cookies);
  await page.goto(`/en/${url}`);
  await page.waitForLoadState('networkidle'); // a click before the page is ready is lost
}
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click();
async function sendPhoto(page: Page) {
  // A real picture (PNG), so the page has to turn it into a JPEG first.
  const photo = await page.screenshot();
  await page.locator('input[type=file]').setInputFiles({ name: 'syllabus.png', mimeType: 'image/png', buffer: photo });
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  await new Promise<void>((ok, no) => claude.once('error', no).listen(4556, '127.0.0.1', ok));
  admin = await request.newContext();
  await post(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  for (const key of KEYS) await setSwitch(key, true);
  const email = `ol03-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale: 'en' });
  cookies = (await ctx.storageState()).cookies;
  studentId = (await prisma.user.findFirstOrThrow({ where: { email } })).id;
  await ctx.dispose();
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
  await new Promise((done) => claude.close(done));
});
test.beforeEach(() => {
  test.setTimeout(90_000);
  topicsInPhoto = FOUND;
  claudeCalls = [];
});

test('type a list, then edit, open and remove a topic', async ({ page }) => {
  await open(page);
  await press(page, /^Type/);
  await press(page, 'Add');
  await expect(page.getByText('Enter at least one topic.')).toBeVisible();
  await page.getByLabel('Subject (optional)').fill('Maths');
  await page.getByLabel('Topics, one on each line').fill('Fractions\n- Decimals\n\nfractions');
  await press(page, 'Add');
  await expect(page.getByText('2 topics added. 1 already in your list.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Maths' })).toBeVisible();
  expect((await savedTopics()).map((t: any) => [t.name, t.subject, t.source])).toEqual([['Fractions', 'Maths', 'TYPED'], ['Decimals', 'Maths', 'TYPED']]);

  await press(page, 'Edit Decimals');
  await page.getByLabel('Topic', { exact: true }).fill('Decimal numbers');
  await press(page, 'Save');
  await expect(page.getByText('Decimal numbers')).toBeVisible();
  page.once('dialog', (d) => void d.accept());
  await press(page, 'Remove Fractions');
  await expect(page.getByText('Fractions', { exact: true })).toHaveCount(0);
  expect((await savedTopics()).map((t: any) => t.name)).toEqual(['Decimal numbers']);

  await page.getByRole('link', { name: 'See today’s study plan' }).click();
  await expect(page.getByText('Decimal numbers').first()).toBeVisible();
});

test('a photo with three topics: nothing is saved until the student says so', async ({ page }) => {
  await open(page);
  await press(page, /^Photo/);
  await sendPhoto(page);
  await expect(page.getByRole('heading', { name: 'Check the topics' })).toBeVisible();
  await expect(page.getByLabel('Topic name')).toHaveCount(3);
  expect(claudeCalls).toHaveLength(1);
  expect(claudeCalls[0].messages[0].content[0].source.media_type).toBe('image/jpeg');
  expect(await savedTopics()).toHaveLength(0);

  await page.getByLabel('Keep Adding').uncheck();
  await page.getByLabel('Topic name').first().fill('Counting to 1000');
  await press(page, 'Save 2 topics');
  await expect(page.getByText('2 topics added.')).toBeVisible();
  expect((await savedTopics()).map((t: any) => [t.subject, t.moduleName, t.name, t.source])).toEqual([['Maths', 'Numbers', 'Counting to 1000', 'PHOTO'], ['English', null, 'The alphabet', 'PHOTO']]);
});

test('a photo with no topics, or that isn’t a photo, says what to do next', async ({ page }) => {
  topicsInPhoto = [];
  await open(page);
  await press(page, /^Photo/);
  await sendPhoto(page);
  await expect(page.getByText(/No topics were found in this photo/)).toBeVisible();
  await page.locator('input[type=file]').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a photo') });
  await expect(page.getByText(/This photo couldn’t be opened/)).toBeVisible();
  await press(page, 'Type the topics instead');
  await expect(page.getByLabel('Topics, one on each line')).toBeVisible();
});

test('a child waits for a parent before a photo, but not to type', async ({ page }) => {
  await open(page, '2017-05-04');
  await press(page, /^Photo/);
  await expect(page.getByRole('heading', { name: 'Ask your parent to confirm' })).toBeVisible();
  await press(page, 'Type the topics instead');
  await page.getByLabel('Topics, one on each line').fill('Shapes');
  await press(page, 'Add');
  await expect(page.getByText('1 topic added.')).toBeVisible();
  expect(claudeCalls).toHaveLength(0);
});

test('say a topic: it lands in the box, and is saved only with Add', async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).SpeechRecognition = (window as any).webkitSpeechRecognition = class {
      onresult: any; onend: any; onerror: any;
      start() {
        const blocked = (window as any).micBlocked;
        setTimeout(() => {
          if (blocked) this.onerror({ error: 'not-allowed' });
          else this.onresult({ results: [[{ transcript: 'Percentages' }]] });
          this.onend();
        }, 50);
      }
      stop() {} abort() {}
    };
  });
  await open(page);
  await press(page, /^Say/);
  await expect(page.getByText(/may send the sound to its maker/)).toBeVisible();
  await page.evaluate(() => { (window as any).micBlocked = true; });
  await press(page, 'Press and say one topic');
  await expect(page.getByText(/The microphone is blocked/)).toBeVisible();
  await page.evaluate(() => { (window as any).micBlocked = false; });
  await press(page, 'Press and say one topic');
  await expect(page.getByLabel('Topics, one on each line')).toHaveValue('Percentages');
  expect(await savedTopics()).toHaveLength(0);
  await press(page, 'Add');
  await expect(page.getByText('1 topic added.')).toBeVisible();
  expect((await savedTopics())[0].source).toBe('VOICE');
});

test('switches: no voice button, then no My subjects at all', async ({ page }) => {
  await setSwitch('voice_typing', false);
  try {
    await open(page);
    await expect(page.getByRole('button', { name: /^Type/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Say/ })).toHaveCount(0);
    await setSwitch('my_subjects', false);
    await page.goto('/en/my-subjects');
    await page.waitForURL(/study-plan/);
    await expect(page.getByText(/The first 3 topics are free/)).toBeVisible();
    await expect(page.getByRole('link', { name: /My subjects|photo of your syllabus/ })).toHaveCount(0);
  } finally {
    await setSwitch('my_subjects', true);
    await setSwitch('voice_typing', true);
  }
});
