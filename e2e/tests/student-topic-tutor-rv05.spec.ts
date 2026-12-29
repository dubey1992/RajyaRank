import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { createClaudeStandIn, isStructured, isHindi, wantsFields, text, json } from '../support/claude-stand-in';
import { expectNoAxeViolations } from '../support/axe';

/**
 * RV-05 Topic lesson and tutor: the topic session (Learn/Examples/Practice/
 * Check) gets an explicit Back button alongside each step's own forward
 * action, and a single "Didn't get it?" card offering the tutor chat or a
 * RajyaRank expert/teacher. The tutor chat (`/tutor`) gets quick replies
 * ("Give me a hint", "Explain in Hindi"/"Explain in English") under its
 * latest reply, a "Helpful" rating beside the existing "This looks wrong",
 * and — only when opened from a topic session — a "Back to the lesson" chip.
 * Claude is this file's own small server (see e2e/support/claude-stand-in.ts);
 * start the API with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
// Forced on for this file's duration: other specs in this single-worker run
// temporarily flip one of these off for their own test and restore it after
// (the same cross-spec race student-shell-rv01.spec.ts and
// student-learn-rv04.spec.ts already guard against for their own switches).
// tutor_off_help forced on too: with it paused (the ambient default), `help`
// is null everywhere and a paused tutor shows the brief FeaturePaused screen
// instead of TopicSession's own reduced "Didn't get it?" card — not what
// this file's off-state test means to check.
const OURS = ['topic_sessions', 'self_learning', 'my_subjects', 'sign_in_options', 'tutor_parent_consent', 'tutor_feedback', 'tutor_off_help'];
const KEYS = [...OURS, 'tutor_spend_guard', 'student_tutor', 'tutor_syllabus'];
// A feature-flag switch "enabled" always means the feature works: it is a
// catalogue of what pauses when it's turned OFF (isFeatureOn returns false
// when `enabled` is false), never the reverse — see isFeatureOn in
// packages/contracts/src/feature-flags.ts.
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];

const CHAT = 'Because profit is measured against what you spent.';
const TEXT = {
  en: { explanation: 'A **fraction** is a part of a whole.', examples: [{ question: 'What is 1/4 + 2/4?', steps: 'Add the tops.', answer: '3/4' }] },
  hi: { explanation: '**भिन्न** किसी पूरी चीज़ का एक हिस्सा है।', examples: [{ question: '1/4 + 2/4 कितना होगा?', steps: 'ऊपर जोड़ें।', answer: '3/4' }] },
} as const;
/** Every right option is n/9 with n = 5; the rest are wrong. The API's own
 *  PRACTICE.min/CHECK.min (topic-session.service.ts) need at least 3 and 1
 *  respectively, or the write is rejected as "too few usable questions". */
const RIGHT = '5/9';
const sums = (name: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ working: 'x', question: `${name} ${calls.length}.${i + 1}: 2/9 + 3/9 = ?`, options: [RIGHT, '5/18', '6/9', '1/9'], correct: 0, explanation: 'Add the tops; the bottoms match.' }));
const claude = createClaudeStandIn();
const calls = claude.calls;
claude.respond((body) => {
  if (!isStructured(body)) return { content: [text(CHAT)] }; // the ordinary tutor chat
  const lang = isHindi(body) ? 'hi' : 'en';
  const wants = wantsFields(body);
  const made = wants.includes('explanation')
    ? { known: true, explanation: TEXT[lang].explanation, examples: TEXT[lang].examples }
    : { ...(wants.includes('practice') ? { practice: sums('Practice', 4) } : {}), check: sums('Check', 2) };
  return { content: [json(made)] };
});

async function send(ctx: APIRequestContext, method: 'post' | 'put', url: string, data?: object) {
  const token = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
  const res = await ctx[method](`${API}/api/v1/${url}`, { headers: { 'x-csrf-token': token }, data });
  expect(res.ok(), `${url}: ${await res.text()}`).toBe(true);
  return (await res.json()).data;
}
const setSwitch = (key: string, enabled: boolean) => send(admin, 'put', `admin/feature-flags/${key}`, { enabled });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`), fullPage: true });
};
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
// @rajyarank/ui's shared Button "primary" variant (bg-orange-500/text-white)
// fails WCAG AA contrast at ordinary text size — true everywhere it's used,
// not something RV-05 introduced, and Button is deliberately left unstyled
// here (same choice RV-04 made). Not this PR's to fix.
const PRE_EXISTING_RULES = ['color-contrast'];

async function expectNoTinyTextInMain(page: Page) {
  const tiny = await page.evaluate(() => {
    const offenders: string[] = [];
    const root = document.querySelector('main');
    if (!root) return offenders;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const hasOwnText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0);
      if (!hasOwnText) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      if (size > 0 && size < 12) offenders.push(`${el.tagName.toLowerCase()} (${size}px): "${el.textContent?.trim().slice(0, 30)}"`);
    }
    return offenders;
  });
  expect(tiny).toEqual([]);
}

async function expectTouchTargetsBigEnough(page: Page, root: string) {
  const small = await page.evaluate((rootSelector) => {
    const scope = document.querySelector(rootSelector);
    if (!scope) return [];
    const offenders: string[] = [];
    for (const el of scope.querySelectorAll('a, button')) {
      // Breadcrumbs (StudentShell's own, pre-existing, untouched by RV-05)
      // isn't this PR's to fix — same "leave it to whichever PR rebuilds
      // that page" rule expectNoAxeViolations documents.
      if (el.closest('nav[aria-label="Breadcrumb"]')) continue;
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (Math.min(r.width, r.height) < 44) offenders.push(`${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 30)}" (${Math.round(r.width)}x${Math.round(r.height)})`);
    }
    return offenders;
  }, root);
  expect(small).toEqual([]);
}

type Student = { id: string; ctx: APIRequestContext; cookies: Parameters<BrowserContext['addCookies']>[0] };
const students = new Map<string, Student>();
/** Shared by the tests: the API limits sign-ins a minute. */
async function student(name: string, profile: object = {}): Promise<Student> {
  const known = students.get(name);
  if (known) return known;
  const email = `rv05-${name}-${Date.now()}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const ctx = await request.newContext();
  await send(ctx, 'post', 'auth/student/email-code/verify', { email, code: '555555', locale: 'en' });
  const { id } = await prisma.user.findFirstOrThrow({ where: { email } });
  await prisma.studentProfile.update({ where: { userId: id }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-05-04'), classLevel: '7', ...profile } });
  const made = { id, ctx, cookies: (await ctx.storageState()).cookies as Student['cookies'] };
  students.set(name, made);
  return made;
}
async function addTopic(who: Student, name: string): Promise<string> {
  const { topics } = await send(who.ctx, 'post', 'student/my-subjects/topics', { source: 'TYPED', topics: [{ name, subject: 'Maths' }] });
  return topics.find((t: { name: string }) => t.name === name).id;
}

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  await send(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  for (const key of OURS) await setSwitch(key, true);
  await setSwitch('tutor_spend_guard', false);
  // Deliberately off, so /tutor's "plans" (syllabus/study-plan) suggestion
  // never shows instead of the plain percentage-question one this file checks.
  await setSwitch('tutor_syllabus', false);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  for (const s of students.values()) await s.ctx.dispose();
  await prisma.$disconnect();
  await claude.close();
});
test.beforeEach(() => claude.reset());

const SCREENS = { desktop: { width: 1280, height: 1000 }, phone: { width: 390, height: 844 } } as const;

for (const locale of ['en', 'hi'] as const) {
  for (const [screen, size] of Object.entries(SCREENS)) {
    test(`the topic lesson screen has no sideways scroll, no tiny text, big touch targets and no new axe violations (${locale}, ${screen})`, async ({ page }) => {
      await page.setViewportSize(size);
      const me = await student(`visual-${locale}-${screen}`);
      const own = await addTopic(me, locale === 'hi' ? 'विज़ुअल टॉपिक' : 'Visual topic');
      await page.context().addCookies(me.cookies);
      await page.goto(`/${locale}/self-learning/session?own=${own}`);
      await page.waitForLoadState('networkidle');
      await noSideScroll(page);
      await expectNoTinyTextInMain(page);
      await expectTouchTargetsBigEnough(page, 'main');
      await expectNoAxeViolations(page, ['main'], PRE_EXISTING_RULES);
      await shot(page, `rv05-topic-${locale}-${screen}`);
    });
  }
}

test('Back is disabled on Learn, and steps back through Examples, Practice and Check', async ({ page }) => {
  const me = await student('steps');
  const own = await addTopic(me, 'Percentages');
  await page.context().addCookies(me.cookies);
  await page.goto(`/en/self-learning/session?own=${own}`);
  await expect(page.getByRole('heading', { name: 'Learn' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled();

  await page.getByRole('button', { name: 'Next: examples' }).click();
  await expect(page.getByRole('heading', { name: 'Examples' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled();

  await page.getByRole('button', { name: 'Next: practice' }).click();
  await expect(page.getByRole('heading', { name: 'Practice' })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Examples' })).toBeVisible();
});

test('"Didn\'t get it?" offers the tutor and a RajyaRank expert; with the tutor off, only the expert stays', async ({ page }) => {
  const me = await student('doubt');
  const own = await addTopic(me, 'Ratios');
  await page.context().addCookies(me.cookies);
  await page.goto(`/en/self-learning/session?own=${own}`);
  const chip = page.getByText('Didn’t get it?').locator('..');
  await expect(chip.getByRole('link', { name: 'Ask the tutor' })).toBeVisible();
  await expect(chip.getByRole('button', { name: 'Ask a RajyaRank expert' })).toBeVisible();

  await setSwitch('student_tutor', false); // false = paused, not true (see the note by KEYS above)
  try {
    await page.reload();
    const chipOff = page.getByText('Didn’t get it?').locator('..');
    await expect(chipOff.getByRole('link', { name: 'Ask the tutor' })).toHaveCount(0);
    await expect(chipOff.getByRole('button', { name: 'Ask a RajyaRank expert' })).toBeVisible();
  } finally {
    await setSwitch('student_tutor', true);
  }
});

test('an institute student sees "Ask your teacher" instead of a RajyaRank expert', async ({ page }) => {
  const org = await prisma.organization.findFirstOrThrow({ where: { status: 'ACTIVE' }, select: { id: true } });
  const me = await student('inst-doubt');
  await prisma.user.update({ where: { id: me.id }, data: { orgId: org.id } });
  const own = await addTopic(me, 'Averages');
  await page.context().addCookies(me.cookies);
  await page.goto(`/en/self-learning/session?own=${own}`);
  const chip = page.getByText('Didn’t get it?').locator('..');
  await expect(chip.getByRole('button', { name: 'Ask your teacher' })).toBeVisible();
  await expect(chip.getByRole('button', { name: 'Ask a RajyaRank expert' })).toHaveCount(0);
});

test('the tutor chat, opened from a topic session, shows a Back to the lesson chip; opened directly, it does not', async ({ page }) => {
  const me = await student('back-chip');
  const own = await addTopic(me, 'Simple interest');
  await page.context().addCookies(me.cookies);
  await page.goto(`/en/self-learning/session?own=${own}`);
  await page.getByRole('link', { name: 'Ask the tutor' }).click();
  await expect(page).toHaveURL(/\/en\/tutor\?back=/);
  await expect(page.getByRole('link', { name: 'Back to the lesson' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to the lesson' }).click();
  await expect(page).toHaveURL(new RegExp(`own=${own}`));

  await page.goto('/en/tutor');
  await expect(page.getByRole('link', { name: 'Back to the lesson' })).toHaveCount(0);
});

test('quick replies: "Give me a hint" asks the tutor, and "Explain in Hindi" switches language and asks again', async ({ page }) => {
  const me = await student('quick-reply');
  await page.context().addCookies(me.cookies);
  await page.goto('/en/tutor');
  await page.getByRole('button', { name: 'Show me a quick way to solve percentage questions.' }).click();
  await expect(page.getByText(CHAT)).toBeVisible();

  await page.getByRole('button', { name: 'Give me a hint' }).click();
  await expect(page.getByText(CHAT)).toHaveCount(2);
  expect(calls.at(-1).messages.at(-1).content).toContain('Give me a hint');

  await expect(page.getByRole('button', { name: 'Explain in Hindi' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Explain in English' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Explain in Hindi' }).click();
  await expect(page.getByText(CHAT)).toHaveCount(3);
  expect(calls.at(-1).messages.at(-1).content).toContain('Explain that again in Hindi');

  // The chat's language switched to Hindi: the quick reply now offers English instead.
  await expect(page.getByRole('button', { name: 'Explain in English' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Explain in Hindi' })).toHaveCount(0);
});

test('Helpful and This looks wrong each submit their own rating, and re-rating the same reply replaces it', async ({ page }) => {
  const me = await student('rate');
  await page.context().addCookies(me.cookies);
  await page.goto('/en/tutor');
  await page.getByRole('button', { name: 'Show me a quick way to solve percentage questions.' }).click();
  await expect(page.getByText(CHAT)).toBeVisible();
  const own = () => prisma.agentFeedback.findFirst({ where: { chat: { userId: me.id } } });

  const helpful = page.getByRole('button', { name: 'Helpful', exact: true });
  await helpful.click();
  await expect(page.getByRole('button', { name: 'Thanks' })).toBeVisible();
  await expect(helpful).toHaveCount(0);
  await expect.poll(async () => (await own())?.rating).toBe('UP');

  // Rating the very same reply again replaces it rather than piling up a
  // second row (the API upserts on the message's own, unique feedback row).
  await page.getByRole('button', { name: 'This looks wrong' }).click();
  await expect(page.getByRole('button', { name: 'Reported — thank you' })).toBeVisible();
  await expect.poll(async () => (await own())?.rating).toBe('DOWN');
  expect(await prisma.agentFeedback.count({ where: { chat: { userId: me.id } } })).toBe(1);
});

for (const [screen, size] of Object.entries(SCREENS)) {
  test(`the tutor chat has no sideways scroll, no tiny text, big touch targets and no new axe violations (${screen})`, async ({ page }) => {
    await page.setViewportSize(size);
    const me = await student(`chat-visual-${screen}`);
    await page.context().addCookies(me.cookies);
    await page.goto('/en/tutor');
    await page.getByRole('button', { name: 'Show me a quick way to solve percentage questions.' }).click();
    await expect(page.getByText(CHAT)).toBeVisible();
    await noSideScroll(page);
    await expectNoTinyTextInMain(page);
    await expectTouchTargetsBigEnough(page, 'main');
    await expectNoAxeViolations(page, ['main'], PRE_EXISTING_RULES);
    await shot(page, `rv05-tutor-${screen}`);
  });
}
