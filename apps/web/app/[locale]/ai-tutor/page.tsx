import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { PublicHeader } from '@/components/PublicHeader';
import { SyllabusChat } from '@/components/site/mockups';
import { BTN_ON_INK, BTN_SAFFRON, Badge, ClosingCta, FaqList, H1, H2, SiteFooter, WRAP, type Status } from '@/components/site/ui';
import { resolveLocale } from '@/lib/i18n';
import { PLAN_MONTHS, planPriceMinor } from '@rajyarank/contracts';
import { monthsLabel, planIncludes } from '@/lib/plans';
import { askItPhrase, getPlanExams, getSiteFacts, rupees } from '@/lib/site';
import { SITE_CLASS } from '@/lib/site-fonts';
import { getMe } from '@/lib/student';
import { faqJsonLd, type Faq } from '@/lib/marketing-faq';

export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const SECTION = 'py-14 md:py-[72px]';

const copy = (hi: boolean) => ({
  title: hi ? 'RajyaRank AI ट्यूटर: हर परीक्षा और कक्षा के लिए, हिंदी में' : 'RajyaRank AI Tutor for exams and school, in Hindi and English',
  description: hi
    ? 'RajyaRank AI ट्यूटर हिंदी और अंग्रेज़ी में आपके स्तर पर समझाता है, जवाब से पहले संकेत देता है और अभ्यास बनाता है। देखें यह कैसे काम करता है, प्लान और सुरक्षा।'
    : 'RajyaRank AI Tutor explains at your level in Hindi or English, gives hints before answers and makes practice for you. See how it works, the plans and how it keeps students safe.',
});

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const { title, description } = copy(locale === 'hi');
  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: `/${locale}/ai-tutor`,
      languages: { 'hi-IN': '/hi/ai-tutor', 'en-IN': '/en/ai-tutor', 'x-default': '/en/ai-tutor' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/ai-tutor`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/** The public page about the tutor. The tutor itself is at /tutor. */
export default async function AiTutorPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [me, facts] = await Promise.all([getMe((await cookies()).toString()), getSiteFacts()]);
  const status: Status = facts.tutorLive ? 'live' : 'starting';
  const { title, description } = copy(hi);

  const steps: [string, string, Status][] = [
    [L('अपने तरीके से पूछें', 'Ask your way'), askItPhrase(hi, facts.askByPhoto, facts.askByVoice), status],
    [L('अपनी परीक्षा या कक्षा चुनें', 'Choose your exam or class'), L('ट्यूटर उसी के विषयों और टॉपिक पर, आपके स्तर पर समझाता है।', 'The tutor keeps to its subjects and topics, and explains at your level.'), status],
    [L('सिलेबस और प्लान पाएँ', 'Get a syllabus and a plan'), L('किसी भी परीक्षा का नाम बताएँ: ट्यूटर उसका सिलेबस बनाएगा, फिर आपकी तारीख और समय से हफ़्ते का प्लान।', 'Name any exam: the tutor will draft its syllabus with you, then turn your exam date and hours a day into a weekly plan.'), 'coming'],
    [L('सीखें और अभ्यास करें', 'Learn and practise'), L('हर टॉपिक पर सीखें, उदाहरण देखें, अभ्यास करें और खुद को जाँचें। जवाब से पहले संकेत।', 'Learn, see examples, practise and check yourself on each topic, with hints before answers.'), status],
    [L('सुधार करते रहें', 'Keep improving'), L('कमज़ोर टॉपिक छोटे री-टेस्ट के लिए लौटते हैं, और अभिभावक को हफ़्ते का सार मिलता है।', 'Weak topics come back for short re-tests, and parents get a weekly summary.'), status],
  ];
  const learners: [string, string, Status | null][] = [
    [
      L('स्कूल के छात्र, नर्सरी से 12', 'School students, Nursery to 12'),
      L('कोई भी बोर्ड। अपने स्कूल के विषय जोड़ें; सिलेबस की फ़ोटो से जोड़ना जल्द आ रहा है। कक्षा 2 तक अभिभावक साथ बैठते हैं।', 'Any board. Add your school subjects; adding them from a photo of your syllabus is coming soon. Up to Class 2, a parent sits alongside.'),
      facts.schoolClasses ? null : 'starting',
    ],
    [
      L('सरकारी नौकरी और प्रवेश परीक्षा के अभ्यर्थी', 'Government job and entrance aspirants'),
      L('UPSC, SSC, बैंकिंग, रेलवे, BPSC और दूसरे राज्यों की PSC, और नई परीक्षाएँ जुड़ रही हैं। सिलेबस, अभ्यास और आधिकारिक सूचनाएँ एक जगह।', 'UPSC, SSC, banking, railways, BPSC and other state PSCs, with more exams being added. Syllabus, practice and official notices in one place.'),
      null,
    ],
    [
      L('कोचिंग संस्थानों के छात्र', 'Students of coaching institutes'),
      L('आपके संस्थान के कोर्स और बैच पहले आते हैं, और ट्यूटर कक्षाओं के बीच मदद करता है, संस्थान के AI क्रेडिट से।', 'Your institute’s courses and batches come first, and the tutor helps between classes, paid from the institute’s AI credits.'),
      null,
    ],
  ];
  const safety: [string, string, Status][] = [
    [L('पहले अभिभावक की पुष्टि', 'Parents confirm first'), L('18 से कम उम्र का कोई छात्र तब तक ट्यूटर इस्तेमाल नहीं करता जब तक अभिभावक कोड से पुष्टि न करें।', 'Nobody under 18 uses the tutor until a parent confirms by a code.'), facts.parentConfirms ? status : 'starting'],
    [L('सिर्फ़ पढ़ाई के विषय', 'Study topics only'), L('ट्यूटर पढ़ाई पर ही रहता है और बाकी बातों से वापस पढ़ाई पर लाता है।', 'It stays on studying, and steers other talk back to it.'), status],
    [L('निजी चैट', 'Private chats'), L('शिक्षक और संस्थान टॉपिक और प्रगति देखते हैं, आपकी चैट कभी नहीं।', 'Teachers and institutes see topics and progress, never your chats.'), status],
    [L('आधिकारिक स्रोतों से जानकारी', 'Facts from official sources'), L('परीक्षा की तारीख, फ़ीस और पात्रता सिर्फ़ आधिकारिक सूचनाओं से, लिंक के साथ।', 'Exam dates, fees and eligibility only from official notices, with the link.'), status],
    [L('दिखाने से पहले जाँच', 'Checked before you see it'), L('अभ्यास प्रश्न और गणित के जवाब आप तक पहुँचने से पहले जाँचे जाएँगे।', 'Practice questions and maths answers will be checked before they reach you.'), 'coming'],
    [L('“यह गलत लगता है”', 'This looks wrong'), L('एक टैप से गलती बताएँ, और हमारी टीम हर रिपोर्ट देखेगी।', 'One tap will report a mistake, and our team will review every report.'), 'coming'],
  ];

  const goodFor: Record<string, string> = {
    FREE: L('आज़माने और रोज़ एक टॉपिक के लिए', 'Trying it and one topic a day'),
    EARLY_YEARS: L('नर्सरी से UKG, अभिभावक के साथ', 'Nursery to UKG, with a parent'),
    SUBJECT: L('एक कमज़ोर विषय', 'One weak subject'),
    CLASS: L('पूरी कक्षा या एक परीक्षा', 'A whole class or one exam'),
    FAMILY: L('एक से ज़्यादा बच्चे', 'More than one child'),
  };
  const hasExams = facts.onePlanList && (await getPlanExams()).length > 0;
  const plans = ['FREE', 'EARLY_YEARS', 'SUBJECT', 'CLASS', 'FAMILY'].flatMap((code) => facts.plans.filter((p) => p.code === code));

  // Answer-first, so the question and its true-today answer are the same
  // words search engines and the page both show (OL-11).
  const faqs: Faq[] = [
    {
      id: 'no-institute',
      q: L('क्या RajyaRank AI ट्यूटर के लिए स्कूल या कोचिंग संस्थान ज़रूरी है?', 'Do I need a school or coaching institute to use RajyaRank AI Tutor?'),
      a: L('नहीं। कोई भी छात्र मुफ़्त साइन अप करके आज ही शुरू कर सकता है, बिना किसी स्कूल या संस्थान के।', 'No. Any student can sign up free and start today, without a school or institute.'),
    },
    {
      id: 'how-ask',
      q: L('मैं ट्यूटर से सवाल कैसे पूछ सकता हूँ?', 'How can I ask the tutor a question?'),
      a: askItPhrase(hi, facts.askByPhoto, facts.askByVoice),
    },
    {
      id: 'which-classes',
      q: L('क्या RajyaRank AI ट्यूटर नर्सरी से कक्षा 12 तक हर कक्षा के लिए है?', 'Is RajyaRank AI Tutor ready for every class, Nursery to Class 12?'),
      a: facts.schoolClasses
        ? L('हाँ। नर्सरी से कक्षा 12 तक हर कक्षा खुली है, साथ ही सरकारी नौकरी और प्रवेश परीक्षा के अभ्यर्थियों के लिए भी।', 'Yes. Every class from Nursery to Class 12 is open today, alongside government job and entrance exam aspirants.')
        : L('नर्सरी से कक्षा 12 तक हर कक्षा के लिए यह जल्द शुरू हो रहा है। सरकारी नौकरी और प्रवेश परीक्षा के अभ्यर्थी आज भी इस्तेमाल कर सकते हैं।', 'Every class from Nursery to Class 12 is starting soon. Government job and entrance exam aspirants can already use it today.'),
    },
  ];

  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'WebPage', name: title, description, url: `${SITE}/${locale}/ai-tutor`, inLanguage: hi ? 'hi-IN' : 'en-IN', isPartOf: { '@type': 'WebSite', name: 'RajyaRank', url: SITE } },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'RajyaRank', item: `${SITE}/${locale}` },
        { '@type': 'ListItem', position: 2, name: L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor'), item: `${SITE}/${locale}/ai-tutor` },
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
          <div className={`${WRAP} grid items-center gap-10 pb-16 pt-12 lg:grid-cols-[1.25fr_1fr] lg:gap-12 lg:pb-24 lg:pt-[72px]`}>
            <div className="flex min-w-0 flex-col items-start gap-5">
              <span className="rounded-full bg-site-saffron px-3.5 py-1.5 text-[13px] font-semibold text-site-ink">{facts.tutorLive ? L('अब लाइव', 'Live now') : L('जल्द शुरू', 'Starting soon')}</span>
              <h1 className={`${H1} lg:text-[60px] lg:[&:lang(hi)]:text-[48px]`}>{L('आपका अपना RajyaRank AI ट्यूटर, हर कक्षा और हर परीक्षा के लिए', 'Your own RajyaRank AI Tutor, for any class and any exam')}</h1>
              <p className="max-w-[600px] text-[17px] leading-[1.55] text-site-soft md:text-[19px]">{L('हिंदी या अंग्रेज़ी में पूछें। ट्यूटर आपके स्तर पर समझाता है, जवाब से पहले संकेत देता है और आपके लिए अभ्यास बनाता है। शुरू करने के लिए स्कूल या कोचिंग ज़रूरी नहीं।', 'Ask in Hindi or English. The tutor explains at your level, gives hints before answers and makes practice for you. No school or coaching needed to start.')}</p>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <Link prefetch={false} href={`/${locale}/signup`} className={BTN_SAFFRON}>{L('मुफ़्त शुरू करें', 'Start free')}</Link>
                <Link prefetch={false} href={`/${locale}/request-demo`} className={BTN_ON_INK}>{L('अपने संस्थान में जोड़ें', 'Add it to your institute')}</Link>
              </div>
            </div>
            <SyllabusChat hi={hi} status="coming" />
          </div>
        </section>

        <section id="how">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-7`}>
            <h2 className={heading}>{L('यह कैसे काम करता है', 'How it works')}</h2>
            <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {steps.map(([name, body, s], i) => (
                <li key={name} className="flex flex-col gap-2 rounded-lg border border-site-rule p-5">
                  <div className="flex items-center justify-between gap-2"><span className="font-display text-[28px] font-extrabold text-site-sky-ink" aria-hidden="true">{i + 1}</span><Badge status={s} hi={hi} /></div>
                  <h3 className="text-[17px] font-bold leading-snug">{name}</h3>
                  <p className="text-sm leading-[1.5] text-site-body">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="learners" className="bg-site-mist">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-6`}>
            <h2 className={heading}>{L('हर सीखने वाले के लिए', 'Made for every learner')}</h2>
            <div className="grid gap-4 lg:grid-cols-3">
              {learners.map(([name, body, s]) => (
                <article key={name} className="flex flex-col items-start gap-2.5 rounded-card bg-white p-7">
                  {s ? <Badge status={s} hi={hi} /> : null}
                  <h3 className="text-xl font-bold leading-snug">{name}</h3>
                  <p className="text-[15px] leading-[1.55] text-site-body">{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="safety">
          <div className={`${WRAP} ${SECTION} grid gap-10 lg:grid-cols-[1fr_1.7fr] lg:gap-12`}>
            <div>
              <h2 className={heading}>{L('बच्चों के लिए सुरक्षित, जानकारी में सावधान', 'Safe for children, careful with facts')}</h2>
              <p className="mt-3.5 text-base leading-[1.55] text-site-body">{L('AI से गलती हो सकती है। इसलिए ट्यूटर अपने स्रोत दिखाता है और पक्का न होने पर बता देता है।', 'An AI can make mistakes, so the tutor shows its sources and says when it isn’t sure.')}</p>
            </div>
            <ul className="grid gap-3.5 sm:grid-cols-2">
              {safety.map(([name, body, s]) => (
                <li key={name} className="flex flex-col gap-1.5 rounded-md border border-site-rule p-[18px]">
                  <div className="flex items-start justify-between gap-2"><h3 className="text-[15px] font-bold leading-snug">{name}</h3><Badge status={s} hi={hi} /></div>
                  <p className="text-sm leading-[1.5] text-site-body">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {plans.length ? (
          <section id="plans" className="bg-site-mist">
            <div className={`${WRAP} ${SECTION} flex flex-col gap-5`}>
              <h2 className={heading}>{L('हर प्लान में RajyaRank AI ट्यूटर के प्रश्न', 'RajyaRank AI Tutor questions in each plan')}</h2>
              {/* A table from tablets up; on a phone each plan is a small card. */}
              <table className="w-full overflow-hidden rounded-2xl bg-white text-[15px]">
                <thead className="rr-visually-hidden md:!static md:table-header-group">
                  <tr className="hidden text-left text-[13px] text-site-body md:table-row">
                    <th scope="col" className="px-5 py-4">{L('प्लान', 'Plan')}</th>
                    <th scope="col" className="px-5 py-4">{L('कीमत', 'Price')}</th>
                    <th scope="col" className="px-5 py-4">{facts.onePlanList ? L('क्या शामिल है', 'What’s included') : L('रोज़ के ट्यूटर प्रश्न (नियोजित, बदल सकते हैं)', 'Tutor questions a day (planned, may change)')}</th>
                    {facts.onePlanList ? null : <th scope="col" className="px-5 py-4">{L('किसके लिए', 'Good for')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.id} className="block border-t border-site-rule p-5 first:border-t-0 md:table-row md:p-0 md:first:border-t">
                      <th scope="row" className="block text-left text-lg font-bold md:table-cell md:px-5 md:py-4 md:text-[15px]">{p.code === 'CLASS' ? L('कक्षा या परीक्षा', 'Class or Exam') : hi ? p.nameHi : p.nameEn}</th>
                      <td className="block md:table-cell md:px-5 md:py-4">
                        {facts.onePlanList && p.priceMonthlyMinor
                          ? PLAN_MONTHS.flatMap((m) => { const price = planPriceMinor(p, m); return price ? [<span key={m} className="block">{rupees(price)} <span className="text-site-body">{L(`${monthsLabel(m, true, true)} के लिए`, `for ${monthsLabel(m, false)}`)}</span></span>] : []; })
                          : p.priceMonthlyMinor ? L(`${rupees(p.priceMonthlyMinor)} प्रति माह`, `${rupees(p.priceMonthlyMinor)} a month`) : '₹0'}
                        {p.trialDays && !facts.onePlanList ? L(`, ${p.trialDays} दिन मुफ़्त`, `, ${p.trialDays}-day free trial`) : ''}
                      </td>
                      {facts.onePlanList ? <td className="block pt-2 md:table-cell md:px-5 md:py-4"><ul className="list-disc space-y-1 pl-5">{planIncludes(p, hasExams, hi).map((x) => <li key={x}>{x}</li>)}</ul></td> : <><td className="block md:table-cell md:px-5 md:py-4">
                        <span className="font-bold">{p.dailyTutorQuestionCap ?? L('कोई सीमा नहीं', 'No limit')}{p.maxChildren ? L(' हर बच्चे को', ' per child') : ''}</span>
                        <span className="text-site-body md:hidden"> {L('ट्यूटर प्रश्न रोज़ (नियोजित, बदल सकते हैं)', 'tutor questions a day (planned, may change)')}</span>
                      </td>
                      <td className="block text-site-body md:table-cell md:px-5 md:py-4">{goodFor[p.code]}{p.maxChildren ? L(`, ${p.maxChildren} बच्चों तक`, `, up to ${p.maxChildren}`) : ''}</td></>}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-sm leading-[1.6] text-site-body">
                {facts.onePlanList ? '' : L('रोज़ की ये संख्याएँ नियोजित हैं और बदल सकती हैं। ', 'The daily numbers are planned and may change. ')}
                {L('संस्थान के छात्र पहले अपने संस्थान के AI क्रेडिट इस्तेमाल करते हैं।', 'Institute students use their institute’s AI credits first.')}{' '}
                {facts.onePlanList ? <>{L('कीमत में टैक्स शामिल है। जब तक आप ऑटोपे चालू न करें, प्लान अपने आप नहीं बढ़ता।', 'Prices include taxes. A plan doesn’t renew unless you turn on autopay.')} <Link href={`/${locale}/pricing`} className="font-bold underline">{L('प्लान लें', 'Choose a plan')}</Link>{L('। ', '. ')}</> : null}
                {facts.parentPays ? L('18 से कम उम्र के छात्र के किसी भी प्लान का भुगतान अभिभावक करते हैं।', 'A parent pays for any plan of a student under 18.') : null}
              </p>
            </div>
          </section>
        ) : null}

        <section id="faq" className="bg-site-mist">
          <div className={`${WRAP} ${SECTION} grid gap-10 lg:grid-cols-[1fr_1.9fr] lg:gap-12`}>
            <h2 className={heading}>{L('सामान्य प्रश्न', 'Common questions')}</h2>
            <FaqList faqs={faqs} />
          </div>
        </section>

        <ClosingCta locale={locale} title={L('छात्र के रूप में आज़माएँ, या अपने संस्थान के बैचों के साथ देखें', 'Try it as a student, or see it with your institute’s batches')} />
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
