import type { Metadata } from 'next';
import { resolveLocale } from '@/lib/i18n';
import { Logo } from '@rajyarank/ui';
import PayClient from './pay-client';

export const dynamic = 'force-dynamic';

export function generateMetadata({ params }: { params: { locale: string } }): Metadata {
  return {
    title: resolveLocale(params.locale) === 'hi' ? 'अपने बच्चे के लिए भुगतान' : 'Pay for your child',
    robots: { index: false, follow: false },
  };
}

/** Where a parent lands from the emailed payment link (SS-02). No menu, no
 *  sign-in and no tracking: layout.tsx leaves those scripts out here. */
export default function PayPage({ params }: { params: { locale: string } }) {
  return (
    <main id="main" className="min-h-screen bg-surface-soft px-4 py-8 md:py-14">
      <div className="mx-auto max-w-md">
        <div className="mb-6 flex justify-center"><Logo size={36} /></div>
        <PayClient locale={resolveLocale(params.locale)} />
      </div>
    </main>
  );
}
