import http from 'node:http';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';

/** OL-08: a child is never only told to wait, and a parent agrees from their own
 *  phone and sees the child's progress. Needs the website and the API as
 *  tutor-photos-voice.spec.ts says, on a copy of the database. Set SHOTS to a
 *  folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const OURS: Record<string, boolean> = { parent_link: true, tutor_parent_consent: true, my_subjects: true, tutor_photos: true, sign_in_options: true, one_student_plan: false, tutor_spend_guard: false };
const PHONE = { viewport: { width: 390, height: 844 } };
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
const claude = http.createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: 'A half is one of two equal parts.' }] }));
  });
});

async function send(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => send(admin, 'put', `admin/feature-flags/${key}`, { enabled });
/** Every page is also checked for sideways scrolling. */
const look = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
async function child(context: BrowserContext, name: string, locale: 'hi' | 'en', profile: object = {}) {
  const email = `ol08-${name}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await send(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.user.update({ where: { id }, data: { displayName: locale === 'hi' ? 'आशा कुमारी' : 'Asha Kumari' } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date(Date.now() - 10 * 365.25 * 86_400_000), isMinor: true, classLevel: '4', ...profile } });
  await context.addCookies((await ctx.storageState()).cookies);
  await ctx.dispose();
  return { id: id as string, email, parent: `ol08-parent-${name}-${Date.now()}@example.com` };
}
/** Another phone, with nobody signed in. */
async function parentPhone(browser: Browser) {
  const context = await browser.newContext(PHONE);
  return { context, page: await context.newPage() };
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, ...PHONE });
test.beforeEach(() => test.setTimeout(60_000));
test.beforeAll(async () => {
  await new Promise<void>((ok, no) => claude.once('error', no).listen(4556, '127.0.0.1', ok));
  admin = await request.newContext();
  await send(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => f.key in OURS);
  for (const [key, on] of Object.entries(OURS)) await setSwitch(key, on);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  await prisma.$disconnect();
  await new Promise((done) => claude.close(done));
});

test('a shared link: the child keeps learning, the parent agrees elsewhere, and the tutor opens', async ({ page, context, browser }) => {
  const c = await child(context, 'en', 'en');
  await page.goto('/en/my-subjects?add=type');
  await expect(page.getByRole('heading', { name: 'My subjects' })).toBeVisible();
  await page.goto('/en/tutor');
  await expect(page.getByRole('heading', { name: 'Meanwhile, you can' })).toBeVisible();
  await expect(page.getByRole('link', { name: /My subjects/ }).first()).toBeVisible();
  await expect(page.getByLabel('Your question')).toHaveCount(0);
  await look(page, 'child-ask-en');

  await page.getByRole('button', { name: 'Get a link to share' }).click();
  const whatsapp = page.getByRole('link', { name: 'Send on WhatsApp' });
  await expect(whatsapp).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/);
  const url = /https?:\S+$/.exec(decodeURIComponent((await whatsapp.getAttribute('href'))!.split('text=')[1]!))![0];
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Waiting for your parent' })).toBeVisible();
  await look(page, 'child-shared-en');

  const parent = await parentPhone(browser);
  await parent.page.goto(url);
  await expect(parent.page.getByRole('heading', { name: 'Asha needs your consent' })).toBeVisible();
  expect(parent.page.url()).not.toContain('#');
  await look(parent.page, 'parent-open-en');
  await parent.page.getByLabel('Your email').fill(c.email);
  await parent.page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(parent.page.getByText('That is this account’s own email.')).toBeVisible();
  await parent.page.getByLabel('Your email').fill(c.parent);
  await parent.page.getByRole('button', { name: 'Send me a code' }).click();
  await parent.page.getByLabel('Code from the email').fill('000000');
  await parent.page.getByRole('button', { name: 'I agree' }).click();
  await expect(parent.page.getByText('That code isn’t right, or it has expired.')).toBeVisible();
  await look(parent.page, 'parent-code-en');
  await parent.page.getByLabel('Code from the email').fill('555555');
  await parent.page.getByRole('button', { name: 'I agree' }).click();
  await expect(parent.page.getByRole('heading', { name: 'Thank you, your consent is saved' })).toBeVisible();
  await look(parent.page, 'parent-agreed-en');

  // The child's page opens by itself.
  await expect(page.getByLabel('Your question')).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText('number of questions and the chats here.')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Your question').fill('What is a half?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('A half is one of two equal parts.')).toBeVisible();
  const topic = await prisma.customTopic.create({ data: { studentId: c.id, name: 'Halves and quarters' } });
  await prisma.topicSession.create({ data: { studentId: c.id, customTopicId: topic.id, passedAt: new Date() } });

  await parent.page.getByRole('link', { name: 'See your child’s progress' }).click();
  await parent.page.getByLabel('Your email').fill(c.parent);
  await parent.page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(parent.page.getByText(`If ${c.parent} gave consent`)).toBeVisible();
  await expect.poll(() => prisma.otpChallenge.count({ where: { destination: c.parent, purpose: 'PARENT_PROGRESS' } })).toBe(1);
  await parent.page.getByLabel('Code from the email').fill('555555');
  await parent.page.getByRole('button', { name: 'See progress' }).click();
  await expect(parent.page.getByRole('heading', { name: /Asha\s*Class 4/ })).toBeVisible();
  await expect(parent.page.getByText('Halves and quarters')).toBeVisible();
  await parent.page.getByText(/What is a half\?/).first().click();
  await expect(parent.page.getByText('A half is one of two equal parts.')).toBeVisible();
  await expect(parent.page.getByText('Please reply in')).toHaveCount(0);
  await look(parent.page, 'parent-progress-en');
  await parent.page.reload();
  await expect(parent.page.getByLabel('Your email')).toBeVisible();
  await parent.context.close();
});

test('हिन्दी: ईमेल से, दोबारा भेजना, और कक्षा 7 की बातचीत नहीं दिखती', async ({ page, context, browser }) => {
  const c = await child(context, 'hi', 'hi', { classLevel: '7' });
  await page.goto('/hi/tutor');
  await page.getByLabel('माता-पिता का ईमेल').fill(c.parent);
  await page.getByRole('button', { name: 'ईमेल भेजें' }).click();
  await expect(page.getByRole('heading', { name: 'अभिभावक का इंतज़ार है' })).toBeVisible();
  await page.getByRole('button', { name: 'ईमेल फिर भेजें' }).click();
  await expect(page.getByText('नया ईमेल भेज दिया।')).toBeVisible();
  await look(page, 'child-waiting-hi');
  // The photo part waits in the same way; typing a topic doesn't.
  await page.goto('/hi/my-subjects?add=photo');
  await expect(page.getByRole('heading', { name: 'अभिभावक का इंतज़ार है' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'इसके बजाय टॉपिक लिखें' })).toBeVisible();
  await look(page, 'photo-waiting-hi');

  // The code can still be typed on the child's own screen.
  await page.goto('/hi/tutor');
  await page.getByRole('button', { name: 'मेरे पास कोड है' }).click();
  await page.getByLabel('ईमेल में आया कोड').fill('555555');
  await page.getByRole('button', { name: 'पुष्टि करें' }).click();
  await expect(page.getByText('यहाँ की बातचीत नहीं।')).toBeVisible();

  const parent = await parentPhone(browser);
  await parent.page.goto('/hi/parent-progress');
  await parent.page.getByLabel('आपका ईमेल').fill(c.parent);
  await parent.page.getByRole('button', { name: 'मुझे कोड भेजें' }).click();
  await expect.poll(() => prisma.otpChallenge.count({ where: { destination: c.parent, purpose: 'PARENT_PROGRESS' } })).toBe(1);
  await parent.page.getByLabel('ईमेल में आया कोड').fill('555555');
  await parent.page.getByRole('button', { name: 'प्रगति देखें' }).click();
  await expect(parent.page.getByText('कक्षा 6 से ट्यूटर की बातचीत अभिभावक को नहीं दिखती।')).toBeVisible();
  await look(parent.page, 'parent-progress-hi');
  await parent.page.goto('/hi/parent-consent#not-a-real-link-but-long-enough');
  await expect(parent.page.getByRole('heading', { name: 'यह लिंक अब नहीं चलेगा' })).toBeVisible();
  await parent.context.close();
});

test('with the switch off, the old form comes back', async ({ page, context }) => {
  await child(context, 'off', 'en');
  await setSwitch('parent_link', false);
  await page.goto('/en/tutor');
  await expect(page.getByLabel("Parent's mobile number")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send code' })).toBeVisible();
  await expect(page.getByText('We’ll email them a code.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Meanwhile, you can' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Get a link to share' })).toHaveCount(0);
});
