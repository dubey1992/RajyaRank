import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { getMe } from '@/lib/student';
import { WaitingClient } from './WaitingClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  return { title: resolveLocale(locale) === 'hi' ? 'आपका खाता' : 'Your account', robots: { index: false, follow: false } };
}

/** Where a new student stays until RajyaRank opens the account
 *  (docs/sign-up-approval.md). getMe sends them here from every signed-in page. */
export default async function WaitingPage(props: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await props.params).locale);
  const me = await getMe((await cookies()).toString());
  if (!me) redirect(`/${locale}/login`);
  if (!me.approval) redirect(`/${locale}/dashboard`);
  return <WaitingClient locale={locale} name={me.displayName} approval={me.approval} />;
}
