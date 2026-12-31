import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { offFeatures, studentMenu } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { ExploreGrid } from '@/components/ExploreGrid';
import { visibleGroups } from '@/lib/explore-items';

export const dynamic = 'force-dynamic';

export default async function ExplorePage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/explore`)}`);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सभी सुविधाएँ', 'Explore features')}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('RajyaRank में क्या-क्या है', 'Everything in RajyaRank')}</h1>
          <p className="mt-1 text-sm text-site-body">{L('हर सुविधा एक जगह — जो चाहिए वह खोलें।', 'Every feature in one place — open whatever you need.')}</p>
        </div>
        <Link href={`/${locale}/explore/all`} className="flex-none text-sm font-bold text-site-sky-ink hover:underline">
          {L('सभी देखें →', 'View all →')}
        </Link>
      </div>
      <ExploreGrid groups={visibleGroups(offFeatures(me), studentMenu(me), me.studentMenuVisibleKeys)} locale={locale} />
    </StudentShell>
  );
}
