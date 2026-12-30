import path from 'node:path';
import { expect, request, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { createClaudeStandIn, isStructured, isHindi, wantsFields, text, json } from '../support/claude-stand-in';
import { expectNoAxeViolations } from '../support/axe';

/** OL-05: a topic opens a session with Learn, Examples, Practice and Check.
 *  Claude is this file's own small server, so nothing is ever sent out: start
 *  the API with ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556.
 *  555555 is accepted as a code on a local API only. Run with DATABASE_URL set
 *  to the database the API uses. Set SHOTS to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const OURS = ['topic_sessions', 'self_learning', 'my_subjects', 'sign_in_options', 'tutor_parent_consent'];
const KEYS = [...OURS, 'tutor_spend_guard'];
let admin: APIRequestContext;
let before: { key: string; enabled: boolean }[];
let fail = false;
const CHAT = 'Hello from the ordinary tutor chat.';

const TEXT = {
  en: {
    explanation: 'A **fraction** is a part of a whole.\n\n- The bottom number says how many equal parts there are.\n- The top number says how many you take.\n\nThe usual mistake is adding the bottom numbers.',
    examples: [{ question: 'What is 1/4 + 2/4?', steps: 'The bottoms are the same.\nAdd the tops: 1 + 2 = 3', answer: '3/4' }, { question: 'What is 1/2 + 1/4?', steps: 'Change 1/2 to 2/4\n2/4 + 1/4 = 3/4', answer: '3/4' }],
    why: 'The bottoms are the same, so add the tops.',
  },
  hi: {
    explanation: '**भिन्न** किसी पूरी चीज़ का एक हिस्सा है।\n\n- नीचे की संख्या बताती है कि कुल कितने बराबर हिस्से हैं।\n- ऊपर की संख्या बताती है कि आपने कितने लिए।',
    examples: [{ question: '1/4 + 2/4 कितना होगा?', steps: 'नीचे की संख्या एक जैसी है।\nऊपर जोड़ें: 1 + 2 = 3', answer: '3/4' }],
    why: 'नीचे की संख्या एक जैसी है, इसलिए ऊपर जोड़ें।',
  },
};
/** Every right option is n/9 with n = 5; the rest are wrong. */
const RIGHT = '5/9';
// AU-07 — fixed replies for a revision sheet request (wants 'flashcards', not
// 'explanation' or 'practice'/'check'), built only from TEXT's own facts.
const SHEET = {
  en: { notes: '- A fraction is a part of a whole.\n- The bottom number is how many equal parts.', flashcards: [{ front: 'What is a fraction?', back: 'A part of a whole.' }, { front: '1/4 + 2/4 = ?', back: '3/4' }, { front: 'What do you add when the bottoms match?', back: 'The top numbers.' }, { front: 'What must the bottom numbers be?', back: 'The same.' }], onePage: 'Fractions are parts of a whole. Same bottom numbers add directly: 1/4 + 2/4 = 3/4.' },
  hi: { notes: '- भिन्न किसी पूरी चीज़ का एक हिस्सा है।\n- नीचे की संख्या बताती है कि कुल कितने हिस्से हैं।', flashcards: [{ front: 'भिन्न क्या है?', back: 'पूरी चीज़ का एक हिस्सा।' }, { front: '1/4 + 2/4 = ?', back: '3/4' }, { front: 'नीचे एक जैसी हो तो क्या जोड़ें?', back: 'ऊपर की संख्याएँ।' }, { front: 'नीचे की संख्या कैसी होनी चाहिए?', back: 'एक जैसी।' }], onePage: 'भिन्न किसी पूरी चीज़ का हिस्सा है। नीचे एक जैसी हो तो सीधे जोड़ें: 1/4 + 2/4 = 3/4।' },
} as const;
const sums = (lang: 'hi' | 'en', name: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ working: 'x', question: `${name} ${calls.length}.${i + 1}: 2/9 + 3/9 ${lang === 'hi' ? 'कितना होगा?' : '= ?'}`, options: [RIGHT, '5/18', '6/9', '1/9'], correct: 0, explanation: TEXT[lang].why }));
const claude = createClaudeStandIn();
const calls = claude.calls;
claude.respond((body) => {
  const stopReason = fail ? 'max_tokens' : 'end_turn';
  if (!isStructured(body)) return { content: [text(CHAT)], stopReason }; // the ordinary tutor chat
  const lang = isHindi(body) ? 'hi' : 'en';
  const wants = wantsFields(body);
  if (wants.includes('flashcards')) return { content: [fail ? text('not json') : json(SHEET[lang])], stopReason };
  const made = wants.includes('explanation')
    ? { known: true, explanation: TEXT[lang].explanation, examples: TEXT[lang].examples }
    : { ...(wants.includes('practice') ? { practice: sums(lang, lang === 'hi' ? 'अभ्यास' : 'Practice', 4) } : {}), check: sums(lang, lang === 'hi' ? 'जाँच' : 'Check', 2) };
  return { content: [fail ? text('{"kno') : json(made)], stopReason };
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

type Student = { id: string; ctx: APIRequestContext; cookies: Parameters<BrowserContext['addCookies']>[0] };
const students = new Map<string, Student>();
/** Shared by the tests: the API limits sign-ins a minute, and a student has
 *  five free questions a day. */
async function student(name: string, profile: object = {}): Promise<Student> {
  const known = students.get(name);
  if (known) return known;
  const email = `ol05-${name}-${Date.now()}@example.com`;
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
async function answer(page: Page, option: string, button: string) {
  for (const group of await page.getByRole('group').all()) await group.getByRole('radio', { name: option, exact: true }).check();
  await page.getByRole('button', { name: button }).click();
}
const bank = () => Promise.all([prisma.question.count(), prisma.questionVersion.count()]);

test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000, viewport: { width: 390, height: 844 } });
test.beforeAll(async () => {
  await claude.listen(4556);
  admin = await request.newContext();
  await send(admin, 'post', 'auth/staff/login', { workEmail: 'super-admin@rajyarank.dev', password: process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1' });
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => KEYS.includes(f.key));
  for (const key of OURS) await setSwitch(key, true);
  await setSwitch('tutor_spend_guard', false);
});
test.afterAll(async () => {
  for (const f of before ?? []) await setSwitch(f.key, f.enabled);
  await admin?.dispose();
  for (const s of students.values()) await s.ctx.dispose();
  await prisma.$disconnect();
  await claude.close();
});
test.beforeEach(() => {
  claude.reset();
  fail = false;
});

const W = {
  en: { topic: 'Adding fractions', learn: 'Learn Adding fractions', ai: 'This explanation is from the AI tutor. Check it with your textbook.', examples: 'Next: examples', practice: 'Next: practice', mark: 'Check my answers', check: 'Next: check', done: 'Topic done. Well done!', saved: 'See the saved test and your results', last: 'Your last result: 0/4', right: 'Right answer: 5/9', expert: 'Ask a RajyaRank expert' },
  hi: { topic: 'भिन्न जोड़ना', learn: 'भिन्न जोड़ना सीखें', ai: 'यह AI ट्यूटर ने समझाया है। इसे अपनी किताब से मिला लें।', examples: 'आगे: उदाहरण', practice: 'आगे: अभ्यास', mark: 'जवाब जाँचें', check: 'आगे: जाँच', done: 'टॉपिक पूरा हुआ। बहुत बढ़िया!', saved: 'सेव किया टेस्ट और नतीजा देखें', last: 'पिछला नतीजा: 0/4', right: 'सही जवाब: 5/9', expert: 'RajyaRank विशेषज्ञ से पूछें' },
} as const;
for (const locale of ['en', 'hi'] as const) {
  test(`a topic is learned, practised and checked in one session (${locale})`, async ({ page }) => {
    const w = W[locale];
    const me = await student('whole');
    await addTopic(me, w.topic);
    const was = await bank();
    await page.context().addCookies(me.cookies);
    await page.goto(`/${locale}/my-subjects`);
    await page.getByRole('link', { name: w.learn }).click();
    await expect(page.getByRole('heading', { name: w.topic })).toBeVisible();
    await expect(page.getByText(w.ai)).toBeVisible();
    await expect(page.getByRole('button', { name: w.expert })).toBeVisible();
    await noSideScroll(page);
    await shot(page, `learn-${locale}`);

    await page.getByRole('button', { name: w.examples }).click();
    await expect(page.getByText(TEXT[locale].examples[0]!.question)).toBeVisible();
    await noSideScroll(page);
    await shot(page, `examples-${locale}`);

    await page.getByRole('button', { name: w.practice }).click();
    await expect(page.getByRole('group')).toHaveCount(4);
    await page.getByRole('button', { name: w.mark }).click();
    await expect(page.locator('p[role=alert]')).toBeVisible(); // nothing chosen yet
    await answer(page, '5/18', w.mark);
    await expect(page.getByText(TEXT[locale].why)).toHaveCount(4);
    await noSideScroll(page);
    await shot(page, `practice-${locale}`);
    const saved = (await page.getByRole('link', { name: w.saved }).getAttribute('href'))!;

    await page.getByRole('button', { name: w.check }).click();
    await expect(page.getByRole('group')).toHaveCount(2);
    if (locale === 'en') {
      // A wrong answer: the topic comes back, and can be tried again at once.
      await answer(page, '1/9', w.mark);
      await expect(page.getByText(/This topic comes back on/)).toBeVisible();
      await shot(page, 'check-wrong-en');
      await page.getByRole('button', { name: 'Check again with new questions' }).click();
      await expect(page.getByRole('button', { name: w.mark })).toBeVisible();
    }
    await answer(page, RIGHT, w.mark);
    await expect(page.getByText(w.done)).toBeVisible();
    await noSideScroll(page);
    await shot(page, `done-${locale}`);
    expect(calls).toHaveLength(locale === 'en' ? 3 : 2);
    expect(await prisma.customTopic.count({ where: { studentId: me.id, name: w.topic, planItems: { some: { status: 'PENDING' } } } })).toBe(0);
    expect(await bank()).toEqual(was);
    expect(await prisma.personalQuiz.count({ where: { studentId: me.id } })).toBe(locale === 'en' ? 1 : 2);

    // The practice is an ordinary test of theirs, with its results.
    const session = page.url();
    await page.goto(`/${locale}/my-quizzes`);
    await page.locator(`a[href="${saved}"]`).first().click();
    await expect(page.getByRole('heading', { name: w.last })).toBeVisible();
    await expect(page.getByText(w.right)).toHaveCount(4);
    await noSideScroll(page);
    await shot(page, `saved-${locale}`);
    await page.goto(session);
    await expect(page.getByText(w.ai)).toBeVisible();

    // Coming back costs nothing.
    await page.reload();
    await expect(page.getByText(w.ai)).toBeVisible();
    expect(calls).toHaveLength(locale === 'en' ? 3 : 2);
  });
}

test('a re-test that is due opens on its check from Revision', async ({ page }) => {
  const me = await student('whole');
  await prisma.mistakeRetest.updateMany({ where: { studentId: me.id }, data: { nextDueAt: new Date(Date.now() - 1000) } });
  await page.context().addCookies(me.cookies);
  await page.goto('/en/revision');
  await page.getByRole('link', { name: /Take the re-test now/ }).click();
  await expect(page.getByText('You learned this earlier. See if you still remember it.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start the re-test' })).toBeVisible();
  expect(calls).toHaveLength(0); // the student starts it
  await shot(page, 'retest-en');
});

test('RajyaRank’s own lesson comes first when there is one', async ({ page }) => {
  const lesson = await prisma.lesson.findFirstOrThrow({
    where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' }, topic: { deletedAt: null, chapter: { deletedAt: null, subject: { deletedAt: null, course: { orgId: null, status: 'ACTIVE', deletedAt: null } } } } },
    include: { currentVersion: true },
  });
  const siblings = await prisma.lesson.findMany({ where: { topicId: lesson.topicId }, select: { id: true, freePreview: true } });
  await prisma.lesson.updateMany({ where: { topicId: lesson.topicId }, data: { freePreview: false } });
  await prisma.lesson.update({ where: { id: lesson.id }, data: { freePreview: true } });
  try {
    const me = await student('second');
    await page.context().addCookies(me.cookies);
    await page.goto(`/en/self-learning/session?topic=${lesson.topicId}`);
    await expect(page.getByRole('link', { name: /RajyaRank lesson/ })).toHaveAttribute('href', `/en/learn/${lesson.id}`);
    await expect(page.getByText(/to go with RajyaRank’s lesson/)).toBeVisible();
    await expect(page.getByText(W.en.ai)).toHaveCount(0);
    expect(calls[0].messages[0].content).toContain('RajyaRank lesson: ');
    await shot(page, 'lesson-en');
  } finally {
    for (const s of siblings) await prisma.lesson.update({ where: { id: s.id }, data: { freePreview: s.freePreview } });
  }
});

test('when the tutor fails, the student can try again or ask a person', async ({ page }) => {
  const me = await student('second');
  const own = await addTopic(me, 'Decimals');
  await page.context().addCookies(me.cookies);
  fail = true;
  await page.goto(`/en/self-learning/session?own=${own}`);
  await expect(page.getByText(/couldn’t prepare this/)).toBeVisible();
  await shot(page, 'failed-en');
  await page.getByRole('button', { name: W.en.expert }).first().click();
  await expect(page.getByRole('dialog').locator('textarea')).toHaveValue('Decimals (Maths): ');
  await page.keyboard.press('Escape');
  fail = false;
  await page.goto(`/en/self-learning/session?own=${own}`);
  await expect(page.getByText(W.en.ai)).toBeVisible();
});

test('a child waits for the parent before anything is asked', async ({ page }) => {
  const child = await student('child', { classLevel: '1', isMinor: true, dateOfBirth: new Date('2020-05-04') });
  const own = await addTopic(child, 'Counting to 20');
  await page.context().addCookies(child.cookies);
  await page.goto(`/en/self-learning/session?own=${own}`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('button', { name: /Practice/ })).toHaveCount(0);
  await shot(page, 'parent-en');
  expect(calls).toHaveLength(0);
});

test('AU-04: with adaptive_mastery on, a wrong check comes back in 1 day, not 3, and the next check follows that', async ({ page }) => {
  const me = await student('mastery');
  const own = await addTopic(me, 'Ratios');
  await setSwitch('adaptive_mastery', true);
  try {
    await page.context().addCookies(me.cookies);
    await page.goto(`/en/self-learning/session?own=${own}`);
    // A new topic always starts at Learn, then Examples — see TopicSession's
    // own startAt()/go(): Practice only shows once those two are stepped past.
    await expect(page.getByRole('button', { name: W.en.examples })).toBeVisible();
    await page.getByRole('button', { name: W.en.examples }).click();
    await expect(page.getByRole('button', { name: W.en.practice })).toBeVisible();
    await page.getByRole('button', { name: W.en.practice }).click();
    // The questions are fetched asynchronously — wait for them to actually
    // render before answer() queries for groups, or it races the write().
    await expect(page.getByRole('group')).toHaveCount(4);
    await answer(page, RIGHT, W.en.mark);
    await page.getByRole('button', { name: W.en.check }).click();
    await expect(page.getByRole('group')).toHaveCount(2);
    await answer(page, '1/9', W.en.mark);
    await expect(page.getByText(/This topic comes back on/)).toBeVisible();
    await shot(page, 'mastery-wrong-en');

    // AU-04's first checkpoint is 1 day away, not the old 3.
    const retest = await prisma.mistakeRetest.findFirstOrThrow({ where: { topicSession: { studentId: me.id, customTopicId: own } } });
    expect(retest.stage).toBe('DAY_1');
    expect(retest.nextDueAt.getTime() - retest.wrongAt.getTime()).toBeLessThan(1.1 * 86_400_000);

    // Trying again straight away (not yet due) regenerates the check — AU-04
    // follows the student's just-shown mistake and skews it easier.
    await page.getByRole('button', { name: 'Check again with new questions' }).click();
    await expect(page.getByRole('button', { name: W.en.mark })).toBeVisible();
    expect(calls.at(-1)!.system).toContain('recently got this topic wrong');
  } finally {
    await setSwitch('adaptive_mastery', false);
  }
});

test('with the switch off, everything is as it was', async ({ page }) => {
  const me = await student('second');
  await setSwitch('topic_sessions', false);
  try {
    await page.context().addCookies(me.cookies);
    await page.goto('/en/my-subjects');
    // Not getByText('Decimals') — RV-04's subject card also shows "Next: Decimals", so the
    // plain topic name now appears twice on this page by design; the topic row itself is
    // the one with an Edit action.
    await expect(page.getByRole('button', { name: 'Edit Decimals' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Learn Decimals' })).toHaveCount(0);
    const own = (await prisma.customTopic.findFirstOrThrow({ where: { studentId: me.id, name: 'Decimals' } })).id;
    await page.goto(`/en/self-learning/session?own=${own}`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('navigation', { name: 'Steps' })).toHaveCount(0);
    expect(calls.every((c) => !c.output_config?.format)).toBe(true);
    await shot(page, 'off-en');
  } finally {
    await setSwitch('topic_sessions', true);
  }
});

/** Walks a brand-new topic straight to "done", answering every check right
 *  first try — AU-07's revision sheet only ever shows once a topic is done. */
async function finishTopic(page: Page, me: Student, topicName: string, locale: 'en' | 'hi' = 'en'): Promise<string> {
  const w = W[locale];
  const own = await addTopic(me, topicName);
  await page.context().addCookies(me.cookies);
  await page.goto(`/${locale}/self-learning/session?own=${own}`);
  await expect(page.getByRole('button', { name: w.examples })).toBeVisible();
  await page.getByRole('button', { name: w.examples }).click();
  await page.getByRole('button', { name: w.practice }).click();
  await expect(page.getByRole('group')).toHaveCount(4);
  await answer(page, RIGHT, w.mark);
  await page.getByRole('button', { name: w.check }).click();
  await expect(page.getByRole('group')).toHaveCount(2);
  await answer(page, RIGHT, w.mark);
  await expect(page.getByText(w.done)).toBeVisible();
  return own;
}

test('AU-07: a revision sheet is made from the done topic’s own Learn content, and kept across a reload', async ({ page }) => {
  await setSwitch('ai_revision_notes', true);
  try {
    const me = await student('revision');
    await finishTopic(page, me, 'Ratios for revision');

    await page.getByRole('button', { name: 'Make a revision sheet' }).click();
    await expect(page.getByText('A fraction is a part of a whole.')).toBeVisible();
    await shot(page, 'revision-sheet-notes-en');

    await page.getByRole('tab', { name: 'Flashcards' }).click();
    await expect(page.getByText('What is a fraction?')).toBeVisible();
    await page.getByText('What is a fraction?').click();
    await expect(page.getByText('A part of a whole.')).toBeVisible();
    await shot(page, 'revision-sheet-flashcards-en');

    await page.getByRole('tab', { name: 'One-page sheet' }).click();
    await expect(page.getByText(SHEET.en.onePage)).toBeVisible();

    // Coming back reads the sheet already made — no new call, no regenerate button.
    const before = calls.length;
    await page.reload();
    await expect(page.getByText('For revision')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Make a revision sheet' })).toHaveCount(0);
    expect(calls).toHaveLength(before);
  } finally {
    await setSwitch('ai_revision_notes', false);
  }
});

test('AU-07: with the switch off, no revision-sheet button appears, and nothing else changes', async ({ page }) => {
  const me = await student('revision-off');
  await finishTopic(page, me, 'Decimals for revision off');
  await expect(page.getByRole('button', { name: /revision sheet/i })).toHaveCount(0);
  expect(calls.some((c) => wantsFields(c).includes('flashcards'))).toBe(false);
});

test('AU-07: renders in Hindi with no new axe violations', async ({ page }) => {
  await setSwitch('ai_revision_notes', true);
  try {
    const me = await student('revision-hi');
    await finishTopic(page, me, 'भिन्न जोड़ना रिवीज़न', 'hi');
    await page.getByRole('button', { name: 'रिवीज़न शीट बनाएँ' }).click();
    await expect(page.getByText('भिन्न किसी पूरी चीज़ का एक हिस्सा है।')).toBeVisible();
    await noSideScroll(page);
    await expectNoAxeViolations(page, ['[data-testid="revision-sheet"]']);
    await shot(page, 'revision-sheet-hi');
  } finally {
    await setSwitch('ai_revision_notes', false);
  }
});
