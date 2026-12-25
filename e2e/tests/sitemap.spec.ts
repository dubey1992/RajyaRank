import path from 'node:path';
import { test, expect } from '@playwright/test';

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
    for (const lang of ['hi-IN', 'en-IN', 'x-default']) if (!b.includes(`hreflang="${lang}"`)) problems.push(`${loc}: no ${lang}`);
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
