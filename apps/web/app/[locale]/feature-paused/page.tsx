import type { Metadata } from 'next';
import { resolveLocale } from '@/lib/i18n';
import { PublicHeader } from '@/components/PublicHeader';
import { FeaturePaused } from '@/components/FeaturePaused';

export function generateMetadata({ params }: { params: { locale: string } }): Metadata {
  return { title: resolveLocale(params.locale) === 'hi' ? 'अभी रुका हुआ है' : 'Paused', robots: { index: false } };
}

/** middleware.ts shows this, with status 503, in place of a paused public page. */
export default function FeaturePausedPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  return (
    <main className="min-h-screen bg-surface-soft">
      <PublicHeader locale={locale} />
      <div className="px-5 py-14">
        <FeaturePaused savedWork={false} locale={locale} title={hi ? 'सिलेबस पेज' : 'The syllabus page'} backHref={`/${locale}/exams`} backLabel={hi ? 'सभी परीक्षाएँ देखें' : 'See all exams'} />
      </div>
    </main>
  );
}
