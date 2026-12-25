import http from 'node:http';
import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** OL-12: the tutor shows a syllabus and a plan as cards, and the student saves
 *  them. Claude is this file's own small server, so nothing is ever sent out:
 *  start the API with ANTHROPIC_API_KEY=local
 *  ANTHROPIC_BASE_URL=http://127.0.0.1:4556. 555555 is accepted as a code on a
 *  local API only. Run with DATABASE_URL set to the database the API uses. Set
 *  SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const OURS = ['tutor_syllabus', 'my_subjects', 'official_lookups'];
const KEYS = [...OURS, 'sign_in_options', 'tutor_parent_consent', 'tutor_spend_guard'];
/** Letters only: a long number in an exam's name is refused as private. */
const word = [...String(Date.now())].map((d) => 'abcdefghij'[Number(d)]).join('').slice(-6);
const EXAM = `SBI PO ${word}`;
const PAGE = { url: 'https://sbi.co.in/recruitment.pdf', title: 'SBI recruitment page' };
const SUBJECTS = {
  en: [['Prelims: English', 'Reading passages', 'Error spotting'], ['Prelims: Quantitative Aptitude', 'Percentages', 'Data sets'], ['Prelims: Reasoning', 'Puzzles', 'Syllogism'], ['Mains: Data Analysis', 'Charts', 'Probability'], ['Mains: General and Banking Awareness', 'RBI', 'Budget'], ['Last stage: Interview', 'Group exercise', 'Interview practice']],
  hi: [['प्रीलिम्स: अंग्रेज़ी', 'गद्यांश', 'त्रुटि पहचान'], ['प्रीलिम्स: गणित', 'प्रतिशत', 'आँकड़े'], ['मेन्स: बैंकिंग जागरूकता', 'RBI', 'बजट']],
};
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let tools: [string, object][] = [];
let lang: 'hi' | 'en' = 'en';
let writer: 'ok' | 'slow' | 'fails' | 'unknown' = 'ok';
let calls: any[] = [];
const claude = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => (raw += d));
  req.on('end', () => {
    const body = JSON.parse(raw);
    calls.push(body);
    const send = (content: object[], stop_reason = 'end_turn') => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'fake', stop_reason, usage: { input_tokens: 10, output_tokens: 10 }, content }));
    };
    if (body.output_config?.format) {
      if (writer === 'fails') {
        res.statusCode = 400;
        return res.end('{"type":"error","error":{"type":"invalid_request_error","message":"no"}}');
      }
      const topics = SUBJECTS[lang].flatMap(([subject, ...names]) => names.map((topic) => ({ subject, chapter: '', topic, minutes: 45 })));
      const found = [
        { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: EXAM } },
        { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', ...PAGE, encrypted_content: 'x' }] },
      ];
      const answer = writer === 'unknown' ? { known: false, sourceUrl: '', topics: [] } : { known: true, sourceUrl: PAGE.url, topics };
      return void setTimeout(() => send([...(writer === 'unknown' ? [] : found), { type: 'text', text: JSON.stringify(answer) }]), writer === 'slow' ? 5000 : 0);
    }
    const asked = JSON.stringify(body.messages.at(-1)).includes('tool_result');
    if (tools.length && !asked) return send(tools.map(([name, input], i) => ({ type: 'tool_use', id: `t${i}`, name, input })), 'tool_use');
    send([{ type: 'text', text: lang === 'hi' ? 'यह रहा सिलेबस। जो न चाहिए उसका टिक हटाएँ, फिर सेव करें।' : 'Here’s the syllabus and your plan. Untick anything you don’t need, then save it.' }]);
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
/** The card itself, however tall. */
const shotOf = async (page: Page, label: string, name: string) => {
  if (process.env.SHOTS) await page.getByRole('region', { name: label }).screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** A new grown-up student on the tutor page. */
async function open(page: Page, locale: 'hi' | 'en') {
  lang = locale;
  const email = `ol12-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await post(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04') } });
  await page.context().addCookies((await ctx.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);
  await ctx.dispose();
  await page.goto(`/${locale}/tutor`);
  await page.waitForLoadState('networkidle'); // a click before the page is ready is lost
  return id as string;
}
async function ask(page: Page, question: string) {
  await page.locator('textarea').fill(question);
  await page.locator('textarea').press('Enter');
}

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
  await prisma.syllabusLibrary.deleteMany({ where: { title: { contains: word } } });
  await admin?.dispose();
  await prisma.$disconnect();
  await new Promise((done) => claude.close(done));
});
test.beforeEach(() => {
  test.setTimeout(90_000);
  calls = [];
  writer = 'ok';
});

test('one question: the SBI PO syllabus and a 4-month plan, saved only when the student says so', async ({ page }) => {
  tools = [['draft_syllabus', { exam: EXAM, language: 'en' }], ['build_study_plan', { months: 4, minutesPerDay: 60 }]];
  writer = 'slow';
  const id = await open(page, 'en');
  await ask(page, 'Show me the syllabus for SBI PO and make me a 4-month plan');
  await expect(page.getByText(`Writing the ${EXAM} syllabus…`)).toBeVisible();
  await expect(page.getByText('Save the syllabus to My subjects first.')).toBeVisible();
  await shot(page, 'building-en');

  const card = page.getByRole('region', { name: `${EXAM} syllabus` });
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card.getByText('AI draft: check the official notice')).toBeVisible();
  await expect(card.getByRole('link', { name: PAGE.title })).toHaveAttribute('href', PAGE.url);
  for (const stage of ['Prelims', 'Mains', 'Last stage']) await expect(card.getByRole('heading', { name: stage, exact: true })).toBeVisible();
  await noSideScroll(page);
  await shot(page, 'syllabus-en');
  await shotOf(page, `${EXAM} syllabus`, 'syllabus-card-en');
  expect(await prisma.customTopic.count({ where: { studentId: id } })).toBe(0);

  await card.getByRole('checkbox', { name: 'Interview', exact: true }).uncheck();
  await card.getByRole('button', { name: 'Edit' }).click();
  await card.getByRole('textbox', { name: 'Rename Reading passages' }).fill('Reading long passages');
  await card.getByRole('checkbox', { name: 'Error spotting' }).uncheck();
  await expect(card.getByText('1 of 2 topics')).toBeVisible();
  await shotOf(page, `${EXAM} syllabus`, 'syllabus-edit-en');
  await card.getByRole('button', { name: 'Save to My subjects' }).click();
  await expect(page.getByText(`${EXAM}: 9 topics saved to My subjects.`)).toBeVisible();
  const saved = await prisma.customTopic.findMany({ where: { studentId: id }, orderBy: { sequence: 'asc' } });
  expect(saved).toHaveLength(9);
  expect(saved[0]).toMatchObject({ name: 'Reading long passages', source: 'AI_DRAFT' });

  // The plan fills in by itself, and is used only when asked.
  const plan = page.getByRole('region', { name: 'Study plan' });
  await expect(plan.getByRole('button', { name: 'Use this plan' })).toBeVisible();
  await plan.getByLabel('Time a day').selectOption('90');
  await expect(plan.getByText(/all studied by/)).toBeVisible();
  await noSideScroll(page);
  await shotOf(page, 'Study plan', 'plan-card-en');
  expect(await prisma.studyPlan.count({ where: { studentId: id, builtUntil: { not: null } } })).toBe(0);
  await plan.getByRole('button', { name: 'Use this plan' }).click();
  await page.getByRole('link', { name: 'See today’s plan' }).click();
  await expect(page.getByText('Reading long passages')).toBeVisible();
  expect((await prisma.studyPlan.findFirstOrThrow({ where: { studentId: id, status: 'ACTIVE' } })).dailyMinutesGoal).toBe(90);
  await page.getByRole('button', { name: /\d+ \w+/ }).nth(6).click();
  await expect(page.getByText('Revise', { exact: true }).first()).toBeVisible();
  await shot(page, 'study-plan-en');
});

test('in Hindi, and a syllabus left unsaved is offered again', async ({ page }) => {
  tools = [['draft_syllabus', { exam: EXAM, language: 'hi' }]];
  await open(page, 'hi');
  await ask(page, 'SBI PO का सिलेबस दिखाओ');
  const card = page.getByRole('region', { name: `${EXAM} का सिलेबस` });
  await expect(card.getByText('AI ड्राफ़्ट: आधिकारिक नोटिस से मिलाएँ')).toBeVisible();
  await expect(card.getByText(/को पढ़ा/)).toBeVisible();
  await noSideScroll(page);
  await shot(page, 'syllabus-hi');
  await page.reload();
  await page.waitForLoadState('networkidle');
  await shot(page, 'offer-hi');
  await page.getByRole('button', { name: `${EXAM} का सिलेबस देखें और सेव करें` }).click();
  await card.getByRole('button', { name: 'मेरे विषय में सेव करें' }).click();
  await expect(page.getByText(/6 टॉपिक "मेरे विषय" में सेव हो गए/)).toBeVisible();
});

test('a second student gets the kept syllabus at once, on a wide screen too', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  tools = [['draft_syllabus', { exam: EXAM, language: 'en' }]];
  await open(page, 'en');
  await ask(page, 'SBI PO syllabus');
  await expect(page.getByRole('region', { name: `${EXAM} syllabus` })).toBeVisible();
  expect(calls.filter((c) => c.output_config?.format)).toHaveLength(0);
  await shot(page, 'syllabus-wide-en');
});

test('when it can’t be written there is always a next step', async ({ page }) => {
  tools = [['draft_syllabus', { exam: `Blah ${word}`, language: 'en' }]];
  writer = 'unknown';
  await open(page, 'en');
  await ask(page, 'Blah syllabus');
  await expect(page.getByText(`I couldn’t find an exam or class called “Blah ${word}”.`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Use a photo of the notice instead' })).toHaveAttribute('href', '/en/my-subjects?add=photo');
  await shot(page, 'unknown-en');
  await page.getByRole('button', { name: 'New chat' }).click();
  writer = 'fails';
  await ask(page, 'Blah syllabus');
  await expect(page.getByText(`The Blah ${word} syllabus couldn’t be written just now.`)).toBeVisible();
  writer = 'ok';
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('region', { name: `Blah ${word} syllabus` })).toBeVisible();
});

test('RajyaRank staff check and remove a kept syllabus', async ({ page }) => {
  const staff = await request.newContext();
  await post(staff, 'post', 'auth/staff/login', { workEmail: 'content-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  await page.context().addCookies((await staff.storageState()).cookies as Parameters<BrowserContext['addCookies']>[0]);
  await staff.dispose();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${ADMIN}/en/admin/exam-syllabus-coverage`);
  await page.waitForLoadState('networkidle');
  const panel = page.getByRole('region', { name: 'Syllabuses written by the tutor' });
  const mark = panel.getByRole('button', { name: `Mark ${EXAM} as checked` });
  await mark.first().click();
  await expect(panel.getByText(`${EXAM} is marked as checked.`)).toBeVisible();
  await panel.scrollIntoViewIfNeeded();
  await shot(page, 'admin-library-en');
  page.once('dialog', (d) => void d.accept());
  await panel.getByRole('button', { name: `Remove ${EXAM}` }).first().click();
  await expect(panel.getByText(`${EXAM} removed.`)).toBeVisible();
});

test('switched off: no cards, and the request is the old one', async ({ page }) => {
  await setSwitch('tutor_syllabus', false);
  await setSwitch('official_lookups', false);
  tools = [];
  await open(page, 'en');
  await expect(page.getByRole('button', { name: 'Show me a quick way to solve percentage questions.' })).toBeVisible();
  await ask(page, 'SBI PO syllabus');
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].max_tokens).toBe(1024);
  expect(calls[0].tools.map((t: { name: string }) => t.name)).not.toContain('draft_syllabus');
});
