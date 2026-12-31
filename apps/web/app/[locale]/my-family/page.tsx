import type { Metadata } from 'next';
import { ParentPage } from '@/components/ParentPage';
import { resolveLocale } from '@/lib/i18n';
import FamilyClient from './family-client';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  return { title: resolveLocale(locale) === 'hi' ? 'मेरा परिवार' : 'My family', robots: { index: false, follow: false } };
}

/** Whoever pays for a Family plan adds and removes children here, with a code
 *  and no account (SS-03). */
export default async function MyFamilyPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const resolved = resolveLocale(locale);
  return <ParentPage wide locale={resolved}><FamilyClient locale={resolved} /></ParentPage>;
}
