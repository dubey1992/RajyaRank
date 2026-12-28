import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { CLASS_LEVELS, classLabel } from '@rajyarank/contracts';
import { PublicHeader } from '@/components/PublicHeader';
import { BTN_INK, BTN_SAFFRON, Badge, ClosingCta, FaqList, H1, H2, SiteFooter, WRAP, type Status } from '@/components/site/ui';
import { resolveLocale } from '@/lib/i18n';
import { planExtras } from '@/lib/plans';
import { askItPhrase, getSiteFacts, planOf } from '@/lib/site';
import { SITE_CLASS } from '@/lib/site-fonts';
import { faqJsonLd, type Faq } from '@/lib/marketing-faq';
import { getMe } from '@/lib/student';

export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const SECTION = 'py-14 md:py-[72px]';
// Nursery to Class 12 only — college isn't part of this page's promise.
const SCHOOL_CLASSES = CLASS_LEVELS.filter((c) => c !== 'COLLEGE');

const copy = (hi: boolean) => ({
  title: hi ? 'स्कूल की पढ़ाई, नर्सरी से कक्षा 12 तक — RajyaRank' : 'School learning, Nursery to Class 12 — RajyaRank',
  description: hi
    ? 'किसी भी स्कूल या बोर्ड का छात्र नर्सरी से कक्षा 12 तक कोई भी विषय RajyaRank पर सीख सकता है, बिना किसी स्कूल या संस्थान के।'
    : 'A student from any school or board, Nursery to Class 12, can learn any subject on RajyaRank — no school or institute needed to start.',
});

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const { title, description } = copy(locale === 'hi');
  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: `/${locale}/school-learning`,
      languages: { 'hi-IN': '/hi/school-learning', 'en-IN': '/en/school-learning', 'x-default': '/en/school-learning' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/school-learning`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/** For school students and their parents: every class is open, and a photo
 *  of the school syllabus can start it (OL-11). Never claims a class, a way
 *  of asking or My subjects is live when its switch says otherwise. */
export default async function SchoolLearningPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [me, facts] = await Promise.all([getMe((await cookies()).toString()), getSiteFacts()]);
  const { title, description } = copy(hi);
  const classesStatus: Status = facts.schoolClasses ? 'live' : 'starting';
  const freePlan = planOf(facts, 'FREE');
  const earlyYears = planOf(facts, 'EARLY_YEARS');
  const extras = [...planExtras(freePlan ?? { photosPerDay: null, lookupsPerDay: null, syllabusesPerMonth: null }, hi), ...(earlyYears ? planExtras(earlyYears, hi) : [])];

  const faqs: Faq[] = [
    {
      id: 'syllabus-photo',
      q: L('क्या मेरा बच्चा स्कूल के सिलेबस की फ़ोटो से सीख सकता है?', 'Can my child learn from a photo of the school syllabus?'),
      a: facts.mySubjectsLive
        ? L(
            'हाँ। "मेरे विषय" में स्कूल के सिलेबस की फ़ोटो भेजें, ट्यूटर उसके टॉपिक पढ़ लेता है और उन्हीं पर पढ़ाई, उदाहरण और अभ्यास शुरू हो जाते हैं।',
            'Yes. Send a photo of the school syllabus in My subjects, and the tutor reads its topics and starts teaching, with examples and practice, on exactly those.',
          )
        : L(
            'अभी नहीं, यह जल्द आ रहा है। तब तक "मेरे विषय" में अपने टॉपिक खुद टाइप करके जोड़े जा सकते हैं।',
            'Not yet — this is coming soon. Until then, topics can be typed in by hand in My subjects.',
          ),
    },
    {
      id: 'which-boards',
      q: L('क्या RajyaRank हर बोर्ड के लिए है?', 'Does RajyaRank work for every school board?'),
      a: L('हाँ, CBSE, ICSE, राज्य बोर्ड या कोई और बोर्ड — हर छात्र अपने स्कूल के विषय जोड़ सकता है।', 'Yes — CBSE, ICSE, a state board or any other, every student can add their own school subjects.'),
    },
    {
      id: 'is-free',
      q: L('क्या स्कूल की पढ़ाई शुरू करना मुफ़्त है?', 'Is it free to start school learning?'),
      a: L('हाँ, मुफ़्त साइन अप करें। नर्सरी से UKG तक अभिभावक साथ बैठते हैं, और आगे बढ़ने पर एक प्लान चाहिए।', 'Yes, sign up free. Nursery to UKG has a parent sitting alongside, and a plan is needed to go further.'),
    },
    {
      id: 'how-ask',
      q: L('मेरा बच्चा सवाल कैसे पूछ सकता है?', 'How can my child ask a question?'),
      a: askItPhrase(hi, facts.askByPhoto, facts.askByVoice),
    },
  ];

  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'WebPage', name: title, description, url: `${SITE}/${locale}/school-learning`, inLanguage: hi ? 'hi-IN' : 'en-IN', isPartOf: { '@type': 'WebSite', name: 'RajyaRank', url: SITE } },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'RajyaRank', item: `${SITE}/${locale}` },
        { '@type': 'ListItem', position: 2, name: L('स्कूल की पढ़ाई', 'School learning'), item: `${SITE}/${locale}/school-learning` },
      ],
    },
    faqJsonLd(faqs),
  ];
  const heading = `${H2} md:!text-[44px] md:[&:lang(hi)]:!text-[36px]`;

  return (
    <div className={`${SITE_CLASS} bg-white text-site-ink`}>
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="[&_section]:scroll-mt-[114px] min-[1320px]:[&_section]:scroll-mt-[68px]">
        {jsonLd.map((d) => <script key={d['@type']} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(d) }} />)}

        <section className="rr-on-ink bg-site-ink text-white">
          <div className={`${WRAP} flex flex-col items-start gap-5 pb-16 pt-12 lg:pb-20 lg:pt-[72px]`}>
            <Badge status={classesStatus} hi={hi} />
            <h1 className={`${H1} max-w-[820px] lg:text-[56px] lg:[&:lang(hi)]:text-[46px]`}>{L('नर्सरी से कक्षा 12 तक, किसी भी विषय की पढ़ाई — बिना स्कूल या संस्थान के', 'Learn any school subject, Nursery to Class 12 — no school or institute needed to start')}</h1>
            <p className="max-w-[640px] text-[17px] leading-[1.55] text-site-soft md:text-[19px]">{askItPhrase(hi, facts.askByPhoto, facts.askByVoice)}</p>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Link prefetch={false} href={`/${locale}/signup`} className={BTN_SAFFRON}>{L('मुफ़्त शुरू करें', 'Start free')}</Link>
              <Link prefetch={false} href={`/${locale}/ai-tutor`} className={BTN_INK}>{L('RajyaRank AI ट्यूटर कैसे काम करता है', 'See how RajyaRank AI Tutor works')}</Link>
            </div>
          </div>
        </section>

        <section id="classes">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-6`}>
            <h2 className={heading}>{L('हर कक्षा खुली है', 'Every class is open')}</h2>
            <p className="max-w-[720px] text-base leading-[1.6] text-site-body">
              {facts.schoolClasses
                ? L('नर्सरी से कक्षा 12 तक, हर कक्षा आज साइन अप पर चुनी जा सकती है।', 'Nursery to Class 12 — every class can be chosen at sign-up today.')
                : L('नर्सरी से कक्षा 12 तक हर कक्षा के लिए यह जल्द शुरू हो रहा है।', 'Nursery to Class 12 for every class is starting soon.')}
            </p>
            <ul className="flex flex-wrap gap-2.5">
              {SCHOOL_CLASSES.map((c) => (
                <li key={c} className="flex min-h-[44px] items-center rounded-full border border-site-saffron-soft bg-white px-4 text-sm font-semibold">{classLabel(c, hi)}</li>
              ))}
            </ul>
          </div>
        </section>

        <section id="plan" className="bg-site-mist">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-4`}>
            <h2 className={heading}>{L('मुफ़्त में क्या मिलता है', 'What Free includes')}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              <li className="flex flex-col gap-1.5 rounded-md border border-site-rule bg-white p-[18px]">
                <h3 className="text-[15px] font-bold">{L('RajyaRank AI ट्यूटर से सवाल', 'RajyaRank AI Tutor questions')}</h3>
                <p className="text-sm leading-[1.5] text-site-body">{freePlan?.dailyTutorQuestionCap ? L(`रोज़ ${freePlan.dailyTutorQuestionCap} सवाल`, `${freePlan.dailyTutorQuestionCap} questions a day`) : L('उपलब्ध होने पर जानकारी यहाँ दिखेगी।', 'Shown here once available.')}</p>
              </li>
              {extras.length ? (
                <li className="flex flex-col gap-1.5 rounded-md border border-site-rule bg-white p-[18px]">
                  <h3 className="text-[15px] font-bold">{L('अतिरिक्त सीमाएँ', 'Extra limits')}</h3>
                  <p className="text-sm leading-[1.5] text-site-body">{extras.join(' ')}</p>
                </li>
              ) : null}
            </ul>
            <Link prefetch={false} href={`/${locale}/pricing`} className="self-start text-[15px] font-bold underline decoration-site-saffron decoration-2 underline-offset-4">{L('सभी छात्र प्लान देखें', 'See all student plans')}</Link>
          </div>
        </section>

        <section id="faq">
          <div className={`${WRAP} ${SECTION} grid gap-10 lg:grid-cols-[1fr_1.9fr] lg:gap-12`}>
            <h2 className={heading}>{L('सामान्य प्रश्न', 'Common questions')}</h2>
            <FaqList faqs={faqs} />
          </div>
        </section>

        <ClosingCta locale={locale} title={L('आज ही अपने स्कूल की पढ़ाई शुरू करें', 'Start your school learning today')} />
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
