import type { Metadata } from 'next';
import { resolveLocale } from '@/lib/i18n';
import { Logo } from '@rajyarank/ui';
import PayClient from './pay-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  return {
    title: resolveLocale(params.locale) === 'hi' ? 'अपने बच्चे के लिए भुगतान' : 'Pay for your child',
    robots: { index: false, follow: false },
  };
}

/** Where a parent lands from the emailed payment link (SS-02). No menu, no
 *  sign-in and no tracking: layout.tsx leaves those scripts out here. */
export default async function PayPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  return (
    <main id="main" className="min-h-screen bg-surface-soft px-4 py-8 md:py-14">
      <div className="mx-auto max-w-md">
        <div className="mb-6 flex justify-center"><Logo size={36} /></div>
        <PayClient locale={resolveLocale(params.locale)} />
      </div>
    </main>
  );
}
