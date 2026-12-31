import path from 'node:path';
import { test, expect, type APIRequestContext } from '@playwright/test';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const word = `linked-${Date.now()}`;

/** SEO-03: every address in the sitemap opens at once, may be indexed, and
 *  says when it last changed. Runs against the local or staging site, never by
 *  requesting every page of the live one. */

test.beforeAll(async () => {
  // Three posts in three categories: each must still be linked from the others.
  for (const i of [1, 2, 3]) {
    await prisma.blogPost.create({
      data: { slug: `${word}-${i}`, titleHi: `लेख ${i} ${word}`, titleEn: `Post ${i} ${word}`, excerptHi: 'सार', excerptEn: 'Summary', bodyHi: 'लेख', bodyEn: 'Text', category: `${word}-${i}`, published: true, publishedAt: new Date() },
    });
  }
});
test.afterAll(async () => {
  await prisma.blogPost.deleteMany({ where: { slug: { startsWith: word } } });
  await prisma.currentAffair.deleteMany({ where: { titleEn: { startsWith: word } } });
  await prisma.exam.deleteMany({ where: { code: word } });
  await prisma.$disconnect();
});

test('every sitemap address answers 200, can be indexed and has a date and both languages', async ({ request, baseURL }) => {
  test.setTimeout(120_000);
  const xml = await (await request.get('/sitemap.xml')).text();
  const blocks = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]!);
  expect(blocks.length).toBeGreaterThan(20);
  const robots = await (await request.get('/robots.txt')).text();
  const blocked = [...robots.matchAll(/^Disallow: (\S+)/gm)].map((m) => new RegExp(`^${m[1]!.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}`));

  const problems: string[] = [];
  const locs = blocks.map((b) => {
    const loc = b.match(/<loc>(.*?)<\/loc>/)![1]!;
    const date = Date.parse(b.match(/<lastmod>(.*?)<\/lastmod>/)?.[1] ?? '');
    if (!(date <= Date.now())) problems.push(`${loc}: no date, or one in the future`);
    // A syllabus may be ready in one language only (IX-03).
    for (const lang of loc.endsWith('/syllabus') ? ['x-default'] : ['hi-IN', 'en-IN', 'x-default']) if (!b.includes(`hreflang="${lang}"`)) problems.push(`${loc}: no ${lang}`);
    if (blocked.some((r) => r.test(new URL(loc).pathname))) problems.push(`${loc}: blocked in robots.txt`);
    return loc;
  });
  expect(new Set(locs).size).toBe(locs.length);

  const queue = [...locs];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let loc = queue.shift(); loc; loc = queue.shift()) {
      const path = new URL(loc).pathname;
      const res = await request.get(`${baseURL}${path}`, { maxRedirects: 0 });
      if (res.status() !== 200) {
        problems.push(`${path}: ${res.status()}`);
        continue;
      }
      const html = await res.text();
      if (/<meta name="robots" content="[^"]*noindex/.test(html) || /noindex/.test(res.headers()['x-robots-tag'] ?? '')) problems.push(`${path}: noindex`);
      if (html.match(/<link rel="canonical" href="([^"]+)"/)?.[1] !== loc) problems.push(`${path}: another canonical address`);
      if (!/<h1[\s>]/.test(html)) problems.push(`${path}: no main heading`);
    }
  }));
  expect(problems).toEqual([]);
});

test('old and duplicate addresses redirect once, and the feed stays out of search', async ({ request }) => {
  for (const [from, to] of [
    ['/demo', '/en/request-demo'],
    ['/hi/demo', '/hi/request-demo'],
    ['/hi/blog/why-you-keep-repeating-the-same-mock-test-mistakes', '/hi/blog/why-you-keep-making-same-mistakes-mock-tests'],
  ]) {
    const res = await request.get(from!, { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    expect(new URL(res.headers().location!, 'http://localhost:3000').pathname).toBe(to);
  }
  const www = await request.get('/en/exams/some-exam', { maxRedirects: 0, headers: { 'x-forwarded-host': 'www.rajyarank.com' } });
  expect(www.status()).toBe(308);
  expect(new URL(www.headers().location!).hostname).toBe('rajyarank.com');
  expect((await request.get('/en/feed.xml')).headers()['x-robots-tag']).toBe('noindex');
});

test('the courses page has something to read when signed out, and new posts are linked', async ({ page }) => {
  test.setTimeout(150_000);
  for (const locale of ['hi', 'en']) {
    await page.goto(`/${locale}/courses`);
    const main = page.locator('main');
    expect(await main.locator(`a[href*="/${locale}/exams/"]`).count()).toBeGreaterThan(3);
    await expect(main.locator(`a[href="/${locale}/ai-tutor"]`)).toBeVisible();
  }
  // Public answers are kept for a minute, so wait for the new posts to show.
  const link = (i: number) => page.locator(`main a[href="/en/blog/${word}-${i}"]`).first();
  for (const from of ['/en/blog', '/en', '/en/courses']) {
    await expect(async () => {
      await page.goto(from);
      for (const i of [1, 2, 3]) await expect(link(i)).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 75_000 });
  }
  await page.goto(`/en/blog/${word}-1`);
  for (const i of [2, 3]) await expect(link(i)).toBeVisible();
  // It is in the sitemap, with its own date.
  expect(await (await page.request.get('/sitemap.xml')).text()).toContain(`/hi/blog/${word}-3</loc>`);
});

const NOINDEX = /<meta name="robots" content="[^"]*noindex/;
const LOCALES = ['hi', 'en'] as const;
/** The website keeps the API's public answers for a minute. */
const SOON = { timeout: 75_000, intervals: [1000, 5000] };

/** The page opens either way. It may be found in search, and is in the
 *  sitemap, only when `listed` is true. */
async function expectListed(request: APIRequestContext, path: string, listed: boolean) {
  const xml = await (await request.get('/sitemap.xml')).text();
  for (const locale of LOCALES) {
    const res = await request.get(`/${locale}${path}`, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    expect(NOINDEX.test(await res.text()), `/${locale}${path} noindex`).toBe(!listed);
    expect(xml.includes(`/${locale}${path}</loc>`), `/${locale}${path} in the sitemap`).toBe(listed);
  }
}

test('an empty courses or current affairs page stays out of search until it has something', async ({ page, request }) => {
  test.setTimeout(240_000);
  const affairs = await prisma.currentAffair.count({ where: { status: 'PUBLISHED' } });
  await expect(() => expectListed(request, '/current-affairs', affairs > 0)).toPass(SOON);
  if (!affairs) {
    for (const locale of LOCALES) {
      await page.goto(`/${locale}/current-affairs`);
      expect(`${await page.title()} ${await page.locator('main').innerText()}`).not.toMatch(/daily|every day|रोज़|दैनिक/i);
      await expect(page.locator(`a[href="/${locale}/current-affairs"]`)).toHaveCount(0);
    }
  }

  // The first item brings it all back.
  await prisma.currentAffair.create({
    data: { dateFor: new Date(), titleHi: `${word} खबर`, titleEn: `${word} news`, bodyHi: 'खबर', bodyEn: 'News', category: 'National', status: 'PUBLISHED', publishedAt: new Date() },
  });
  await expect(async () => {
    await expectListed(request, '/current-affairs', true);
    for (const locale of LOCALES) {
      await page.goto(`/${locale}/current-affairs`);
      await expect(page.getByRole('heading', { level: 1, name: locale === 'hi' ? /रोज़ाना/ : /Daily/ })).toBeVisible({ timeout: 1000 });
      await expect(page.locator(`footer a[href="/${locale}/current-affairs"]`)).toHaveCount(1, { timeout: 1000 });
    }
  }).toPass(SOON);

  // The page itself says whether it has a course to show.
  await page.goto('/en/courses');
  await expectListed(request, '/courses', (await page.getByText('No courses are listed yet.').count()) === 0);
});

test('a syllabus is offered to search from ten topics, and an exam page is named after its exam', async ({ page, request }) => {
  test.setTimeout(240_000);
  const { data: features } = await (await request.get(`${process.env.API_URL ?? 'http://localhost:4000'}/api/v1/features`)).json();
  test.skip(features.paused.includes('public_syllabus'), 'public syllabus pages are switched off here');
  const group = await prisma.exam.findFirstOrThrow({ where: { code: 'RRB_GROUP_D', orgId: null } });
  for (const [locale, title] of [['hi', 'RRB ग्रुप डी परीक्षा: गाइड और अभ्यास · RajyaRank'], ['en', 'RRB Group D Exam: Guides and Practice · RajyaRank']] as const) {
    await page.goto(`/${locale}/exams/${group.id}`);
    await expect(page).toHaveTitle(title);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(locale === 'hi' ? 'RRB ग्रुप डी' : 'RRB Group D');
  }

  const exam = await prisma.exam.create({ data: { code: word, nameHi: `${word} परीक्षा`, nameEn: `${word} Examination`, examBodyId: group.examBodyId } });
  const topic = (i: number) => ({ examId: exam.id, code: `INNER_${i}`, nameHi: `टॉपिक ${i}`, nameEn: `Topic ${i}`, sequence: i });
  await prisma.concept.create({ data: topic(1) });
  const path = `/exams/${exam.id}/syllabus`;
  await expect(async () => {
    await expectListed(request, path, false);
    await page.goto(`/en${path}`);
    await expect(page.getByText(/^This is not the full syllabus\. RajyaRank has added 1 topic of/)).toBeVisible({ timeout: 1000 });
  }).toPass(SOON);
  await expect(page.getByText('INNER_1')).toHaveCount(0);

  await prisma.concept.createMany({ data: Array.from({ length: 9 }, (_, i) => topic(i + 2)) });
  await expect(async () => {
    await expectListed(request, path, true);
    await page.goto(`/en${path}`);
    await expect(page.getByText(/covers 10 topics/)).toBeVisible({ timeout: 1000 });
  }).toPass(SOON);
});

test('the blog list says what it is, and posts for institutes come after the students’ guides', async ({ page }) => {
  test.setTimeout(120_000);
  await prisma.blogPost.create({
    data: { slug: `${word}-owners`, titleHi: `संस्थान ${word}`, titleEn: `Owners ${word}`, excerptHi: 'सार', excerptEn: 'Summary', bodyHi: 'लेख', bodyEn: 'Text', category: 'For Institutes', published: true, publishedAt: new Date() },
  });
  for (const [locale, heading, section] of [['hi', /^परीक्षा तैयारी गाइड/, 'कोचिंग संस्थानों के लिए'], ['en', /^Exam Preparation Guides/, 'For coaching institutes']] as const) {
    await expect(async () => {
      await page.goto(`/${locale}/blog`);
      const owners = page.getByRole('region', { name: section });
      await expect(owners.locator(`a[href="/${locale}/blog/${word}-owners"]`)).toBeVisible({ timeout: 1000 });
      await expect(owners.locator(`a[href="/${locale}/blog/${word}-1"]`)).toHaveCount(0);
    }).toPass(SOON);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', new RegExp(`/${locale}/blog$`));
  }
});
