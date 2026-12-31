import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { createClaudeStandIn, json, text, wantsFields } from '../support/claude-stand-in';

/**
 * AU-08 — a staff member with content.create taps "Generate today's draft
 * (AI)" on the admin current-affairs page; it drafts one item + a 5-question
 * quiz from the official-sites allowlist as an ordinary DRAFT row, which
 * still goes through the same submit / Approve & Publish steps as any
 * hand-written item before a student sees it (or its quiz). Start the API
 * with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556 and
 * a local S3 store; this file's own Claude stand-in listens there. Run with
 * DATABASE_URL set to the database the API uses. Set SHOTS to save pictures.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const KEY = ['ai_current_affairs_drafts'];
let admin: APIRequestContext;
let reviewer: APIRequestContext;
let superAdmin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let siteId: string;
const claude = createClaudeStandIn();
const calls = claude.calls;

const QUIZ_Q = { questionHi: 'सवाल', questionEn: 'What was launched?', options: [{ hi: 'अ', en: 'A new scheme' }, { hi: 'ब', en: 'A new tax' }, { hi: 'स', en: 'A new airport' }, { hi: 'द', en: 'A new ministry' }], correctIndex: 0, explanationHi: 'व्याख्या', explanationEn: 'The article says a new scheme was launched.' };
const DRAFT = {
  titleHi: 'नई योजना शुरू', titleEn: 'New scheme launched',
  bodyHi: 'सरकार ने आज एक नई योजना शुरू की।', bodyEn: 'The government launched a new scheme today.',
  category: 'Schemes', source: 'PIB press release, 31 Dec 2026',
  quiz: Array(5).fill(QUIZ_Q),
};
claude.respond((body) => (wantsFields(body).includes('quiz') ? { content: [json(DRAFT)] } : { content: [text('not used')] }));

async function setSwitch(ctx: APIRequestContext, key: string, enabled: boolean) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': token }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
const signedIn = async (context: BrowserContext, ctx: APIRequestContext) => context.addCookies((await ctx.storageState()).cookies);
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};

test.describe.configure({ mode: 'serial' });
test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, actionTimeout: 15_000 });
test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  const res = await admin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'content-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res.ok(), await res.text()).toBe(true);
  reviewer = await request.newContext();
  const res2 = await reviewer.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'reviewer@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res2.ok(), await res2.text()).toBe(true);
  superAdmin = await request.newContext();
  const res3 = await superAdmin.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' } });
  expect(res3.ok(), await res3.text()).toBe(true);
  before = ((await (await superAdmin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEY.includes(f.key));
  for (const key of KEY) await setSwitch(superAdmin, key, true);
  await prisma.currentAffair.deleteMany({ where: { titleEn: DRAFT.titleEn } }); // leftovers from a previous failed run
  const site = await prisma.officialSite.create({ data: { domain: 'pib.gov.in', nameHi: 'पीआईबी', nameEn: 'PIB', active: true } });
  siteId = site.id;
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(superAdmin, f.key, f.enabled);
  await prisma.officialSite.delete({ where: { id: siteId } }).catch(() => undefined);
  await admin?.dispose();
  await reviewer?.dispose();
  await superAdmin?.dispose();
  await claude.close();
});
test.beforeEach(() => claude.reset());

test('a staff member generates today\'s draft, reviews its quiz, submits, and a reviewer publishes it — the quiz then shows on the public page', async ({ page, context }) => {
  await signedIn(context, admin);
  await page.goto('/en/admin/current-affairs');
  await page.getByRole('button', { name: "Generate today's draft (AI)" }).click();
  await expect(page.getByText('New scheme launched')).toBeVisible();
  await expect(page.getByText('AI', { exact: true })).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0].tools?.[0]?.allowed_domains).toContain('pib.gov.in');

  // The manager opens the quiz preview by default right after a draft is made.
  await expect(page.getByRole('button', { name: /Hide quiz/ })).toBeVisible();
  await expect(page.getByText('What was launched?').first()).toBeVisible();
  await expect(page.getByText('A. A new scheme (correct)').first()).toBeVisible();
  await shot(page, 'au08-draft-with-quiz');

  const row = page.getByRole('row').filter({ hasText: 'New scheme launched' });
  await row.getByRole('button', { name: 'Submit' }).click();
  await expect(row.getByText('SUBMITTED')).toBeVisible();

  const reviewerContext = await context.browser()!.newContext();
  const reviewerPage = await reviewerContext.newPage();
  await signedIn(reviewerContext, reviewer);
  await reviewerPage.goto('/en/admin/current-affairs');
  await reviewerPage.getByRole('row').filter({ hasText: 'New scheme launched' }).getByRole('button', { name: 'Approve & Publish' }).click();
  await expect(reviewerPage.getByRole('row').filter({ hasText: 'New scheme launched' }).getByText('PUBLISHED')).toBeVisible();
  const id = await prisma.currentAffair.findFirstOrThrow({ where: { titleEn: 'New scheme launched' }, select: { id: true } }).then((r: { id: string }) => r.id);
  await reviewerContext.close();

  await page.goto(`${WEB}/en/current-affairs/${id}`);
  await expect(page.getByText("Today's quiz")).toBeVisible();
  await page.getByRole('button', { name: /A\. A new scheme/ }).first().click();
  await expect(page.getByText('The article says a new scheme was launched.').first()).toBeVisible();
  await shot(page, 'au08-public-quiz');

  await prisma.currentAffair.delete({ where: { id } });
});

test('with the switch off, the "Generate" button disappears — nothing else on the page changes', async ({ page, context }) => {
  await setSwitch(superAdmin, 'ai_current_affairs_drafts', false);
  try {
    await signedIn(context, admin);
    await page.goto('/en/admin/current-affairs');
    await expect(page.getByRole('button', { name: /Generate today/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Current Affairs', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create draft' })).toBeVisible();
    expect(calls).toHaveLength(0);
    await shot(page, 'au08-switch-off');
  } finally {
    await setSwitch(superAdmin, 'ai_current_affairs_drafts', true);
  }
});
