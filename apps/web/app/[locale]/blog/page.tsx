import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { listPageMeta } from '@/lib/public-lists';
import { getMe } from '@/lib/student';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import type { BlogPostSummary } from '@rajyarank/contracts';
import { formatDate } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

const blogTitle = (hi: boolean) => (hi ? 'परीक्षा तैयारी गाइड: SSC, BPSC, बैंकिंग, अग्निवीर' : 'Exam Preparation Guides: SSC, BPSC, Banking, Agniveer');

/** Posts for coaching owners, whose category is "For Institutes" or "For
 *  Institutions". They come after the students' guides. */
const forInstitutes = (p: BlogPostSummary) => /^for institut/i.test(p.category);

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const description = hi
    ? 'SSC, BPSC, बैंकिंग, अग्निवीर और राज्य PCS की तैयारी के गाइड: परीक्षा पैटर्न, रणनीति और पढ़ाई की योजना, हिंदी और अंग्रेज़ी में।'
    : 'Guides to prepare for SSC, BPSC, banking, Agniveer and state PCS exams: exam patterns, strategy and study plans, in Hindi and English.';
  const meta = listPageMeta({ locale, path: '/blog', title: blogTitle(hi), description });
  return { ...meta, alternates: { ...meta.alternates, types: { 'application/rss+xml': `/${locale}/feed.xml` } } };
}

const COVER_GRADIENTS = [
  'linear-gradient(135deg, #0b2f4f, #0f8b78)',
  'linear-gradient(135deg, #ea580c, #0b2f4f)',
  'linear-gradient(135deg, #0f8b78, #12476f)',
];

export default async function BlogIndexPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const activeCategory = searchParams.category;

  const qs = activeCategory ? `?category=${encodeURIComponent(activeCategory)}` : '';
  const [me, posts, allPostsForCategories] = await Promise.all([
    getMe((await cookies()).toString()),
    apiFetchServer<BlogPostSummary[]>(`/blog${qs}`, '').then((r) => r ?? []),
    activeCategory ? apiFetchServer<BlogPostSummary[]>('/blog', '').then((r) => r ?? []) : Promise.resolve(null),
  ]);
  const allPosts = allPostsForCategories ?? posts;
  const categories = Array.from(new Set(allPosts.map((p) => p.category))).sort();

  // With a category picked, its posts are one list.
  const studentPosts = activeCategory ? posts : posts.filter((p) => !forInstitutes(p));
  const institutePosts = activeCategory ? [] : posts.filter(forInstitutes);
  const grid = (list: BlogPostSummary[]) => (
    <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((p, i) => (
        <Link
          key={p.id}
          href={`/${locale}/blog/${p.slug}`}
          className="group flex flex-col overflow-hidden rounded-lg border border-line bg-white transition hover:-translate-y-0.5 hover:shadow-lg"
        >
          <div
            className="flex h-40 items-end p-4"
            style={{
              background: p.coverImageUrl ? undefined : COVER_GRADIENTS[i % COVER_GRADIENTS.length],
              backgroundImage: p.coverImageUrl ? `url(${p.coverImageUrl})` : undefined,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
            }}
          >
            <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs font-extrabold text-navy-900">{p.category}</span>
          </div>
          <div className="flex flex-1 flex-col p-5">
            <h2 className="text-lg font-extrabold leading-snug text-navy-950 group-hover:text-orange-600">
              {hi ? p.titleHi : p.titleEn}
            </h2>
            <p className="mt-2 line-clamp-3 flex-1 text-sm text-muted">{hi ? p.excerptHi : p.excerptEn}</p>
            <div className="mt-4 flex items-center justify-between text-xs text-muted">
              <span>{p.authorName}</span>
              <span>
                {p.publishedAt ? formatDate(p.publishedAt) : ''} · {p.readingMinutes} {L('मिनट पठन', 'min read')}
              </span>
            </div>
          </div>
        </Link>
      ))}
    </div>
  );

  return (
    <>
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-10">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-black tracking-tight text-navy-950 md:text-4xl">{blogTitle(hi)}</h1>
          <p className="mt-2 text-muted">
            {L(
              'ये गाइड सरकारी परीक्षाओं की तैयारी करने वाले छात्रों के लिए हैं। इनमें परीक्षा का पैटर्न, रणनीति, पढ़ाई की योजना और आम गलतियाँ आसान भाषा में समझाई गई हैं। हर लेख हिंदी और अंग्रेज़ी दोनों में मुफ़्त पढ़ा जा सकता है।',
              'These guides are for students preparing for government exams. They explain exam patterns, strategy, study plans and common mistakes in plain language. Every post is free to read in both Hindi and English.',
            )}
          </p>
        </div>

        {categories.length > 0 ? (
          <div className="mt-6 flex flex-wrap gap-2">
            <Link
              href={`/${locale}/blog`}
              className={`rounded-full border px-3 py-1.5 text-sm font-bold transition ${!activeCategory ? 'border-orange-500 bg-orange-500 text-white' : 'border-line bg-white text-ink hover:border-orange-300'}`}
            >
              {L('सभी', 'All')}
            </Link>
            {categories.map((c) => (
              <Link
                key={c}
                href={`/${locale}/blog?category=${encodeURIComponent(c)}`}
                className={`rounded-full border px-3 py-1.5 text-sm font-bold transition ${activeCategory === c ? 'border-orange-500 bg-orange-500 text-white' : 'border-line bg-white text-ink hover:border-orange-300'}`}
              >
                {c}
              </Link>
            ))}
          </div>
        ) : null}

        {posts.length === 0 ? (
          <p className="mt-10 text-sm text-muted">{L('जल्द ही नए लेख आएँगे।', 'New articles coming soon.')}</p>
        ) : (
          <>
            {studentPosts.length ? grid(studentPosts) : null}
            {institutePosts.length ? (
              <section className="mt-14" aria-labelledby="for-institutes">
                <h2 id="for-institutes" className="text-2xl font-black text-navy-950">{L('कोचिंग संस्थानों के लिए', 'For coaching institutes')}</h2>
                {grid(institutePosts)}
              </section>
            ) : null}
          </>
        )}
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
