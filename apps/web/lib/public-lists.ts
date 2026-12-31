import type { Metadata } from 'next';
import type { ProductView } from '@rajyarank/contracts';
import { classLevelIndex } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { toFilterableCourses, type CourseListItem } from '@/lib/courses';
import type { Locale } from '@/lib/i18n';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** The API answered, and there is nothing in the list. A null means it didn't
 *  answer, which says nothing about the list: an outage must never take a page
 *  out of Google or out of the menu (IX-01). */
export const isEmptyList = (list: readonly unknown[] | null): boolean => list !== null && list.length === 0;

/** The courses page only lists courses that can be bought. */
export function noCoursesListed(courses: CourseListItem[] | null, products: ProductView[] | null): boolean {
  if (courses === null || isEmptyList(courses)) return isEmptyList(courses);
  return products !== null && toFilterableCourses(courses, products).length === 0;
}

/** For the header, the footer and the study links, which leave out Current
 *  affairs while it has nothing to read. The page itself keeps working. */
export async function affairsAreEmpty(): Promise<boolean> {
  return isEmptyList(await apiFetchServer<unknown[]>('/current-affairs/sitemap-ids', '').catch(() => null));
}

/** Suits a school student's own class — or isn't restricted at all, which
 *  also covers a government-exam-path (no classLevel) or institute student,
 *  same as every current-affairs item before this filter existed. */
export function suitsClass(c: { minClassLevel: string | null; maxClassLevel: string | null }, classLevel: string | null): boolean {
  if (!classLevel) return true;
  const level = classLevelIndex(classLevel);
  if (c.minClassLevel && level < classLevelIndex(c.minClassLevel)) return false;
  if (c.maxClassLevel && level > classLevelIndex(c.maxClassLevel)) return false;
  return true;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The heading and first lines of the current affairs page. It is "daily"
 *  only while something was published in the last seven days. */
export function affairsText(items: { publishedAt: string | null }[] | null, locale: Locale, now = Date.now()): { title: string; intro: string } {
  const hi = locale === 'hi';
  if (items?.some((i) => i.publishedAt && now - Date.parse(i.publishedAt) < WEEK_MS)) {
    return hi
      ? { title: 'रोज़ाना करेंट अफेयर्स: BPSC, JPSC, SSC के लिए (फ्री)', intro: 'सरकारी परीक्षाओं के लिए फ्री दैनिक करेंट अफेयर्स: राष्ट्रीय, बिहार और झारखंड की खबरें, BPSC, JPSC, SSC और बैंकिंग के लिए चुनी हुई।' }
      : { title: 'Daily Current Affairs for BPSC, JPSC & SSC (Free)', intro: 'Free daily current affairs for government exams: national, Bihar and Jharkhand news picked for BPSC, JPSC, SSC and banking.' };
  }
  return hi
    ? { title: 'सरकारी परीक्षाओं के लिए करेंट अफेयर्स', intro: 'BPSC, JPSC, SSC और बैंकिंग परीक्षाओं के लिए चुनी हुई राष्ट्रीय, बिहार और झारखंड की खबरें, मुफ़्त।' }
    : { title: 'Current Affairs for Government Exams', intro: 'National, Bihar and Jharkhand news picked for BPSC, JPSC, SSC and banking exams, free to read.' };
}

/** Search and sharing details of a public list page. The address is its own:
 *  without one, a page inherits the home page's from the layout. `index: false`
 *  keeps the page working and its links followed, but out of search. */
export function listPageMeta({ locale, path, title, description, index = true }: { locale: Locale; path: string; title: string; description: string; index?: boolean }): Metadata {
  return {
    title,
    description,
    ...(index ? {} : { robots: { index: false, follow: true } }),
    alternates: {
      canonical: `/${locale}${path}`,
      languages: { 'hi-IN': `/hi${path}`, 'en-IN': `/en${path}`, 'x-default': `/en${path}` },
    },
    openGraph: {
      type: 'website',
      siteName: 'RajyaRank',
      locale: locale === 'hi' ? 'hi_IN' : 'en_IN',
      title,
      description,
      url: `${SITE}/${locale}${path}`,
      images: [`${SITE}/opengraph-image`],
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}
