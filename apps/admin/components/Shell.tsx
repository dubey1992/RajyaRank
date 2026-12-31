'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MeResponse } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { groupedNavSections } from '@/lib/nav';
import { AdminLangSwitch } from './AdminLangSwitch';
import { ProfileMenu } from './ProfileMenu';
import { SideNav } from './SideNav';
import { SuspendedBanner } from './SuspendedBanner';

const PANEL_COLLAPSE_KEY = 'rr-admin-sidenav-panel-collapsed';
// Tablet: wide enough for the inline rail+panel (the mobile/desktop
// breakpoint itself is handled purely via Tailwind's `md:` classes below, no
// JS needed for that one), narrow enough that the panel should default to
// collapsed on first visit — user can still expand it manually.
const TABLET_QUERY = '(min-width: 768px) and (max-width: 1023px)';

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
  const homeHref = `/${locale}${me.homeRoute}`;
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const hamburgerRef = useRef<HTMLButtonElement | null>(null);

  // Desktop/tablet collapse preference: an explicit stored choice always
  // wins; with no stored choice yet, default to collapsed on tablet widths
  // (narrow enough that the panel competes with content) and expanded on
  // desktop.
  useEffect(() => {
    try {
      const stored = localStorage.getItem(PANEL_COLLAPSE_KEY);
      if (stored !== null) setCollapsed(stored === '1');
      else setCollapsed(window.matchMedia(TABLET_QUERY).matches);
    } catch {
      /* ignore — default to expanded */
    }
  }, []);

  // Mobile drawer: close on navigation, and on Escape (returning focus to
  // the hamburger button that opened it).
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMobileOpen(false);
        hamburgerRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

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
      <aside className="hidden flex-none md:block">
        <SideNav sections={sections} locale={locale} homeHref={homeHref} footerItem={exploreItem} collapsed={collapsed} />
      </aside>

      {/* Mobile slide-out drawer — same translate-x + backdrop pattern as
       *  apps/web/components/StudentShell.tsx's drawer. Always rendered
       *  expanded (collapsed=false) since there's no reason to show the
       *  collapsed rail-only state inside an already-overlay drawer. */}
      <aside
        className={`fixed inset-y-0 left-0 z-[90] md:hidden ${mobileOpen ? 'translate-x-0' : 'pointer-events-none -translate-x-full'} transition-transform duration-200 ease-out motion-reduce:transition-none`}
      >
        <SideNav sections={sections} locale={locale} homeHref={homeHref} footerItem={exploreItem} collapsed={false} />
      </aside>
      {mobileOpen ? <div aria-hidden className="fixed inset-0 z-[80] bg-navy-950/50 md:hidden" onClick={() => setMobileOpen(false)} /> : null}

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-line bg-white px-6 py-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? (locale === 'hi' ? 'साइडबार खोलें' : 'Expand sidebar') : locale === 'hi' ? 'साइडबार समेटें' : 'Collapse sidebar'}
              className="hidden h-7 w-7 flex-none place-items-center rounded-md border border-line text-navy-900 hover:border-orange-500 hover:text-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 md:grid"
            >
              {collapsed ? '»' : '«'}
            </button>
            <button
              ref={hamburgerRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label={locale === 'hi' ? 'मेन्यू खोलें' : 'Open navigation menu'}
              className="grid h-7 w-7 flex-none place-items-center rounded-md border border-line text-navy-900 hover:border-orange-500 hover:text-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 md:hidden"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="h-4 w-4" aria-hidden>
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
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
