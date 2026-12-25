import http from 'node:http';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** OL-13: "Check this", and exam facts that come with their source. Claude is
 *  this file's own small server, so nothing is ever sent out: start the API with
 *  ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556. 555555 is
 *  accepted as a code on a local API only. Run with DATABASE_URL set to the
 *  database the API uses. Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const KEYS = ['tutor_check_this', 'official_lookups', 'sign_in_options', 'tutor_parent_consent', 'tutor_spend_guard'];
const SITE = `e2e-${Date.now()}.gov.in`;
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let answer: object[] = [];
let calls: any[] = [];
const claude = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    calls.push(JSON.parse(body));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: answer }));
  });
});

async function post(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitches = async (enabled: boolean) => {
  for (const key of ['tutor_check_this', 'official_lookups']) await post(admin, 'put', `admin/feature-flags/${key}`, { enabled });
};
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

/** A new grown-up student on the tutor page. */
async function open(page: Page, locale: 'hi' | 'en') {
  const email = `ol13-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  await page.context().addCookies((await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);
  await ctx.dispose();
  await page.goto(`/${locale}/tutor`);
  await page.waitForLoadState('networkidle'); // a click before the page is ready is lost
}
async function ask(page: Page, question: string) {
  await page.locator('textarea').fill(question);
  await page.locator('textarea').press('Enter');
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  await new Promise<void>((ok, no) => claude.once('error', no).listen(4556, '127.0.0.1', ok));
  admin = await request.newContext();
  await post(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  await post(admin, 'put', 'admin/feature-flags/sign_in_options', { enabled: true });
  await post(admin, 'put', 'admin/feature-flags/tutor_spend_guard', { enabled: false });
  await setSwitches(true);
});
test.afterAll(async () => {
  for (const f of before ?? []) await post(admin, 'put', `admin/feature-flags/${f.key}`, { enabled: f.enabled });
  await prisma.officialSite.deleteMany({ where: { domain: SITE } });
  await admin?.dispose();
  await prisma.$disconnect();
  await new Promise((done) => claude.close(done));
});
test.beforeEach(() => {
  test.setTimeout(90_000);
  calls = [];
});

test('"Check this" sends one question to the stronger model, then clears', async ({ page }) => {
  answer = [{ type: 'text', text: 'Your answer 381 is not right. Look again at 20 × 23.' }];
  await open(page, 'en');
  const box = page.getByRole('checkbox', { name: /Check this/ });
  await box.check();
  // The whole line has to be clear of the phone's bottom menu.
  const [line, menu] = await Promise.all([page.locator('label', { has: box }).boundingBox(), page.locator('nav.fixed.bottom-0').boundingBox()]);
  expect(line!.y + line!.height).toBeLessThanOrEqual(menu!.y);
  await ask(page, 'Is 17 × 23 = 381?');
  await expect(page.getByText('Look again at 20 × 23.')).toBeVisible();
  expect(calls[0].model).toBe('claude-sonnet-5-6');
  await expect(box).not.toBeChecked();
  await shot(page, 'check-en');
  await ask(page, 'And 17 × 20?');
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1].model).toBe('claude-haiku-5-5');
});

test('an exam fact links the official page and says when it was read', async ({ page }) => {
  const url = 'https://bpsc.bihar.gov.in/notice.pdf';
  answer = [
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'BPSC fee' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url, title: 'BPSC Notice', encrypted_content: 'x' }] },
    { type: 'text', text: 'आवेदन शुल्क ' },
    { type: 'text', text: '₹600 है।', citations: [{ type: 'web_search_result_location', url, title: 'BPSC Notice', encrypted_index: 'x', cited_text: '600' }] },
  ];
  await open(page, 'hi');
  await ask(page, 'BPSC परीक्षा की फीस कितनी है?');
  await expect(page.getByText('आवेदन शुल्क ₹600 है।')).toBeVisible();
  await expect(page.getByRole('link', { name: url })).toHaveAttribute('href', url);
  await expect(page.getByText(/को पढ़ा/)).toBeVisible();
  await shot(page, 'source-hi');
});

test('a fact with no official source is not shown: the student gets the site', async ({ page }) => {
  answer = [{ type: 'text', text: 'The fee is ₹600.' }];
  await open(page, 'en');
  await ask(page, 'What is the fee for the BPSC exam?');
  await expect(page.getByText(/This isn’t in the notice/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'https://bpsc.bihar.gov.in/' })).toBeVisible();
  await expect(page.getByText('₹600')).toHaveCount(0);
  await shot(page, 'not-in-notice-en');
});

test('a Super Admin adds, turns off and removes a site', async ({ page }) => {
  await page.context().addCookies((await admin.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);
  await page.goto(`${ADMIN}/en/admin/feature-switches`);
  await page.waitForLoadState('networkidle');
  const panel = page.getByRole('region', { name: 'Official sites' });
  await panel.getByRole('button', { name: 'Add site' }).click();
  await expect(panel.getByText('Enter a site address such as upsc.gov.in.')).toBeVisible();
  await panel.getByLabel('Site address').fill(`https://${SITE}/notices`);
  await panel.getByLabel('Name in Hindi').fill('जाँच आयोग');
  await panel.getByLabel('Name in English').fill('Test Commission');
  await panel.getByRole('button', { name: 'Add site' }).click();
  await expect(panel.getByText(`${SITE} added.`)).toBeVisible();
  await panel.getByRole('button', { name: `Turn off ${SITE}` }).click();
  await expect(panel.getByText(`${SITE} is off.`)).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await shot(page, 'admin-sites-en');
  page.once('dialog', (d) => void d.accept());
  await panel.getByRole('button', { name: `Remove ${SITE}` }).click();
  await expect(panel.getByText(`${SITE} removed.`)).toBeVisible();
});

test('switches off: no tick box, and the reply is passed on as before', async ({ page }) => {
  await setSwitches(false);
  answer = [{ type: 'text', text: 'Please check the notice.' }];
  await open(page, 'en');
  await expect(page.getByRole('checkbox', { name: /Check this/ })).toHaveCount(0);
  await ask(page, 'What is the fee for the BPSC exam?');
  await expect(page.getByText('Please check the notice.')).toBeVisible();
  await expect(page.getByText(/Sources|official site/)).toHaveCount(0);
  expect(calls[0]).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 1024 });
});
