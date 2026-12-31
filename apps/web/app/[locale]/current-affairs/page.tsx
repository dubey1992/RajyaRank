import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import type { StudyGoals } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { affairsText, isEmptyList, listPageMeta, suitsClass } from '@/lib/public-lists';
import { getMe, initialsOf } from '@/lib/student';
import { PublicHeader } from '@/components/PublicHeader';
import { SiteFooter } from '@/components/site/ui';
import { StudentShell } from '@/components/StudentShell';
import { formatDate } from '@rajyarank/ui';
import { EmptyState, SiteCard } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

interface CurrentAffair {
  id: string;
  dateFor: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string | null;
  bodyEn: string | null;
  category: string;
  scope: string;
  publishedAt: string | null;
  orgName: string | null;
  minClassLevel: string | null;
  maxClassLevel: string | null;
}

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const items = await apiFetchServer<CurrentAffair[]>('/current-affairs', '');
  const { title, intro } = affairsText(items, locale);
  return listPageMeta({ locale, path: '/current-affairs', title, description: intro, index: !isEmptyList(items) });
}

export default async function CurrentAffairsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const [me, answer] = await Promise.all([
    getMe(cookie),
    apiFetchServer<CurrentAffair[]>('/current-affairs', ''),
  ]);
  const items = answer ?? [];
  const { title, intro } = affairsText(answer, locale);

  function renderList(forItems: CurrentAffair[], emptyAfterFilter: boolean, usefulLink: React.ReactNode) {
    if (forItems.length === 0) {
      if (!isEmptyList(answer)) {
        return <p className="mt-8 text-sm text-site-body">{L('करेंट अफेयर्स अभी लोड नहीं हुए। कुछ मिनट बाद फिर कोशिश करें।', 'Current affairs could not be loaded right now. Please try again in a few minutes.')}</p>;
      }
      return (
        <div className="mt-8">
          <EmptyState
            message={emptyAfterFilter
              ? L('आपकी कक्षा के लिए अभी कोई करेंट अफेयर्स नहीं है।', 'No current affairs for your class right now.')
              : L('अभी यहाँ कोई करेंट अफेयर्स नहीं है। नई खबरें आते ही यहीं दिखेंगी।', 'No current affairs are listed yet. New ones will appear here.')}
            action={usefulLink}
          />
        </div>
      );
    }
    return (
      <ul className="mt-6 grid gap-4">
        {forItems.map((c) => (
          <li key={c.id}>
            <SiteCard>
              <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-site-sky px-2 py-0.5 font-extrabold text-site-sky-ink">{c.category}</span>
                <span className="rounded-full bg-site-mint px-2 py-0.5 font-extrabold text-site-mint-ink">{c.scope}</span>
                {c.orgName ? (
                  <span className="rounded-full bg-site-cream px-2 py-0.5 font-extrabold text-site-saffron-deep">{c.orgName}</span>
                ) : (
                  <span className="rounded-full bg-site-mist px-2 py-0.5 font-extrabold text-site-body">{L('RajyaRank संपादकीय', 'RajyaRank Editorial')}</span>
                )}
                {c.publishedAt && Date.now() - new Date(c.publishedAt).getTime() < 2 * 24 * 60 * 60 * 1000 ? (
                  <span className="rounded-full bg-site-sky px-2 py-0.5 font-extrabold text-site-sky-ink">{L('नया', 'New')}</span>
                ) : null}
                <span className="text-site-body">{formatDate(c.dateFor)}</span>
              </div>
              <Link href={`/${locale}/current-affairs/${c.id}`} className="block">
                <h2 className="text-lg font-bold text-site-ink hover:text-site-saffron-deep">{hi ? c.titleHi : c.titleEn}</h2>
                {(hi ? c.bodyHi : c.bodyEn) ? <p className="mt-1 text-sm text-site-body">{hi ? c.bodyHi : c.bodyEn}</p> : null}
              </Link>
            </SiteCard>
          </li>
        ))}
      </ul>
    );
  }

  // Logged-in student → render inside the portal shell, and for a school
  // student (StudyGoals.classLevel set) only items that suit their class —
  // an exam-prep or institute student with no classLevel still sees
  // everything, same as the public page.
  if (me && me.kind === 'STUDENT') {
    const goals = await apiFetchServer<StudyGoals>('/student/profile/goals', cookie);
    const forClass = items.filter((c) => suitsClass(c, goals?.classLevel ?? null));
    return (
      <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('करंट अफेयर्स', 'Current Affairs')}>
        <div className="mb-2">
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">
            {title}
          </h1>
          <p className="mt-1 text-sm text-site-body">{intro}</p>
        </div>
        {renderList(
          forClass,
          items.length > 0 && forClass.length === 0,
          <Link href={`/${locale}/tutor`} className="inline-flex min-h-[44px] items-center text-sm font-extrabold text-site-sky-ink">{L('RajyaRank AI ट्यूटर से पूछें', 'Ask the RajyaRank AI Tutor')}</Link>,
        )}
      </StudentShell>
    );
  }

  // Public visitor → marketing header.
  return (
    <>
      <PublicHeader locale={locale} me={me} />
      <main id="main" className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="font-display text-3xl font-extrabold text-site-ink">
          {title}
        </h1>
        <p className="mt-2 text-site-body">{intro}</p>
        {renderList(items, false, <Link href={`/${locale}`} className="inline-flex min-h-[44px] items-center text-sm font-extrabold text-site-sky-ink">{L('होमपेज पर जाएँ', 'Go to the home page')}</Link>)}
      </main>
      <SiteFooter locale={locale} />
    </>
  );
}
