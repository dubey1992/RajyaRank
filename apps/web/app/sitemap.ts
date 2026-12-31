import type { MetadataRoute } from 'next';
import type { ProductView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import type { CourseListItem } from '@/lib/courses';
import type { Locale } from '@/lib/i18n';
import { isEmptyList, noCoursesListed } from '@/lib/public-lists';
import { SYLLABUS_ROWS, syllabusLanguages, type SyllabusRow } from '@/lib/public-syllabus';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** The day the words on the fixed pages last changed. Update it with them:
 *  Google stops trusting dates that move when the page didn't. */
const PAGES_CHANGED = '2026-12-31';

/** Static routes. /courses and /current-affairs are left out below while they
 *  have nothing to show, as the pages themselves are noindex then. */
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
type CourseRef = CourseListItem & { updatedAt?: string }
interface BlogRef { slug: string; updatedAt: string }
interface CurrentAffairRef { id: string; publishedAt: string | null }

const newest = (...dates: (string | null | undefined)[]) => new Date(Math.max(...dates.filter(Boolean).map((d) => Date.parse(d!))));

/** One sitemap <url> entry per language (both, unless told otherwise), each
 *  carrying all of them as reciprocal hreflang alternates (including itself, per Google's hreflang
 *  sitemap guidance). The languages and x-default are the same as in the
 *  pages' own <link> tags: English is where middleware.ts sends a visitor
 *  whose language isn't known. */
function entries(path: string, priority: number, lastModified: Date, languages: Locale[] = ['en', 'hi']): MetadataRoute.Sitemap {
  const at = (l: Locale) => `${SITE}/${l}${path}`;
  const alternates = { ...(languages.includes('hi') ? { 'hi-IN': at('hi') } : {}), ...(languages.includes('en') ? { 'en-IN': at('en') } : {}), 'x-default': at(languages.includes('en') ? 'en' : 'hi') };
  return languages.map((l) => ({
    url: at(l),
    lastModified,
    changeFrequency: 'weekly' as const,
    priority,
    alternates: { languages: alternates },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Dynamic exam + course + blog post + current-affairs URLs (best-effort —
  // skipped if the API is unreachable at build).
  const [exams, courses, products, posts, currentAffairs, syllabuses] = await Promise.all([
    apiFetchServer<ExamRef[]>('/exams', ''),
    apiFetchServer<CourseRef[]>('/courses', ''),
    apiFetchServer<ProductView[]>('/products', ''),
    apiFetchServer<BlogRef[]>('/blog', ''),
    // The feed endpoint (/current-affairs) caps at 40 most-recent items for
    // the live page; sitemap-ids is unbounded so older published items don't
    // silently age out of the sitemap while their detail pages stay live.
    apiFetchServer<CurrentAffairRef[]>('/current-affairs/sitemap-ids', ''),
    // AT-01 — only exams with a real syllabus to show get a /syllabus page:
    // an authored concept tree, or (OL-12 follow-up) a checked AI draft when
    // RajyaRank has none of its own, and enough topics in that language
    // (IX-03). An API from before `dates` answers with plain ids.
    apiFetchServer<(string | SyllabusRow)[]>(SYLLABUS_ROWS, ''),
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

  const empty = new Set([...(noCoursesListed(courses, products) ? ['/courses'] : []), ...(isEmptyList(currentAffairs) ? ['/current-affairs'] : [])]);
  const result: MetadataRoute.Sitemap = STATIC_PATHS.filter((p) => !empty.has(p.path)).flatMap((p) => entries(p.path, p.priority, newest(PAGES_CHANGED, ...(lists[p.path] ?? []))));
  for (const e of exams ?? []) {
    const own = (courses ?? []).filter((c) => c.examId === e.id).map(courseDate);
    result.push(...entries(`/exams/${e.id}`, 0.7, newest(PAGES_CHANGED, e.createdAt, ...own)));
  }
  for (const c of courses ?? []) result.push(...entries(`/courses/${c.id}`, 0.7, newest(courseDate(c))));
  for (const p of posts ?? []) result.push(...entries(`/blog/${p.slug}`, 0.6, newest(p.updatedAt)));
  for (const c of currentAffairs ?? []) result.push(...entries(`/current-affairs/${c.id}`, 0.6, newest(c.publishedAt ?? PAGES_CHANGED)));
  for (const s of syllabuses ?? []) {
    const { id, updatedAt } = typeof s === 'string' ? { id: s, updatedAt: null } : s;
    result.push(...entries(`/exams/${id}/syllabus`, 0.7, newest(updatedAt ?? PAGES_CHANGED), syllabusLanguages(syllabuses, id)));
  }

  return result;
}
