import type { Metadata } from 'next';
import { ParentPage } from '@/components/ParentPage';
import { resolveLocale } from '@/lib/i18n';
import ConsentClient from './consent-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  return { title: resolveLocale(locale) === 'hi' ? 'बच्चे के लिए सहमति' : 'Consent for your child', robots: { index: false, follow: false } };
}

/** Where a parent lands from the link their child shared or we emailed (OL-08). */
export default async function ParentConsentPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const resolved = resolveLocale(locale);
  return <ParentPage locale={resolved}><ConsentClient locale={resolved} /></ParentPage>;
}
