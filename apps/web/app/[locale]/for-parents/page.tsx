import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { PublicHeader } from '@/components/PublicHeader';
import { BTN_INK, BTN_SAFFRON, Badge, ClosingCta, FaqList, H1, H2, SiteFooter, WRAP, type Status } from '@/components/site/ui';
import { resolveLocale } from '@/lib/i18n';
import { askItPhrase, getSiteFacts } from '@/lib/site';
import { SITE_CLASS } from '@/lib/site-fonts';
import { faqJsonLd, type Faq } from '@/lib/marketing-faq';
import { getMe } from '@/lib/student';

export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
const SECTION = 'py-14 md:py-[72px]';

const copy = (hi: boolean) => ({
  title: hi ? 'अभिभावकों के लिए: RajyaRank पर आपका बच्चा क्या कर सकता है — RajyaRank' : 'For parents: what your child can do on RajyaRank',
  description: hi
    ? 'अभिभावक के लिए RajyaRank की सहमति, भुगतान, साप्ताहिक सारांश और प्रगति पेज की पूरी जानकारी, एक ही जगह।'
    : 'Everything a parent needs to know about consent, payment, the weekly summary and the progress page on RajyaRank, in one place.',
});

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const { title, description } = copy(locale === 'hi');
  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: `/${locale}/for-parents`,
      languages: { 'hi-IN': '/hi/for-parents', 'en-IN': '/en/for-parents', 'x-default': '/en/for-parents' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/for-parents`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/** For parents, not the child: consent, payment, the weekly summary and the
 *  progress page, each described only when its own switch is on (OL-11). */
export default async function ForParentsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [me, facts] = await Promise.all([getMe((await cookies()).toString()), getSiteFacts()]);
  const { title, description } = copy(hi);
  const consentStatus: Status = facts.parentConfirms ? 'live' : 'starting';
  const linkStatus: Status = facts.parentLinkLive ? 'live' : 'coming';
  const summaryStatus: Status = facts.parentSummaryLive ? 'live' : 'coming';

  const cards: [string, string, Status][] = [
    [
      L('सहमति', 'Consent'),
      facts.parentConfirms
        ? L('18 से कम उम्र के किसी भी छात्र के ट्यूटर इस्तेमाल करने से पहले आप एक कोड से पुष्टि करते हैं।', 'Before anyone under 18 uses the tutor, you confirm with a code.')
        : L('यह जल्द शुरू हो रहा है। अभी किसी भी उम्र का छात्र ट्यूटर इस्तेमाल कर सकता है।', 'This is starting soon. Right now a student of any age can use the tutor.'),
      consentStatus,
    ],
    [
      L('भुगतान', 'Payment'),
      facts.parentPays
        ? L('18 से कम उम्र के छात्र के किसी भी प्लान का भुगतान आप करते हैं, आपका बच्चा नहीं।', 'You pay for any plan of a student under 18 — not your child.')
        : L('अभी छात्र खुद भी भुगतान कर सकते हैं। अभिभावक-ही-भुगतान करे, यह जल्द शुरू हो रहा है।', 'Right now a student can pay for themselves too. Parent-only payment is starting soon.'),
      facts.parentPays ? 'live' : 'starting',
    ],
    [
      L('साप्ताहिक सारांश', 'Weekly summary'),
      facts.parentSummaryLive
        ? L('हर रविवार आपके ईमेल पर बच्चे के हफ़्ते का सारांश आता है।', 'Every Sunday, a summary of your child’s week lands in your email.')
        : L('यह जल्द आ रहा है।', 'This is coming soon.'),
      summaryStatus,
    ],
    [
      L('प्रगति पेज', 'Progress page'),
      facts.parentLinkLive
        ? L('आपका बच्चा आपको एक लिंक भेज सकता है, जो बिना खाता बनाए उनकी प्रगति दिखाता है।', 'Your child can send you a link that shows their progress, with no account of your own needed.')
        : L('यह जल्द आ रहा है।', 'This is coming soon.'),
      linkStatus,
    ],
  ];

  const faqs: Faq[] = [
    {
      id: 'consent-needed',
      q: L('क्या मुझे ट्यूटर इस्तेमाल करने से पहले सहमति देनी होगी?', 'Do I need to give consent before my child uses the AI tutor?'),
      a: facts.parentConfirms
        ? L('हाँ, 18 से कम उम्र के किसी भी छात्र के लिए। आपको भेजे गए कोड से पुष्टि करें।', 'Yes, for anyone under 18. Confirm with the code sent to you.')
        : L('अभी नहीं — यह जल्द शुरू हो रहा है।', 'Not yet — this is starting soon.'),
    },
    {
      id: 'see-progress',
      q: L('क्या मैं बिना ऐप डाउनलोड किए अपने बच्चे की प्रगति देख सकता हूँ?', 'Can I see my child’s progress without downloading an app?'),
      a: facts.parentLinkLive
        ? L('हाँ, अपने बच्चे से लिंक माँगें। यह ब्राउज़र में खुलता है, कोई खाता नहीं चाहिए।', 'Yes — ask your child for the link. It opens in a browser, no account needed.')
        : L('यह जल्द आ रहा है। तब तक अपने बच्चे से उनकी प्रगति दिखाने को कहें।', 'This is coming soon. Until then, ask your child to show you their progress.'),
    },
    {
      id: 'who-pays',
      q: L('मेरे बच्चे के प्लान का भुगतान कौन करता है?', 'Who pays for my child’s plan?'),
      a: facts.parentPays
        ? L('18 से कम उम्र के लिए अभिभावक भुगतान करते हैं।', 'A parent pays for anyone under 18.')
        : L('अभी छात्र खुद भी भुगतान कर सकते हैं।', 'Right now a student can also pay for themselves.'),
    },
    {
      id: 'child-private',
      q: L('क्या मैं अपने बच्चे की चैट पढ़ सकता हूँ?', 'Can I read my child’s chats with the tutor?'),
      a: L('नहीं, चैट निजी रहती हैं। आप टॉपिक और प्रगति देखते हैं, कभी भी पूरी चैट नहीं।', 'No, chats stay private. You see topics and progress, never the chat itself.'),
    },
  ];

  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'WebPage', name: title, description, url: `${SITE}/${locale}/for-parents`, inLanguage: hi ? 'hi-IN' : 'en-IN', isPartOf: { '@type': 'WebSite', name: 'RajyaRank', url: SITE } },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'RajyaRank', item: `${SITE}/${locale}` },
        { '@type': 'ListItem', position: 2, name: L('अभिभावकों के लिए', 'For parents'), item: `${SITE}/${locale}/for-parents` },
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
            <h1 className={`${H1} max-w-[780px] lg:text-[56px] lg:[&:lang(hi)]:text-[46px]`}>{L('आपका बच्चा RajyaRank पर क्या कर सकता है, और आप क्या देख सकते हैं', 'What your child can do on RajyaRank, and what you can see')}</h1>
            <p className="max-w-[640px] text-[17px] leading-[1.55] text-site-soft md:text-[19px]">{L('सहमति, भुगतान और प्रगति — सब कुछ एक ही जगह, बिना किसी स्कूल या संस्थान के।', 'Consent, payment and progress — all in one place, with no school or institute needed.')}</p>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Link prefetch={false} href={`/${locale}/school-learning`} className={BTN_SAFFRON}>{L('स्कूल की पढ़ाई देखें', 'See school learning')}</Link>
              <Link prefetch={false} href={`/${locale}/ai-tutor`} className={BTN_INK}>{L('RajyaRank AI ट्यूटर कैसे काम करता है', 'See how RajyaRank AI Tutor works')}</Link>
            </div>
          </div>
        </section>

        <section id="controls">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-6`}>
            <h2 className={heading}>{L('आपके नियंत्रण में क्या है', 'What is in your control')}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {cards.map(([name, body, s]) => (
                <article key={name} className="flex flex-col gap-1.5 rounded-[18px] border border-site-rule p-[18px]">
                  <div className="flex items-start justify-between gap-2"><h3 className="text-base font-bold leading-snug">{name}</h3><Badge status={s} hi={hi} /></div>
                  <p className="text-sm leading-[1.5] text-site-body">{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="safety" className="bg-site-mist">
          <div className={`${WRAP} ${SECTION} flex flex-col gap-3`}>
            <h2 className={heading}>{L('बच्चों के लिए सुरक्षित', 'Safe for children')}</h2>
            <p className="max-w-[720px] text-base leading-[1.6] text-site-body">
              {askItPhrase(hi, facts.askByPhoto, facts.askByVoice)}{' '}
              {L('ट्यूटर पढ़ाई के विषयों पर ही रहता है, आपकी चैट कभी निजी नहीं छोड़ता, और परीक्षा की जानकारी सिर्फ़ आधिकारिक सूचनाओं से लेता है।', 'The tutor stays on study topics, never shares your child’s chats, and takes exam facts only from official notices.')}
            </p>
          </div>
        </section>

        <section id="faq">
          <div className={`${WRAP} ${SECTION} grid gap-10 lg:grid-cols-[1fr_1.9fr] lg:gap-12`}>
            <h2 className={heading}>{L('सामान्य प्रश्न', 'Common questions')}</h2>
            <FaqList faqs={faqs} />
          </div>
        </section>

        <ClosingCta locale={locale} title={L('आज ही अपने बच्चे के साथ शुरू करें', 'Start with your child today')} />
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
