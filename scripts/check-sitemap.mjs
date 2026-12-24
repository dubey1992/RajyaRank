#!/usr/bin/env node
/**
 * SEO-03 guard: every URL listed in the sitemap must resolve with a final
 * 200 (no redirect, no 4xx/5xx). Google's "Page with redirect" and "Crawled
 * - currently not indexed" Search Console issues both trace back to the
 * sitemap listing URLs it shouldn't (see apps/web/app/sitemap.ts).
 *
 * Usage: node scripts/check-sitemap.mjs [baseUrl]
 *   baseUrl defaults to http://localhost:3000, or set SITE_URL.
 *   Exits 1 and prints every offending URL if any entry is not a plain 200.
 */
const base = process.argv[2] ?? process.env.SITE_URL ?? 'http://localhost:3000';
const sitemapUrl = `${base.replace(/\/$/, '')}/sitemap.xml`;

async function fetchSitemapUrls(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not fetch sitemap at ${url}: ${res.status}`);
  const xml = await res.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  // A sitemap index references child sitemaps instead of pages directly —
  // recurse into those rather than treating them as page URLs.
  const isIndex = xml.includes('<sitemapindex');
  if (!isIndex) return urls;
  const nested = await Promise.all(urls.map((u) => fetchSitemapUrls(u)));
  return nested.flat();
}

const urls = await fetchSitemapUrls(sitemapUrl);
console.log(`Checking ${urls.length} URL(s) from ${sitemapUrl} ...`);

const bad = [];
const CONCURRENCY = 10;
let i = 0;
async function worker() {
  while (i < urls.length) {
    const url = urls[i++];
    try {
      const res = await fetch(url, { method: 'HEAD', redirect: 'manual' });
      if (res.status !== 200) bad.push({ url, status: res.status });
    } catch (e) {
      bad.push({ url, status: `error: ${e.message}` });
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

if (bad.length) {
  console.error(`\n${bad.length} sitemap URL(s) did not return 200:`);
  for (const b of bad) console.error(`  ${b.status}  ${b.url}`);
  process.exit(1);
}
console.log('All sitemap URLs return 200.');
