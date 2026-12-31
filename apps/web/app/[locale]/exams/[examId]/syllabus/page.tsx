import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import type { PublicCheckedSyllabus, PublicSyllabusNode, PublicSyllabusView, SyllabusTopic } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import { StudentShell } from '@/components/StudentShell';
import type { ExamRef, StateRef } from '@/components/ExamExplorer';
import { examName } from '@/lib/exam-name';
import { MIN_SYLLABUS_TOPICS, SYLLABUS_ROWS, syllabusLanguages, type SyllabusRow } from '@/lib/public-syllabus';
import FeaturePausedPage from '../../../feature-paused/page';

export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

const topicCount = (s: PublicSyllabusView) => (s.syllabusAvailable ? s.totalConcepts : (s.checkedAiDraft?.topics.length ?? 0));

export async function generateMetadata(props: { params: Promise<{ locale: string; examId: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const [exams, states, rows, syllabus] = await Promise.all([
    apiFetchServer<ExamRef[]>('/exams', ''),
    apiFetchServer<StateRef[]>('/states', ''),
    apiFetchServer<(string | SyllabusRow)[]>(SYLLABUS_ROWS, ''),
    apiFetchServer<PublicSyllabusView>(`/exams/${params.examId}/syllabus?locale=${locale}`, ''),
  ]);
  const exam = exams?.find((e) => e.id === params.examId);
  const name = exam ? examName(exam, states?.find((s) => s.id === exam.stateId), locale) : hi ? 'परीक्षा' : 'Exam';
  const title = hi ? `${name} सिलेबस` : `${name} Syllabus`;
  const topics = syllabus ? topicCount(syllabus) : 0;
  const description =
    topics >= MIN_SYLLABUS_TOPICS
      ? hi
        ? `${name} का सिलेबस, टॉपिक के हिसाब से: ${topics} टॉपिक एक जगह पर।`
        : `The ${name} syllabus, topic by topic: ${topics} topics in one place.`
      : hi
        ? `${name} के सिलेबस के वे टॉपिक, जो RajyaRank पर अब तक जोड़े गए हैं।`
        : `The topics of the ${name} syllabus added on RajyaRank so far.`;
  // Only the languages that search may show are named as each other's version.
  const languages = syllabusLanguages(rows, params.examId);
  const at = (l: string) => `/${l}/exams/${params.examId}/syllabus`;
  return {
    title,
    description,
    ...(languages.includes(locale) ? {} : { robots: { index: false, follow: true } }),
    alternates: {
      canonical: at(locale),
      languages: languages.includes(locale)
        ? { ...(languages.includes('hi') ? { 'hi-IN': at('hi') } : {}), ...(languages.includes('en') ? { 'en-IN': at('en') } : {}), 'x-default': at(languages.includes('en') ? 'en' : 'hi') }
        : undefined,
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/exams/${params.examId}/syllabus`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

function ConceptNode({ node, locale, hi, depth }: { node: PublicSyllabusNode; locale: string; hi: boolean; depth: number }) {
  const name = hi ? node.nameHi : node.nameEn;
  const Heading = depth === 0 ? 'h2' : 'h3';
  return (
    <section className="mb-6">
      <Heading className={depth === 0 ? 'text-xl font-black text-navy-900' : 'mt-4 text-base font-extrabold text-navy-800'}>
        {name}
      </Heading>
      {node.lessons.length > 0 ? (
        <ul className="mt-2 ml-1 list-disc space-y-1 pl-4 text-sm">
          {node.lessons.map((l) => (
            <li key={l.lessonId}>
              <Link href={`/${locale}/learn/${l.lessonId}`} className="text-teal-700 hover:underline">
                {hi ? l.titleHi : l.titleEn}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {node.children.length > 0 ? (
        <div className="mt-2 border-l-2 border-line pl-4">
          {node.children.map((child) => (
            <ConceptNode key={child.id} node={child} locale={locale} hi={hi} depth={depth + 1} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

const hasLessons = (nodes: PublicSyllabusNode[]): boolean => nodes.some((n) => n.lessons.length > 0 || hasLessons(n.children));

function flattenForItemList(nodes: PublicSyllabusNode[], hi: boolean): { name: string }[] {
  const out: { name: string }[] = [];
  for (const n of nodes) {
    out.push({ name: hi ? n.nameHi : n.nameEn });
    out.push(...flattenForItemList(n.children, hi));
  }
  return out;
}

/** The checked AI draft's flat topic list (OL-12 follow-up), grouped by
 *  subject then chapter the same way ConceptNode groups RajyaRank's own —
 *  it carries no Hi/En pair, just the one locale it was drafted in. */
function CheckedAiSyllabus({ draft, hi }: { draft: PublicCheckedSyllabus; hi: boolean }) {
  const L = (h: string, e: string) => (hi ? h : e);
  const bySubject = new Map<string, Map<string, SyllabusTopic[]>>();
  for (const t of draft.topics) {
    const chapters = bySubject.get(t.subject) ?? new Map<string, SyllabusTopic[]>();
    const list = chapters.get(t.chapter ?? '') ?? [];
    list.push(t);
    chapters.set(t.chapter ?? '', list);
    bySubject.set(t.subject, chapters);
  }
  const day = (d: string) => new Intl.DateTimeFormat(draft.locale === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(d));
  const chip = 'rounded-full px-2.5 py-1 text-[11px] font-bold';
  return (
    <>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <span className={`${chip} bg-[#FFF4E8] text-[#7A3E00]`}>{draft.source === 'AI' ? L('AI ड्राफ़्ट: इसकी कोई आधिकारिक पुष्टि नहीं', 'AI draft: not confirmed by any official page') : L('AI ड्राफ़्ट: आधिकारिक नोटिस से मिलाएँ', 'AI draft: check the official notice')}</span>
        <span className={`${chip} bg-teal-100 text-success`}>{L('RajyaRank ने जाँचा', 'Checked by RajyaRank')}</span>
        {draft.sourceUrl ? (
          <span className={`${chip} min-w-0 break-words bg-[#EEF1F7] text-[#28407A]`}>
            {L('स्रोत: ', 'Source: ')}
            <a href={draft.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">{draft.sourceTitle}</a>
            {L(`, ${day(draft.checkedAt)} को जाँचा गया`, `, checked on ${day(draft.checkedAt)}`)}
          </span>
        ) : (
          <span className={`${chip} bg-[#EEF1F7] text-[#28407A]`}>{L(`${day(draft.checkedAt)} को जाँचा गया`, `checked on ${day(draft.checkedAt)}`)}</span>
        )}
      </div>
      <div className="mt-4">
        {[...bySubject].map(([subject, chapters]) => (
          <section key={subject} className="mb-6">
            <h2 className="text-xl font-black text-navy-900">{subject}</h2>
            {[...chapters].map(([chapter, topics]) => (
              <div key={chapter || subject} className="mt-2 border-l-2 border-line pl-4">
                {chapter ? <h3 className="text-base font-extrabold text-navy-800">{chapter}</h3> : null}
                <ul className="mt-2 ml-1 list-disc space-y-1 pl-4 text-sm">
                  {topics.map((t, i) => <li key={i}>{t.name}</li>)}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

export default async function ExamSyllabusPage(props: { params: Promise<{ locale: string; examId: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const [me, exams, states, syllabus] = await Promise.all([
    getMe(cookie),
    apiFetchServer<ExamRef[]>('/exams', ''),
    apiFetchServer<StateRef[]>('/states', ''),
    apiFetchServer<PublicSyllabusView>(`/exams/${params.examId}/syllabus?locale=${locale}`, ''),
  ]);
  const exam = exams?.find((e) => e.id === params.examId);
  if (!exam) notFound();
  // The API always answers for a real exam unless the pages are paused. The
  // middleware normally catches that first, with a 503.
  if (!syllabus) return <FeaturePausedPage params={props.params} />;
  const name = examName(exam, states?.find((s) => s.id === exam.stateId), locale);
  const isStudent = !!me && me.kind === 'STUDENT';

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: L('परीक्षाएँ', 'Exams'), item: `${SITE}/${locale}/exams` },
      { '@type': 'ListItem', position: 2, name, item: `${SITE}/${locale}/exams/${exam.id}` },
      { '@type': 'ListItem', position: 3, name: L('सिलेबस', 'Syllabus'), item: `${SITE}/${locale}/exams/${exam.id}/syllabus` },
    ],
  };
  const itemListJsonLd = syllabus.syllabusAvailable
    ? {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        itemListElement: flattenForItemList(syllabus.concepts, hi).map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name })),
      }
    : syllabus.checkedAiDraft
      ? {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          itemListElement: syllabus.checkedAiDraft.topics.map((t, i) => ({ '@type': 'ListItem', position: i + 1, name: t.name })),
        }
      : null;

  const lastUpdated = syllabus.lastUpdatedAt
    ? new Date(syllabus.lastUpdatedAt).toLocaleDateString(hi ? 'hi-IN' : 'en-IN', { year: 'numeric', month: 'long', day: 'numeric' })
    : null;

  const content = (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      {itemListJsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListJsonLd) }} /> : null}
      <nav className="mb-4 text-sm text-muted">
        <Link href={`/${locale}/exams`} className="hover:underline">{L('परीक्षाएँ', 'Exams')}</Link> /{' '}
        <Link href={`/${locale}/exams/${exam.id}`} className="hover:underline">{name}</Link> /{' '}
        <span className="text-ink">{L('सिलेबस', 'Syllabus')}</span>
      </nav>
      <div className="mb-1 text-xs font-extrabold uppercase text-orange-600">{exam.code}</div>
      <h1 className="text-3xl font-black text-navy-950">{L(`${name} सिलेबस`, `${name} Syllabus`)}</h1>

      {syllabus.syllabusAvailable ? (
        <>
          <p className="mt-3 max-w-2xl text-sm text-muted">
            {syllabus.totalConcepts >= MIN_SYLLABUS_TOPICS
              ? L(
                  `${name} के सिलेबस में ${syllabus.totalConcepts} टॉपिक हैं${syllabus.latestSyllabusVersion ? `, ${syllabus.latestSyllabusVersion} सिलेबस के अनुसार` : ''}।`,
                  `The ${name} syllabus covers ${syllabus.totalConcepts} topics${syllabus.latestSyllabusVersion ? `, per the ${syllabus.latestSyllabusVersion} syllabus` : ''}.`,
                )
              : L(
                  `यह पूरा सिलेबस नहीं है। RajyaRank ने अब तक ${name} के ${syllabus.totalConcepts} टॉपिक जोड़े हैं।`,
                  `This is not the full syllabus. RajyaRank has added ${syllabus.totalConcepts} ${syllabus.totalConcepts === 1 ? 'topic' : 'topics'} of the ${name} syllabus so far.`,
                )}
            {lastUpdated ? L(` आख़िरी बार ${lastUpdated} को अपडेट किया गया।`, ` Last updated ${lastUpdated}.`) : null}
            {hasLessons(syllabus.concepts) ? L(' टॉपिक से जुड़े पाठ नीचे दिए गए हैं।', ' Lessons for the topics are linked below.') : null}
          </p>
          <div className="mt-6">
            {syllabus.concepts.map((node) => (
              <ConceptNode key={node.id} node={node} locale={locale} hi={hi} depth={0} />
            ))}
          </div>
        </>
      ) : syllabus.checkedAiDraft ? (
        <CheckedAiSyllabus draft={syllabus.checkedAiDraft} hi={hi} />
      ) : (
        <div className="mt-6 rounded-lg border border-line bg-white p-6 text-sm text-muted">
          {L(
            `RajyaRank ने अभी ${name} का सिलेबस नहीं जोड़ा है। आधिकारिक सूचना देखें।`,
            `RajyaRank hasn't added the ${name} syllabus yet. Check the official notice instead.`,
          )}
          {/* The notices page needs a login and is blocked for search engines. */}
          {isStudent ? (
            <div className="mt-3">
              <Link href={`/${locale}/exam-notices`} className="font-bold text-orange-600 hover:underline">{L('आधिकारिक सूचनाएँ देखें →', 'See official notices →')}</Link>
            </div>
          ) : null}
        </div>
      )}
    </>
  );

  if (isStudent) {
    return (
      <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सिलेबस', 'Syllabus')}>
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
