import type { MetadataRoute } from 'next';
import { apiFetchServer } from '@/lib/api';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** The day the words on the fixed pages last changed. Update it with them:
 *  Google stops trusting dates that move when the page didn't. */
const PAGES_CHANGED = '2026-12-28';

/** Static, always-indexable routes. */
const STATIC_PATHS: { path: string; priority: number }[] = [
  { path: '', priority: 1 },
  { path: '/ai-tutor', priority: 0.9 },
  { path: '/exams', priority: 0.9 },
  { path: '/courses', priority: 0.9 },
  { path: '/current-affairs', priority: 0.8 },
  { path: '/pricing', priority: 0.8 },
  { path: '/blog', priority: 0.8 },
  // /pyq and /exam-notices deliberately NOT listed (SEO-03): despite the
  // older comment in robots.ts calling them public, both pages actually
  // `redirect()` straight to /login for any signed-out visitor — including
  // Googlebot — which is exactly the "Page with redirect" issue Search
  // Console flagged on 7 Dec 2026. Listing a URL that 307s to a different
  // page is a direct contradictory signal, same reasoning as /search below.
  { path: '/faq', priority: 0.5 },
  // /login and /signup deliberately NOT listed — auth gateways with no
  // indexable content of their own, now `robots: {index: false}` (see
  // login/signup page.tsx); Search Console was recording impressions for
  // them before this fix. Same reasoning as /search above.
  { path: '/contact', priority: 0.4 },
  { path: '/request-demo', priority: 0.8 },
  { path: '/terms', priority: 0.3 },
  { path: '/privacy', priority: 0.3 },
  { path: '/refund', priority: 0.3 },
  // /search deliberately NOT listed — search/page.tsx sets `robots: {index:
  // false}` (it's a query-driven utility page, not indexable content), and
  // listing a noindex page in the sitemap is a direct contradictory signal
  // (this exact combination showed up as a Search Console "Duplicate,
  // Google chose different canonical" / soft-404 pairing).
];

interface ExamRef { id: string; createdAt: string }
interface CourseRef { id: string; examId: string; createdAt: string; updatedAt?: string }
interface BlogRef { slug: string; updatedAt: string }
interface CurrentAffairRef { id: string; publishedAt: string | null }

const newest = (...dates: (string | null | undefined)[]) => new Date(Math.max(...dates.filter(Boolean).map((d) => Date.parse(d!))));

/** One sitemap <url> entry per language, each carrying BOTH languages as
 *  reciprocal hreflang alternates (including itself, per Google's hreflang
 *  sitemap guidance). The languages and x-default are the same as in the
 *  pages' own <link> tags: English is where middleware.ts sends a visitor
 *  whose language isn't known. */
function entries(path: string, priority: number, lastModified: Date): MetadataRoute.Sitemap {
  const [hi, en] = [`${SITE}/hi${path}`, `${SITE}/en${path}`];
  return [en, hi].map((url) => ({
    url,
    lastModified,
    changeFrequency: 'weekly' as const,
    priority,
    alternates: { languages: { 'hi-IN': hi, 'en-IN': en, 'x-default': en } },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Dynamic exam + course + blog post + current-affairs URLs (best-effort —
  // skipped if the API is unreachable at build).
  const [exams, courses, posts, currentAffairs, syllabuses] = await Promise.all([
    apiFetchServer<ExamRef[]>('/exams', ''),
    apiFetchServer<CourseRef[]>('/courses', ''),
    apiFetchServer<BlogRef[]>('/blog', ''),
    // The feed endpoint (/current-affairs) caps at 40 most-recent items for
    // the live page; sitemap-ids is unbounded so older published items don't
    // silently age out of the sitemap while their detail pages stay live.
    apiFetchServer<CurrentAffairRef[]>('/current-affairs/sitemap-ids', ''),
    // AT-01 — only exams with a real syllabus to show get a /syllabus page:
    // an authored concept tree, or (OL-12 follow-up) a checked AI draft when
    // RajyaRank has none of its own. Listing one that 404s would be the same
    // contradictory signal as /pyq above. An API from before `dates` answers
    // with plain ids.
    apiFetchServer<(string | { id: string; updatedAt: string | null })[]>('/syllabus-exam-ids?dates=1', ''),
  ]);
  const courseDate = (c: CourseRef) => c.updatedAt ?? c.createdAt;
  const postDates = (posts ?? []).map((p) => p.updatedAt);
  // A list page changes when something is added to it.
  const lists: Record<string, (string | null)[]> = {
    '': postDates,
    '/blog': postDates,
    '/exams': (exams ?? []).map((e) => e.createdAt),
    '/courses': (courses ?? []).map(courseDate),
    '/current-affairs': (currentAffairs ?? []).map((c) => c.publishedAt),
  };

  const result: MetadataRoute.Sitemap = STATIC_PATHS.flatMap((p) => entries(p.path, p.priority, newest(PAGES_CHANGED, ...(lists[p.path] ?? []))));
  for (const e of exams ?? []) {
    const own = (courses ?? []).filter((c) => c.examId === e.id).map(courseDate);
    result.push(...entries(`/exams/${e.id}`, 0.7, newest(PAGES_CHANGED, e.createdAt, ...own)));
  }
  for (const c of courses ?? []) result.push(...entries(`/courses/${c.id}`, 0.7, newest(courseDate(c))));
  for (const p of posts ?? []) result.push(...entries(`/blog/${p.slug}`, 0.6, newest(p.updatedAt)));
  for (const c of currentAffairs ?? []) result.push(...entries(`/current-affairs/${c.id}`, 0.6, newest(c.publishedAt ?? PAGES_CHANGED)));
  for (const s of syllabuses ?? []) {
    const { id, updatedAt } = typeof s === 'string' ? { id: s, updatedAt: null } : s;
    result.push(...entries(`/exams/${id}/syllabus`, 0.7, newest(updatedAt ?? PAGES_CHANGED)));
  }

  return result;
}
