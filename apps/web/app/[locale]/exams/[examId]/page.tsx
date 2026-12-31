import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import { StudentShell } from '@/components/StudentShell';
import { KeepExploring, studyLinks } from '@/components/KeepExploring';
import { examName, examPageHas, examTitle } from '@/lib/exam-name';
import { affairsAreEmpty } from '@/lib/public-lists';
import { SYLLABUS_ROWS, syllabusLanguages, type SyllabusRow } from '@/lib/public-syllabus';
import type { BlogPostSummary } from '@rajyarank/contracts';
import type { StateRef, ExamRef } from '@/components/ExamExplorer';

export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

interface ExamRow extends ExamRef { examBodyId: string }
interface BodyRef { id: string; nameHi: string; nameEn: string }

interface CourseRef {
  id: string;
  code: string;
  titleHi: string;
  titleEn: string;
  stateId: string;
  examId: string;
}

export async function generateMetadata(props: { params: Promise<{ locale: string; examId: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const [exams, states, courses, syllabusRows] = await Promise.all([
    apiFetchServer<ExamRow[]>('/exams', ''),
    apiFetchServer<StateRef[]>('/states', ''),
    apiFetchServer<CourseRef[]>('/courses', ''),
    apiFetchServer<(string | SyllabusRow)[]>(SYLLABUS_ROWS, ''),
  ]);
  const exam = exams?.find((e) => e.id === params.examId);
  const name = exam ? examName(exam, states?.find((s) => s.id === exam.stateId), locale) : hi ? 'परीक्षा' : 'Exam';
  const title = exam ? examTitle(name, locale) : name;
  const has = examPageHas({ courses: !!courses?.some((c) => c.examId === params.examId), syllabus: !!syllabusRows && syllabusLanguages(syllabusRows, params.examId).includes(locale) }, locale);
  const body = exam?.examBody;
  const description = `${name}${hi ? '।' : '.'} ${body ? (hi ? `परीक्षा कराने वाली संस्था: ${body.nameHi}। ` : `Conducted by ${body.nameEn}. `) : ''}${has}`;
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/exams/${params.examId}`,
      languages: {
        'hi-IN': `/hi/exams/${params.examId}`,
        'en-IN': `/en/exams/${params.examId}`,
        'x-default': `/en/exams/${params.examId}`,
      },
    },
    openGraph: {
      type: 'website',
      title,
      description,
      url: `${SITE}/${locale}/exams/${params.examId}`,
      images: [`${SITE}/opengraph-image`],
    },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function ExamDetailPage(props: { params: Promise<{ locale: string; examId: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const nm = (o: { nameHi: string; nameEn: string }) => (hi ? o.nameHi : o.nameEn);
  const cookie = (await cookies()).toString();

  const [me, exams, courses, states, bodies, syllabusRows, posts, noAffairs] = await Promise.all([
    getMe(cookie),
    apiFetchServer<ExamRow[]>('/exams', ''),
    apiFetchServer<CourseRef[]>('/courses', ''),
    apiFetchServer<StateRef[]>('/states', ''),
    apiFetchServer<BodyRef[]>('/exam-bodies', ''),
    apiFetchServer<(string | SyllabusRow)[]>(SYLLABUS_ROWS, ''),
    apiFetchServer<BlogPostSummary[]>('/blog', ''),
    affairsAreEmpty(),
  ]);
  const exam = exams?.find((e) => e.id === params.examId);
  if (!exam) notFound();
  const examCourses = (courses ?? []).filter((c) => c.examId === exam.id);
  const state = states?.find((s) => s.id === exam.stateId);
  const isStudent = !!me && me.kind === 'STUDENT';
  const body = bodies?.find((b) => b.id === exam.examBodyId);
  const name = examName(exam, state, locale);
  const hasSyllabusPage = !!syllabusRows?.some((r) => (typeof r === 'string' ? r : r.id) === exam.id);
  const hasSyllabus = hasSyllabusPage && syllabusLanguages(syllabusRows, exam.id).includes(locale);
  // Other exams by the same body, then in the same state.
  const others = (exams ?? []).filter((e) => e.id !== exam.id);
  const related = [...new Set([...others.filter((e) => e.examBodyId === exam.examBodyId), ...others.filter((e) => exam.stateId && e.stateId === exam.stateId)])].slice(0, 8);

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: L('परीक्षाएँ', 'Exams'), item: `${SITE}/${locale}/exams` },
      { '@type': 'ListItem', position: 2, name, item: `${SITE}/${locale}/exams/${exam.id}` },
    ],
  };

  const content = (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      <nav className="mb-4 text-sm text-muted">
        <Link href={`/${locale}/exams`} className="hover:underline">{L('परीक्षाएँ', 'Exams')}</Link> / <span className="text-ink">{name}</span>
      </nav>
      <div className="mb-1 text-xs font-extrabold uppercase text-orange-600">{exam.code}</div>
      <h1 className="text-3xl font-black text-navy-950">{name}</h1>
      {state ? <p className="mt-1 text-muted">{nm(state)}</p> : null}
      <p className="mt-3 max-w-2xl text-ink">
        {body ? L(`परीक्षा कराने वाली संस्था: ${nm(body)}। `, `Conducted by ${nm(body)}. `) : null}
        {/* A student sees no guides here: those are in their own menu. */}
        {!isStudent || examCourses.length || hasSyllabus ? examPageHas({ courses: examCourses.length > 0, syllabus: hasSyllabus }, locale) : null}
      </p>

      <h2 className="mb-4 mt-8 text-xl font-black text-navy-900">{L('कोर्स', 'Courses')}</h2>
      {examCourses.length === 0 ? (
        <div className="rounded-lg border border-line bg-white p-6 text-sm text-muted">
          {isStudent
            ? L('इस परीक्षा के लिए कोर्स जल्द आ रहे हैं।', 'Courses for this exam are coming soon.')
            : L('इस परीक्षा के लिए कोर्स जल्द आ रहे हैं। नए कोर्स की सूचना पाने के लिए साइन अप करें।', 'Courses for this exam are coming soon. Sign up to be notified when they launch.')}
          {isStudent ? null : (
            <div className="mt-3">
              <Link href={`/${locale}/login`} className="rounded-md bg-orange-500 px-4 py-2 text-sm font-extrabold text-white">{L('साइन अप करें', 'Sign up')}</Link>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {examCourses.map((c) => (
            <Link
              key={c.id}
              href={`/${locale}/courses/${c.id}`}
              className="rounded-lg border border-line bg-white p-5 shadow-sm transition hover:border-orange-500 hover:shadow-md"
            >
              <div className="mb-1 text-xs font-extrabold uppercase text-teal-600">{c.code}</div>
              <div className="text-lg font-black text-navy-900">{hi ? c.titleHi : c.titleEn}</div>
              <div className="mt-3 text-sm font-extrabold text-navy-900">{L('कोर्स देखें →', 'View course →')}</div>
            </Link>
          ))}
        </div>
      )}
      {isStudent ? null : (
        <>
          <KeepExploring
            locale={locale}
            links={[
              ...(hasSyllabusPage ? [{ href: `/${locale}/exams/${exam.id}/syllabus`, title: L(`${name} सिलेबस`, `${name} syllabus`), text: hasSyllabus ? L('सभी टॉपिक एक जगह देखें।', 'See every topic in one place.') : L('अब तक जोड़े गए टॉपिक देखें।', 'See the topics added so far.') }] : []),
              ...studyLinks(locale, noAffairs),
            ]}
            posts={(posts ?? []).slice(0, 4)}
          />
          {related.length ? (
            <section className="mt-10" aria-labelledby="related-exams">
              <h2 id="related-exams" className="mb-4 text-xl font-black text-navy-900">{L('मिलती-जुलती परीक्षाएँ', 'Related exams')}</h2>
              <ul className="flex flex-wrap gap-2">
                {related.map((e) => (
                  <li key={e.id}>
                    <Link href={`/${locale}/exams/${e.id}`} prefetch={false} className="flex min-h-[44px] items-center rounded-full border border-line bg-white px-4 text-sm font-bold text-navy-900 hover:border-orange-500">{examName(e, states?.find((s) => s.id === e.stateId), locale)}</Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </>
  );

  if (isStudent) {
    return (
      <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={nm(exam)}>
        {content}
      </StudentShell>
    );
  }

  return (
    <>
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="mx-auto max-w-5xl px-4 py-10">{content}</main>
      <SiteFooter locale={locale} />
    </>
  );
}
