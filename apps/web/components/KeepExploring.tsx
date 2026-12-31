import Link from 'next/link';
import type { BlogPostSummary } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';

export interface ExploreLink { href: string; title: string; text: string }

/** Links to pages that have something to read today, for public pages that can
 *  be nearly empty (an exam or a course list with nothing published yet). */
export function KeepExploring({ locale, links, posts = [] }: { locale: Locale; links: ExploreLink[]; posts?: BlogPostSummary[] }) {
  const hi = locale === 'hi';
  return (
    <section className="mt-12" aria-labelledby="keep-exploring">
      <h2 id="keep-exploring" className="mb-4 text-xl font-black text-navy-900">{hi ? 'अभी यहाँ से शुरू करें' : 'Start here today'}</h2>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} prefetch={false} className="block h-full rounded-lg border border-line bg-white p-5 transition hover:border-orange-500 hover:shadow-md">
              <span className="block font-extrabold text-navy-900">{l.title}</span>
              <span className="mt-1 block text-sm text-muted">{l.text}</span>
            </Link>
          </li>
        ))}
      </ul>
      {posts.length ? (
        <>
          <h2 className="mb-3 mt-10 text-xl font-black text-navy-900">{hi ? 'तैयारी के लेख' : 'Preparation guides'}</h2>
          <ul className="grid gap-1">
            {posts.map((p) => (
              <li key={p.id}>
                <Link href={`/${locale}/blog/${p.slug}`} prefetch={false} className="flex min-h-[44px] items-center font-bold text-orange-600 hover:underline">{hi ? p.titleHi : p.titleEn}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/** The links that work for every exam and class. Pass `affairsAreEmpty()` from
 *  lib/public-lists, so nobody is sent to an empty current affairs page. */
export function studyLinks(locale: Locale, noAffairs: boolean): ExploreLink[] {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  return [
    { href: `/${locale}/ai-tutor`, title: L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor'), text: L('हिंदी या अंग्रेज़ी में पूछें और कदम-दर-कदम संकेत पाएँ।', 'Ask in Hindi or English and get step-by-step hints.') },
    ...(noAffairs ? [] : [{ href: `/${locale}/current-affairs`, title: L('करेंट अफेयर्स', 'Current affairs'), text: L('सरकारी परीक्षाओं के लिए चुनी हुई खबरें, मुफ़्त।', 'News picked for government exams, free to read.') }]),
    { href: `/${locale}#daily-quiz`, title: L('नमूना प्रश्न', 'Sample question'), text: L('बिना खाते के एक प्रश्न हल करके देखें।', 'Try one question without an account.') },
  ];
}
