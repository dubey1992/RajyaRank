'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { MeResponse } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { groupedNavSections } from '@/lib/nav';
import { AdminLangSwitch } from './AdminLangSwitch';
import { ProfileMenu } from './ProfileMenu';
import { SideNav } from './SideNav';
import { SuspendedBanner } from './SuspendedBanner';

const PANEL_COLLAPSE_KEY = 'rr-admin-sidenav-panel-collapsed';

/** Shown to an org-scoped staff member (any role, not just the Head — the
 *  whole team should see the runway) once 7 or fewer trial days remain. Only
 *  the Head can act on it (billing.subscribe requires org.manage or the
 *  self-serve academic.billing.subscribe route, both Head-only), so
 *  non-Heads just see the notice with no CTA. */
function TrialBanner({ daysLeft, locale }: { daysLeft: number; locale: Locale }) {
  const hi = locale === 'hi';
  const urgent = daysLeft <= 3;
  return (
    <div className={`flex flex-wrap items-center justify-center gap-2 px-4 py-2 text-center text-[13px] font-bold text-white ${urgent ? 'bg-danger' : 'bg-navy-900'}`}>
      <span>
        {daysLeft === 0
          ? hi
            ? 'आपका निःशुल्क ट्रायल आज समाप्त हो रहा है।'
            : 'Your free trial ends today.'
          : hi
            ? `आपका निःशुल्क ट्रायल ${daysLeft} दिन${daysLeft === 1 ? '' : 'ों'} में समाप्त हो रहा है।`
            : `Your free trial ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`}
      </span>
      <Link href={`/${locale}/admin/billing`} className="font-black underline">
        {hi ? 'अभी योजना चुनें →' : 'Choose a plan now →'}
      </Link>
    </div>
  );
}

/** Shown once a free trial has actually lapsed (orgTrialExpired) — TrialBanner
 *  above only covers the final 7-day countdown, which stops applying the
 *  instant the trial ends, otherwise leaving no persistent notice in the
 *  Shell at all until staff happen to hit a blocked action or the hard
 *  redirect on page load. Same audience/CTA-only-works-for-Head note as
 *  TrialBanner applies here too. */
function TrialExpiredBanner({ locale }: { locale: Locale }) {
  const hi = locale === 'hi';
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 bg-danger px-4 py-2 text-center text-[13px] font-bold text-white">
      <span>{hi ? 'आपका निःशुल्क ट्रायल समाप्त हो गया है।' : 'Your free trial has ended.'}</span>
      <Link href={`/${locale}/admin/billing`} className="font-black underline">
        {hi ? 'अभी योजना चुनें →' : 'Choose a plan now →'}
      </Link>
    </div>
  );
}


export function Shell({
  me,
  locale,
  title,
  children,
}: {
  me: MeResponse;
  locale: Locale;
  title: string;
  children: ReactNode;
}) {
  const sections = groupedNavSections(me, locale);
  const exploreItem = { href: '/admin/explore', label: locale === 'hi' ? 'खोजें' : 'Explore' };
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(PANEL_COLLAPSE_KEY) === '1');
    } catch {
      /* ignore — default to expanded */
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PANEL_COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        /* ignore — collapse state just won't persist this session */
      }
      return next;
    });
  }

  return (
    <div className="flex min-h-screen">
      <aside className="flex-none">
        <SideNav sections={sections} locale={locale} footerItem={exploreItem} collapsed={collapsed} />
      </aside>
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-white px-6 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? (locale === 'hi' ? 'साइडबार खोलें' : 'Expand sidebar') : locale === 'hi' ? 'साइडबार समेटें' : 'Collapse sidebar'}
              className="grid h-7 w-7 flex-none place-items-center rounded-md border border-line text-navy-900 hover:border-orange-500 hover:text-orange-600"
            >
              {collapsed ? '»' : '«'}
            </button>
            <h1 className="text-xl font-black text-navy-950">{title}</h1>
          </div>
          <div className="flex items-center gap-3">
            <AdminLangSwitch locale={locale === 'hi' ? 'hi' : 'en'} />
            <ProfileMenu me={me} locale={locale} />
          </div>
        </header>
        {me.orgId && me.orgSuspended ? (
          <SuspendedBanner locale={locale} />
        ) : me.orgId && me.orgTrialExpired ? (
          <TrialExpiredBanner locale={locale} />
        ) : me.orgId && me.orgTrialDaysLeft !== null ? (
          <TrialBanner daysLeft={me.orgTrialDaysLeft} locale={locale} />
        ) : null}
        <main id="main" className="flex-1 p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
