import http from 'node:http';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** OL-04: ask the tutor with a photo or by speaking, and have answers read out.
 *  Claude is this file's own small server, so nothing is ever sent out: start
 *  the API with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556,
 *  and with a local S3 store. 555555 is accepted as a code on a local API only.
 *  Run with DATABASE_URL set to the database the API uses. Set SHOTS to a folder
 *  to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const OURS = ['tutor_photos', 'tutor_voice', 'tutor_read_aloud'];
const KEYS = [...OURS, 'sign_in_options', 'tutor_spend_guard'];
const HINT = {
  en: 'I read: **What is 3/4 + 1/8?**\n\n**Hint 1.** The bottoms are different. Which number do both 4 and 8 go into?\n\nTell me that number, and RajyaRank will help with the next step.',
  hi: 'मैंने पढ़ा: **3/4 + 1/8 कितना होगा?**\n\n**संकेत 1.** नीचे की संख्याएँ अलग हैं। 4 और 8 दोनों किस संख्या में जाते हैं?\n\nवह संख्या बताइए, फिर RajyaRank अगला कदम बताएगा।',
};
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let lang: 'hi' | 'en' = 'en';
let calls: any[] = [];
const claude = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    calls.push(JSON.parse(raw));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: HINT[lang] }] }));
  });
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
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** A microphone that hears `heard`, and a loudspeaker that notes what it says. */
async function fakeSound(page: Page, heard: string) {
  await page.addInitScript((words) => {
    const w = window as any;
    w.said = [];
    w.voices = ['hi-IN', 'en-IN'];
    w.SpeechRecognition = w.webkitSpeechRecognition = class {
      onresult: any; onend: any;
      start() { setTimeout(() => { this.onresult({ results: [[{ transcript: words }]] }); this.onend(); }, 50); }
      stop() {} abort() {}
    };
    w.SpeechSynthesisUtterance = class { constructor(public text: string) {} };
    let current: any;
    Object.defineProperty(window, 'speechSynthesis', { value: {
      getVoices: () => w.voices.map((lang: string) => ({ lang, localService: true })),
      addEventListener() {},
      speak(u: any) { current = u; w.said.push([u.lang, u.text]); if (!w.slowVoice) setTimeout(() => u.onend(), 5); },
      cancel() { const u = current; current = null; u?.onend(); },
    } });
  }, heard);
}

const students = new Map<string, { id: string; cookies: Parameters<BrowserContext['addCookies']>[0] }>();
/** Tests share two students: the API limits sign-ins a minute, and a student
 *  has five free questions a day. */
async function student(name: 'photo' | 'voice') {
  const known = students.get(name);
  if (known) return known;
  const email = `ol04-${name}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale: 'en' });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  const made = { id: id as string, cookies: (await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0] };
  await ctx.dispose();
  students.set(name, made);
  return made;
}
async function open(page: Page, locale: 'hi' | 'en', name: 'photo' | 'voice' = 'photo') {
  lang = locale;
  const { id, cookies } = await student(name);
  await page.context().addCookies(cookies);
  await page.goto(`/${locale}/tutor`);
  await page.waitForLoadState('networkidle'); // a click before the page is ready is lost
  return id;
}

/** A picture of a sum, larger than the tutor needs. */
async function sumPhoto(page: Page) {
  const paper = await page.context().newPage();
  await paper.setViewportSize({ width: 2400, height: 1600 });
  await paper.setContent('<body style="margin:0;height:100vh;display:grid;place-items:center;background:#fdfbf3;font:170px Georgia">Q4. &nbsp; 3/4 + 1/8 = ?</body>');
  const buffer = await paper.screenshot();
  await paper.close();
  return { name: 'sum.png', mimeType: 'image/png', buffer };
}
const photosOf = (ownerUserId: string) => prisma.mediaAsset.count({ where: { ownerUserId } }) as Promise<number>;

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  await new Promise<void>((ok, no) => claude.once('error', no).listen(4556, '127.0.0.1', ok));
  admin = await request.newContext();
  await post(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  for (const key of [...OURS, 'sign_in_options']) await setSwitch(key, true);
  await setSwitch('tutor_spend_guard', false);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
  await new Promise((done) => claude.close(done));
});
test.beforeEach(() => {
  calls = [];
});

test('photograph a sum, get a hint, then delete the photo', async ({ page }) => {
  const id = await open(page, 'en');
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
  await noSideScroll(page);
  await shot(page, 'tools-en');
  await page.getByLabel('Choose a photo').setInputFiles(await sumPhoto(page));
  await expect(page.getByRole('img', { name: 'Your photo' })).toBeVisible();
  await shot(page, 'photo-added-en');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Which number do both 4 and 8 go into?')).toBeVisible();
  const [image, words] = calls[0].messages[0].content;
  expect(image.source.media_type).toBe('image/jpeg');
  expect(words.text).toContain('Help me with this photo.');
  // Made smaller on the device: the longer side is 1600.
  expect(await page.getByRole('img', { name: 'The photo you sent' }).evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1600, 1067]);
  await noSideScroll(page);
  await shot(page, 'hint-en');

  expect(await photosOf(id)).toBe(1);
  await page.getByRole('button', { name: 'Delete photo' }).click();
  await expect(page.getByRole('img', { name: 'The photo you sent' })).toHaveCount(0);
  expect(await photosOf(id)).toBe(0);
  await page.getByText('Photos I sent').click();
  await expect(page.getByText('No photos are kept.')).toBeVisible();
});

test('a photo can be taken off before sending, and a file that isn’t one is refused', async ({ page }) => {
  const id = await open(page, 'en');
  await page.getByLabel('Choose a photo').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  await expect(page.getByText(/This photo couldn’t be opened/)).toBeVisible();
  await page.getByLabel('Choose a photo').setInputFiles(await sumPhoto(page));
  await page.getByRole('button', { name: 'Remove photo' }).click();
  await expect(page.getByRole('img', { name: 'Your photo' })).toHaveCount(0);
  await expect.poll(() => photosOf(id)).toBe(0);
  expect(calls).toHaveLength(0);
});

for (const [locale, speak, read, name] of [['en', 'Speak', 'Read it to me', 'Raajya Rank'], ['hi', 'बोलें', 'सुनाएँ', 'राज्य रैंक']] as const) {
  test(`speak a question and hear every answer (${locale})`, async ({ page }) => {
    await fakeSound(page, 'hey rajya rank explain fractions');
    await open(page, locale, 'voice');
    await page.getByRole('button', { name: speak }).click();
    const box = page.locator('textarea');
    await expect(box).toHaveValue('hey RajyaRank explain fractions');
    expect(calls).toHaveLength(0); // read first, sent only by the student
    for (const answers of [1, 2]) {
      await box.fill('hey RajyaRank explain fractions');
      await box.press('Enter');
      await expect(page.getByRole('button', { name: read })).toHaveCount(answers);
    }
    await noSideScroll(page);
    await shot(page, `read-aloud-${locale}`);
    await page.getByRole('button', { name: read }).last().click();
    await expect.poll(() => page.evaluate(() => (window as any).said.map((s: string[]) => s[1]).join(' '))).toContain(name);
    expect(await page.evaluate(() => [...new Set((window as any).said.map((s: string[]) => s[0]))])).toEqual([`${locale}-IN`]);

    // Stops when asked to.
    await page.evaluate(() => { (window as any).slowVoice = true; });
    await page.getByRole('button', { name: read }).last().click();
    await page.getByRole('button', { name: locale === 'hi' ? 'रोकें' : 'Stop' }).click();
    await expect(page.getByRole('button', { name: read })).toHaveCount(2);

    // No voice for this language on the device: say how to add one.
    await page.evaluate(() => { (window as any).voices = ['fr-FR']; });
    await page.getByRole('button', { name: read }).last().click();
    await expect(page.getByText(locale === 'hi' ? /हिंदी आवाज़ नहीं है/ : /has no English voice/)).toBeVisible();
  });
}

test('a self-learning session takes a photo and speech too', async ({ page }) => {
  await fakeSound(page, 'raj rank give me one more');
  const item = { id: 'i1', kind: 'WEAK_TOPIC_DRILL', status: 'PENDING', titleHi: 'भिन्न', titleEn: 'Fractions' };
  await page.route('**/student/study-plan/today', (route) => route.fulfill({ json: { data: { items: [item] } }, headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' } }));
  await open(page, 'en');
  await page.goto('/en/self-learning/session');
  await expect(page.getByRole('button', { name: 'Read it to me' })).toHaveCount(1);
  await expect(page.getByText(/\(soon\)/)).toHaveCount(0);
  await page.getByLabel('Choose a photo').setInputFiles(await sumPhoto(page));
  await page.getByRole('button', { name: 'Speak' }).click();
  await expect(page.getByPlaceholder('Type your question…')).toHaveValue('RajyaRank give me one more');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('img', { name: 'The photo you sent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Read it to me' })).toHaveCount(2);
  expect(calls.at(-1).messages.at(-1).content[0].type).toBe('image');
  await noSideScroll(page);
  await shot(page, 'session-en');
});

test('with the switches off, the tutor is as it was', async ({ page }) => {
  for (const key of OURS) await setSwitch(key, false);
  try {
    await open(page, 'en');
    await page.locator('textarea').fill('Explain fractions');
    await page.locator('textarea').press('Enter');
    await expect(page.getByText('Which number do both 4 and 8 go into?')).toBeVisible();
    for (const name of ['Photo', 'Speak', 'Read it to me']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    await expect(page.getByText('Photos I sent')).toHaveCount(0);
    await shot(page, 'off-en');
  } finally {
    for (const key of OURS) await setSwitch(key, true);
  }
});
