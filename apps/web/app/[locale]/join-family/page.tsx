import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { FamilyChildView } from '@rajyarank/contracts';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { JoinFamily } from '@/components/JoinFamily';
import { StudentShell } from '@/components/StudentShell';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf } from '@/lib/student';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  return { title: resolveLocale(locale) === 'hi' ? 'परिवार प्लान से जुड़ें' : 'Join a Family plan', robots: { index: false } };
}

/** A child joins the Family plan a parent pays for (SS-03). Open even while
 *  the switch is off, because a family that has paid can still add a child. */
export default async function JoinFamilyPage(props: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await props.params).locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const cookie = (await cookies()).toString();
  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/join-family`)}`);
  const view = await apiFetchServer<FamilyChildView>('/student/family', cookie);
  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('परिवार प्लान', 'Family plan')}>
      <Breadcrumbs items={[{ label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` }, { label: L('प्लान', 'Plans'), href: `/${locale}/self-learning/plans` }, { label: L('परिवार प्लान से जुड़ें', 'Join a Family plan') }]} />
      <h1 className="font-display mb-1 text-2xl font-extrabold text-site-ink">{L('परिवार प्लान से जुड़ें', 'Join a Family plan')}</h1>
      <p className="mb-5 max-w-xl text-sm text-site-body">{L('अगर आपके अभिभावक के पास परिवार प्लान है, तो आप उससे जुड़ सकते हैं। आपका खाता, आपका काम और आपकी सीमा आपकी अपनी रहती है।', 'If a parent has a Family plan, you can join it. Your account, your work and your limits stay your own.')}</p>
      <JoinFamily locale={locale} initial={view ?? { inFamily: false, request: null }} />
    </StudentShell>
  );
}
