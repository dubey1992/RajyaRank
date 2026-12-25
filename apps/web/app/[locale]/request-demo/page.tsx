import type { Metadata } from 'next';
import { resolveLocale } from '@/lib/i18n';
import { getSiteFacts, rupees, starterOf } from '@/lib/site';
import { SITE_CLASS } from '@/lib/site-fonts';
import { PublicHeader } from '@/components/PublicHeader';
import { DemoRequestForm } from '@/components/DemoRequestForm';
import { SiteFooter } from '@/components/site/ui';

// Not static: middleware gives every visit its own script nonce, and a saved
// copy of the page keeps the first visitor's, so the browser would block all
// its scripts for everyone after them.
export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'संस्थान के लिए मुफ़्त डेमो बुक करें' : 'Book a free demo for your institute';
  const description = hi
    ? 'अपने कोचिंग संस्थान, स्कूल या NGO के लिए RajyaRank का लाइव डेमो देखें: बैच, टेस्ट, उपस्थिति और RajyaRank AI ट्यूटर।'
    : 'See RajyaRank live with your coaching institute, school or NGO: batches, tests, attendance and RajyaRank AI Tutor.';
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/request-demo`,
      languages: { 'hi-IN': '/hi/request-demo', 'en-IN': '/en/request-demo', 'x-default': '/en/request-demo' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/request-demo`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function RequestDemoPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const facts = await getSiteFacts();
  const starter = starterOf(facts);

  return (
    <div className={`${SITE_CLASS} bg-site-mist text-site-ink`}>
      <PublicHeader locale={locale} />
      <main id="main" className="relative">
        <div className="absolute inset-x-0 top-0 h-[430px] bg-site-ink" aria-hidden="true" />
        <DemoRequestForm
          locale={locale}
          facts={{
            trial: facts.institute?.trial ?? null,
            starterPrice: starter ? rupees(starter.priceMonthlyMinor) : null,
            tutorLive: facts.tutorLive,
            staffAssistantLive: facts.staffAssistantLive,
            parentConfirms: facts.parentConfirms,
          }}
        />
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}
