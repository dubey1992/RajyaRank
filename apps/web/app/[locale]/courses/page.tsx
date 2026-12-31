import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import { StudentShell } from '@/components/StudentShell';
import { CoursesFilterGrid } from '@/components/CoursesFilterGrid';
import { KeepExploring, studyLinks } from '@/components/KeepExploring';
import { toFilterableCourses, type CourseListItem } from '@/lib/courses';
import { affairsAreEmpty, listPageMeta, noCoursesListed } from '@/lib/public-lists';
import type { BlogPostSummary, ProductView, State, Exam } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const [courses, products] = await Promise.all([apiFetchServer<CourseListItem[]>('/courses', ''), apiFetchServer<ProductView[]>('/products', '')]);
  const empty = noCoursesListed(courses, products);
  const title = hi ? 'सरकारी परीक्षाओं के कोर्स, हिंदी और अंग्रेज़ी में' : 'Government exam courses in Hindi and English';
  const description = empty
    ? hi
      ? 'UPSC, SSC, रेलवे, बैंक और राज्य PCS के कोर्स RajyaRank पर यहीं दिखेंगे, हिंदी और अंग्रेज़ी में। तब तक परीक्षा चुनें और तैयारी के लेख पढ़ें।'
      : 'Courses for UPSC, SSC, railway, bank and state PCS exams will be listed here on RajyaRank, in Hindi and English. Until then, choose an exam and read the preparation guides.'
    : hi
      ? 'UPSC, SSC, रेलवे, बैंक और राज्य PCS की तैयारी के कोर्स खोजें। परीक्षा या राज्य से चुनें, कीमत देखें और RajyaRank पर हिंदी या अंग्रेज़ी में पढ़ें।'
      : 'Find courses for UPSC, SSC, railway, bank and state PCS exams. Choose by exam or state, see the price, and study in Hindi or English on RajyaRank.';
  return listPageMeta({ locale, path: '/courses', title, description, index: !empty });
}

export default async function AllCoursesPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ live?: string }> }) {
  const params = await props.params;
  const { live } = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const [me, courseList, products, states, exams, posts, noAffairs] = await Promise.all([
    getMe(cookie),
    apiFetchServer<CourseListItem[]>('/courses', ''),
    apiFetchServer<ProductView[]>('/products', ''),
    apiFetchServer<State[]>('/states', ''),
    apiFetchServer<Exam[]>('/exams', ''),
    apiFetchServer<BlogPostSummary[]>('/blog', ''),
    affairsAreEmpty(),
  ]);
  const courses = toFilterableCourses(courseList ?? [], products ?? []);
  const empty = noCoursesListed(courseList, products);
  const isStudent = !!me && me.kind === 'STUDENT';

  const heading = L('सभी कोर्स', 'All courses');
  // From an empty Live Classes page: courses with a class coming up, or all of them when none has one.
  const withLive = live ? courses.filter((c) => c.upcomingLiveClasses > 0) : [];
  const grid = <CoursesFilterGrid courses={withLive.length ? withLive : courses} states={states ?? []} exams={exams ?? []} locale={locale} mode="buy" isStudent={isStudent} />;

  if (me && me.kind === 'STUDENT') {
    return (
      <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={heading}>
        <div className="mb-6">
          <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{heading}</h1>
          <p className="mt-1 text-sm text-muted">{L('फ़िल्टर करें और सीधे खरीदें।', 'Filter and buy directly.')}</p>
        </div>
        {live ? (
          <p role="status" className="mb-4 rounded-xl border border-line bg-white px-4 py-3 text-sm font-semibold text-navy-900">
            {withLive.length ? (
              <>{L('इन कोर्स में लाइव क्लास होने वाली हैं।', 'These courses have live classes coming up.')} <Link href={`/${locale}/courses`} className="text-orange-600 underline">{L('सभी कोर्स देखें', 'See all courses')}</Link></>
            ) : L('अभी किसी कोर्स में लाइव क्लास तय नहीं है। ये सभी कोर्स हैं।', 'No course has a live class planned right now. These are all the courses.')}
          </p>
        ) : null}
        {grid}
      </StudentShell>
    );
  }

  return (
    <>
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-black text-navy-950">{heading}</h1>
        <p className="mt-2 max-w-2xl text-muted">
          {empty ? L('परीक्षा चुनें, या तैयारी के लेखों से पढ़ाई शुरू करें।', 'Choose your exam, or start with the preparation guides.') : L(
            'RajyaRank पर संस्थान और RajyaRank की टीम सरकारी परीक्षाओं के कोर्स देते हैं, हिंदी और अंग्रेज़ी में। परीक्षा या राज्य से चुनें और यहीं से खरीदें।',
            'Institutes and the RajyaRank team offer government exam courses here, in Hindi and English. Choose by exam or state, and buy right here.',
          )}
        </p>
        {courses.length ? (
          <div className="mt-8">{grid}</div>
        ) : (
          <p className="mt-8 rounded-lg border border-line bg-white p-6 text-ink">
            {empty
              ? L('अभी यहाँ कोई कोर्स नहीं है। नए कोर्स आते ही यहीं दिखेंगे। तब तक नीचे दी गई चीज़ों से पढ़ाई शुरू करें।', 'No courses are listed yet. New ones will appear here. Until then, you can start with what’s below.')
              : L('कोर्स अभी लोड नहीं हुए। कुछ मिनट बाद फिर कोशिश करें।', 'Courses could not be loaded right now. Please try again in a few minutes.')}
          </p>
        )}
        {exams?.length ? (
          <section className="mt-12" aria-labelledby="by-exam">
            <h2 id="by-exam" className="mb-4 text-xl font-black text-navy-900">{L('परीक्षा के हिसाब से देखें', 'Browse by exam')}</h2>
            <ul className="flex flex-wrap gap-2">
              {exams.slice(0, 24).map((e) => (
                <li key={e.id}>
                  <Link href={`/${locale}/exams/${e.id}`} prefetch={false} className="flex min-h-[44px] items-center rounded-full border border-line bg-white px-4 text-sm font-bold text-navy-900 hover:border-orange-500">{hi ? e.nameHi : e.nameEn}</Link>
                </li>
              ))}
              <li><Link href={`/${locale}/exams`} prefetch={false} className="flex min-h-[44px] items-center px-2 text-sm font-bold text-orange-600 hover:underline">{L('सभी परीक्षाएँ', 'All exams')}</Link></li>
            </ul>
          </section>
        ) : null}
        <KeepExploring locale={locale} links={studyLinks(locale, noAffairs)} posts={(posts ?? []).slice(0, 4)} />
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
