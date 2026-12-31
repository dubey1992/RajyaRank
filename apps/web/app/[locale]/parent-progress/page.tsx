import type { Metadata } from 'next';
import { ParentPage } from '@/components/ParentPage';
import { resolveLocale } from '@/lib/i18n';
import ProgressClient from './progress-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  return { title: resolveLocale(locale) === 'hi' ? 'आपके बच्चे की प्रगति' : 'Your child’s progress', robots: { index: false, follow: false } };
}

/** A parent sees how their child is doing, with a code and no account (OL-08). */
export default async function ParentProgressPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const resolved = resolveLocale(locale);
  return <ParentPage wide locale={resolved}><ProgressClient locale={resolved} /></ParentPage>;
}
