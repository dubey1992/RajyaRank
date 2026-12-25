import type { Metadata } from 'next';
import { resolveLocale } from '@/lib/i18n';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import AiPricingCalculator from './calculator';

// Not static: see the same line in request-demo/page.tsx.
export const dynamic = 'force-dynamic';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'AI क्रेडिट मूल्य कैलकुलेटर' : 'AI credits pricing calculator';
  const description = hi
    ? 'अपने संस्थान के प्लान और अनुमानित AI सहायक उपयोग के आधार पर मासिक लागत का अनुमान लगाएं।'
    : "Estimate your institute's monthly cost based on your plan and expected AI-assistant usage.";
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/request-demo/ai-pricing`,
      languages: { 'hi-IN': '/hi/request-demo/ai-pricing', 'en-IN': '/en/request-demo/ai-pricing', 'x-default': '/en/request-demo/ai-pricing' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/request-demo/ai-pricing`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function AiPricingCalculatorPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);

  return (
    <>
      <PublicHeader locale={locale} />
      <main id="main" className="mx-auto max-w-2xl px-4 py-10">
        <span className="inline-flex items-center gap-2 rounded-full border border-teal-500/40 bg-teal-100 px-3 py-1.5 text-[13px] font-extrabold text-teal-600">
          {L('संस्थानों के लिए', 'For Institutions')}
        </span>
        <h1 className="mt-3 text-2xl font-black text-navy-950 md:text-3xl">{L('AI क्रेडिट मूल्य कैलकुलेटर', 'AI credits pricing calculator')}</h1>
        <p className="mt-2 text-muted">
          {L(
            'स्टाफ़ असिस्टेंट (अभिभावक संदेश-ड्राफ़्ट, प्रश्न-ड्राफ़्ट आदि) की हर बातचीत एक AI क्रेडिट खर्च करती है। अपना प्लान चुनें और अनुमानित मासिक उपयोग डालें — हम बताएंगे कि आपको अतिरिक्त टॉप-अप की ज़रूरत पड़ेगी या नहीं।',
            'Every staff-assistant turn (nudge drafts, question drafts, etc.) costs one AI credit. Pick your plan and your expected monthly usage — we\'ll show whether you\'ll need a top-up, and roughly how much it would cost.',
          )}
        </p>
        <div className="mt-8">
          <AiPricingCalculator locale={locale} />
        </div>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
