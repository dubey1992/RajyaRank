import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe } from '@/lib/student';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import { adminFaqs, faqJsonLd, siteFaqs } from '@/lib/marketing-faq';
import { getSiteFacts } from '@/lib/site';
import type { FaqView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'सामान्य प्रश्न' : 'Frequently asked questions';
  const description = hi
    ? 'कोर्स, भुगतान, टेस्ट और अकाउंट से जुड़े सभी सामान्य प्रश्नों के उत्तर।'
    : 'Answers to every common question about courses, payments, tests and your account.';
  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/faq`,
      languages: { 'hi-IN': '/hi/faq', 'en-IN': '/en/faq', 'x-default': '/en/faq' },
    },
  };
}

export default async function FaqPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const [me, facts, faqRows] = await Promise.all([
    getMe(cookie),
    getSiteFacts(),
    apiFetchServer<FaqView[]>('/faqs', ''),
  ]);
  const faqs = [...adminFaqs(faqRows, hi), ...siteFaqs(facts, hi)];

  // Must mirror what's actually visible on this page (Google's structured-data
  // guidelines require an exact match) — this page renders every faq, unlike
  // the homepage's shorter list, which carries its own separate FAQPage block.
  const jsonLd = faqJsonLd(faqs);

  return (
    <>
      <PublicHeader locale={locale} me={me} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main id="main" className="mx-auto max-w-3xl px-4 py-10 md:py-14">
        <div className="mb-9 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-500/40 bg-teal-100 px-3 py-1.5 text-[13px] font-extrabold text-teal-600">
            {L('सामान्य प्रश्न', 'Common questions')}
          </span>
          <h1 className="mt-3 text-3xl font-black tracking-tight text-navy-950 md:text-[40px]">
            {L('सभी सामान्य प्रश्न', 'All frequently asked questions')}
          </h1>
          <p className="mt-2 text-muted">
            {L('कोर्स, भुगतान, टेस्ट और अकाउंट से जुड़े हर सवाल का जवाब यहाँ है।', 'Every answer about courses, payments, tests and your account, in one place.')}
          </p>
        </div>
        <div className="grid gap-3">
          {faqs.map((f) => (
            <details key={f.id} className="group rounded-md border border-line bg-white">
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-5 py-4 font-extrabold text-navy-900 [&::-webkit-details-marker]:hidden">
                <span>{f.q}</span>
                <span className="text-xl text-orange-500 transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="px-5 pb-4 text-sm text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
