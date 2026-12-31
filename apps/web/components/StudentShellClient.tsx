'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatDate, LogoMark } from '@rajyarank/ui';
import { studentNavGroups, studentFooterLinks, studentBottomTabs, studentMenuShows, type StudentIconName, type StudentMenu } from '@rajyarank/contracts';
import type { PlanAccessView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { planDate } from '@/lib/plans';
import { clearAllTutorDrafts } from '@/lib/tutor';
import { SITE_CLASS } from '@/lib/site-fonts';
import { OfflineBanner } from './OfflineBanner';

const ICONS: Record<StudentIconName, ReactNode> = {
  home: <><path d="m3 11 9-8 9 8" /><path d="M5 10v10h14V10M9 20v-6h6v6" /></>,
  video: <><rect x="2.5" y="6" width="14" height="12" rx="2" /><path d="m21.5 8.5-5 3.5 5 3.5v-7Z" /></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /></>,
  clipboard: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h4" /></>,
  bookmark: <path d="M6 3h12v18l-6-4-6 4V3Z" />,
  heart: <path d="M12 20.5s-7-4.4-9.5-8.8C.8 8.4 2.4 4.5 6.2 4.5c2.1 0 3.5 1.2 4.5 2.4C11.7 5.7 13.1 4.5 15.2 4.5c3.8 0 5.4 3.9 3.7 7.2C19.5 16.1 12 20.5 12 20.5Z" />,
  newspaper: <><path d="M4 5h14v14H4z" /><path d="M18 8h2v11a2 2 0 0 1-2 2H6M7 9h4v4H7zM13 9h2M13 12h2M7 16h8" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.2.9-1.2 1.8M12 17h.01" /></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  headphones: <><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><path d="M4 14h4v7H6a2 2 0 0 1-2-2v-5ZM20 14h-4v7h2a2 2 0 0 0 2-2v-5Z" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  chat: <><path d="M4 4h16v12H9l-5 4V4Z" /><path d="M8 9h8M8 12h5" /></>,
  users: <><circle cx="9" cy="8" r="3.2" /><path d="M3.3 20a5.7 5.7 0 0 1 11.4 0" /><circle cx="17.5" cy="9" r="2.6" /><path d="M15 13.2a4.7 4.7 0 0 1 6 4.5" /></>,
  grid: <><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5" /><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5" /><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5" /><rect x="13" y="13" width="7.5" height="7.5" rx="1.5" /></>,
};

function Icon({ name, className }: { name: StudentIconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className ?? 'h-[19px] w-[19px]'} aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

export function StudentShellClient({
  locale,
  name,
  initials,
  target,
  notifCount,
  hasActivePlan,
  activeEntitlementEndsAt,
  menu,
  paused,
  visibleMenuKeys,
  planAccess,
  children,
}: {
  locale: 'hi' | 'en';
  name: string;
  initials: string;
  target: string;
  notifCount?: number;
  /** Whether the student holds any live entitlement right now. Omit when the
   *  page hasn't fetched entitlement data — the sidebar card is hidden rather
   *  than guessing. Required (paired with activeEntitlementEndsAt) to tell
   *  "no plan" apart from "an active lifetime plan with no expiry date". */
  hasActivePlan?: boolean;
  /** ISO expiry of the student's active plan, when it has one (null for none
   *  active, or for an active lifetime plan — check hasActivePlan). */
  activeEntitlementEndsAt?: string | null;
  /** Which institute-only items this student sees (studentMenu in contracts). */
  menu: StudentMenu;
  /** Features switched off for this student; their menu items are hidden. */
  paused: string[];
  /** RV-09: this student's age-group grid result. Undefined shows every item,
   *  same as before RV-09 (the switch is off, or this is server-rendered
   *  without a signed-in student). */
  visibleMenuKeys?: string[];
  /** How the one student plan stands. Missing while its switch is off. */
  planAccess?: PlanAccessView | null;
  children: ReactNode;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  // Free days, a plan or neither. Without it, whatever the student has bought.
  const plan = planAccess ? !planAccess.paused : hasActivePlan;
  const freeDays = planAccess?.state === 'FREE';
  const planEnd = planAccess?.endsAt ? planDate(planAccess.endsAt, hi) : activeEntitlementEndsAt ? formatDate(activeEntitlementEndsAt) : null;
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => setDrawerOpen(false), [pathname]);

  const p = (path: string) => `/${locale}${path.replace(/#.*$/, '')}${path.includes('#') ? `#${path.split('#')[1]}` : ''}`;
  const active = (href: string) => {
    const clean = href.replace(/#.*$/, '');
    return pathname === p(clean) || pathname.startsWith(p(clean) + '/');
  };

  const groups = studentNavGroups(menu, paused, visibleMenuKeys);
  const footerLinks = studentFooterLinks(visibleMenuKeys);
  const bottomTabs = studentBottomTabs(menu, visibleMenuKeys);

  async function logout() {
    // A shared family phone must never carry one student's unsent tutor
    // question to whoever signs in next (FX-02).
    clearAllTutorDrafts();
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      /* navigate regardless */
    } finally {
      window.location.assign(`/${locale}/login`);
    }
  }

  function onSearch(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      const q = (e.target as HTMLInputElement).value.trim();
      router.push(`/${locale}/search${q ? `?q=${encodeURIComponent(q)}` : ''}`);
    }
  }

  // Shared between the ≥768px side menu and the phone hamburger drawer
  // (RV-01 feedback: the phone header keeps a hamburger too, not just the
  // bottom tabs) — one React element reused in two places in the tree.
  const navContent = (
    <>
      {/* No aria-label here: the link's own visible text ("RajyaRank" +
       *  the tagline) already gives it a correct accessible name — adding
       *  one that doesn't repeat the tagline would trip axe-core's
       *  label-content-name-mismatch rule (see the RV-01 account-menu
       *  gotcha in the AU/RV memory for why that check is strict here). */}
      <Link
        href={p('/dashboard')}
        className="flex items-center gap-3 border-b border-white/10 px-2.5 pb-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <span className="flex flex-none rounded-2xl ring-1 ring-white/20" aria-hidden="true"><LogoMark size={44} /></span>
        <div>
          <div className="text-xl font-black tracking-tight font-display">Rajya<span className="text-site-saffron">Rank</span></div>
          <div className="mt-0.5 text-xs font-bold text-site-soft">{L('सीखें • अभ्यास • सुधारें', 'Learn • Practise • Improve')}</div>
        </div>
      </Link>

      <div className="my-4 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.07] p-3">
        <span className="grid h-11 w-11 flex-none place-items-center rounded-[14px] bg-site-saffron font-black text-site-ink">{initials}</span>
        <div className="min-w-0">
          <strong className="block truncate text-[13px]">{name}</strong>
          <small className="block truncate text-xs text-site-soft">{target}</small>
        </div>
      </div>

      <Link
        href={p('/dashboard')}
        aria-current={active('/dashboard') ? 'page' : undefined}
        className={`mb-4 flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-bold transition ${
          active('/dashboard') ? 'bg-site-saffron text-site-ink' : 'text-site-soft hover:bg-white/10 hover:text-white'
        }`}
      >
        <span className="grid h-[19px] w-[19px] flex-none place-items-center"><Icon name="home" /></span>
        <span className="flex-1 truncate">{L('डैशबोर्ड', 'Dashboard')}</span>
      </Link>

      <nav className="grid gap-4" aria-label={L('मुख्य मेन्यू', 'Main menu')}>
        {groups.map((g) => (
          <div key={g.key}>
            <div className="px-3 pb-1.5 text-xs font-black uppercase tracking-[0.1em] text-site-soft">{L(g.labelHi, g.labelEn)}</div>
            <ul className="grid gap-1">
              {g.items.map((it) => (
                <li key={it.href}>
                  <Link
                    href={p(it.href)}
                    aria-current={active(it.href) ? 'page' : undefined}
                    className={`flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-bold transition ${
                      active(it.href) ? 'bg-site-saffron text-site-ink' : 'text-site-soft hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="grid h-[19px] w-[19px] flex-none place-items-center"><Icon name={it.icon} /></span>
                    <span className="flex-1 truncate">{L(it.labelHi, it.labelEn)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="my-4 border-t border-white/10" />
      <ul className="grid gap-1">
        {footerLinks.map((it) => (
          <li key={it.href}>
            <Link href={p(it.href)} className="flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-bold text-site-soft transition hover:bg-white/10 hover:text-white">
              <span className="grid h-[19px] w-[19px] flex-none place-items-center"><Icon name={it.icon} /></span>
              <span className="flex-1 truncate">{L(it.labelHi, it.labelEn)}</span>
            </Link>
          </li>
        ))}
      </ul>

      {hasActivePlan !== undefined && studentMenuShows(visibleMenuKeys, 'my-plan') ? (
        <div className="mt-4">
          <div className={`rounded-2xl border p-4 ${plan ? 'border-site-mint-soft/30 bg-site-mint-soft/10' : 'border-site-saffron/30 bg-site-saffron/10'}`}>
            <strong className="text-[13px]">{freeDays ? L('मुफ़्त दिन', 'Free days') : plan ? L('मेरा प्लान', 'My plan') : L('कोई सक्रिय प्लान नहीं', 'No active plan')}</strong>
            <p className="my-1.5 text-xs text-site-soft">
              {!plan
                ? planAccess
                  ? L('पाठ, टेस्ट और ट्यूटर के लिए प्लान चुनें।', 'Choose a plan for lessons, tests and the tutor.')
                  : L('पूरे कोर्स व टेस्ट सीरीज़ खोलने के लिए एक प्लान खरीदें।', 'Buy a plan to unlock full courses and test series.')
                : planEnd
                  ? L(`एक्सेस ${planEnd} तक वैध।`, `Access valid until ${planEnd}.`)
                  : freeDays ? L('कोई अंतिम तिथि नहीं।', 'No end date.') : L('आजीवन एक्सेस।', 'Lifetime access.')}
            </p>
            {plan && !freeDays ? (
              <Link href={p('/account#my-plan')} className="flex min-h-[44px] w-full items-center justify-center rounded-lg bg-white text-center text-xs font-black text-site-ink">{L('मेरा प्लान देखें', 'View my plan')}</Link>
            ) : (
              <Link href={p(paused.includes('one_student_plan') ? '/pricing' : '/self-learning/plans')} className="flex min-h-[44px] w-full items-center justify-center rounded-lg bg-site-saffron text-center text-xs font-black text-site-ink">{L('प्लान खरीदें', 'Buy a plan')}</Link>
            )}
          </div>
        </div>
      ) : null}
    </>
  );

  return (
    <div className={`${SITE_CLASS} min-h-screen bg-site-mist text-site-ink`}>
      {/* Desktop side menu (≥768px) */}
      <aside aria-label={L('साइड मेन्यू', 'Side menu')} className="fixed inset-y-0 left-0 z-[90] hidden w-[272px] flex-col overflow-auto bg-site-ink px-3.5 py-5 text-white md:flex">
        {navContent}
      </aside>

      {/* Phone hamburger drawer (RV-01 feedback) — same nav as the desktop
       *  side menu, opened from the phone header's menu button. */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-[120] md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
          <aside
            aria-label={L('मेन्यू', 'Navigation menu')}
            className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col overflow-auto bg-site-ink px-3.5 py-5 text-white"
          >
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={L('मेन्यू बंद करें', 'Close menu')}
              className="mb-2 grid h-11 w-11 place-items-center self-end rounded-xl text-white/80 hover:bg-white/10"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" className="h-5 w-5" aria-hidden><path d="M5 5 19 19M19 5 5 19" /></svg>
            </button>
            {navContent}
          </aside>
        </div>
      ) : null}

      {/* Main */}
      <div className="min-h-screen md:ml-[272px]">
        <div className="sticky top-0 z-[70]">
          {!paused.includes('offline_indicator') ? <OfflineBanner hi={hi} /> : null}

          {/* Desktop header */}
          <header className="hidden h-[74px] items-center justify-between gap-5 border-b border-site-rule bg-white/92 px-7 backdrop-blur-xl md:flex">
            <div className="relative max-w-md flex-1">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-site-field"><Icon name="search" className="h-[18px] w-[18px]" /></span>
              <input
                onKeyDown={onSearch}
                placeholder={L('लेसन, टेस्ट, करंट अफेयर्स खोजें…', 'Search lessons, tests, current affairs…')}
                className="h-11 w-full rounded-[14px] border border-site-rule bg-site-mist px-11 text-sm text-site-ink outline-none focus:border-site-ink/30 focus:bg-white"
              />
            </div>
            <div className="flex items-center gap-2.5">
              <LangToggle locale={locale} />
              <Link href={p('/notifications')} className="relative grid h-[42px] w-[42px] place-items-center rounded-xl border border-site-rule text-site-ink" aria-label={L('सूचनाएँ', 'Notifications')}>
                <Icon name="bell" />
                {notifCount ? <i className="absolute right-2 top-1.5 h-2 w-2 rounded-full border-2 border-white bg-site-saffron" /> : null}
              </Link>
              <div className="relative">
                <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-label={`${initials} ${name} ${L('विद्यार्थी', 'Student')}, ${L('खाता मेन्यू', 'Account menu')}`} className="flex items-center gap-2.5 rounded-lg p-1">
                  <span aria-hidden className="grid h-[37px] w-[37px] place-items-center rounded-xl bg-site-saffron text-[12px] font-black text-site-ink">{initials}</span>{' '}
                  <span aria-hidden className="text-left">
                    <strong className="block text-[12px] text-site-ink">{name}</strong>{' '}
                    <small className="text-xs text-site-body">{L('विद्यार्थी', 'Student')}</small>
                  </span>
                </button>
                {menuOpen ? (
                  <>
                    <div className="fixed inset-0 z-[95]" onClick={() => setMenuOpen(false)} />
                    <div className="absolute right-0 top-[52px] z-[100] w-56 rounded-2xl border border-site-rule bg-white p-2 shadow-[0_18px_48px_rgba(11,23,54,0.12)]">
                      <Link href={p('/account')} className="block rounded-lg px-3 py-2.5 text-[12px] font-semibold text-site-body hover:bg-site-mist">{L('अकाउंट सेटिंग्स', 'Account settings')}</Link>
                      <Link href={p('/support')} className="block rounded-lg px-3 py-2.5 text-[12px] font-semibold text-site-body hover:bg-site-mist">{L('सहायता और सपोर्ट', 'Help & Support')}</Link>
                      <button type="button" onClick={() => void logout()} className="block w-full rounded-lg px-3 py-2.5 text-left text-[12px] font-semibold text-site-error hover:bg-site-mist">{L('साइन आउट', 'Sign out')}</button>
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          </header>

          {/* Phone top bar: hamburger, logo, search, notifications (RV-01) */}
          <header className="flex h-[58px] items-center justify-between gap-2 border-b border-site-rule bg-white/92 px-4 backdrop-blur-xl md:hidden">
            <div className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label={L('मेन्यू', 'Open navigation')}
                aria-expanded={drawerOpen}
                className="grid h-11 w-11 flex-none place-items-center rounded-xl text-site-ink"
              >
                <Icon name="menu" />
              </button>
              <Link
                href={p('/dashboard')}
                aria-label={L('RajyaRank, डैशबोर्ड पर जाएँ', 'RajyaRank, go to dashboard')}
                className="flex min-h-[44px] min-w-0 items-center gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <span className="flex flex-none rounded-xl" aria-hidden="true"><LogoMark size={36} /></span>
                <span className="truncate text-base font-black tracking-tight font-display">Rajya<span className="text-site-saffron-deep">Rank</span></span>
              </Link>
            </div>
            <div className="flex items-center gap-1.5">
              <Link href={p('/search')} className="grid h-11 w-11 place-items-center rounded-xl text-site-ink" aria-label={L('खोजें', 'Search')}>
                <Icon name="search" />
              </Link>
              <Link href={p('/notifications')} className="relative grid h-11 w-11 place-items-center rounded-xl text-site-ink" aria-label={L('सूचनाएँ', 'Notifications')}>
                <Icon name="bell" />
                {notifCount ? <i className="absolute right-2.5 top-2 h-2 w-2 rounded-full border-2 border-white bg-site-saffron" /> : null}
              </Link>
            </div>
          </header>
        </div>

        <main id="main-content" className="mx-auto max-w-[1540px] px-4 py-6 pb-24 sm:px-7 md:pb-8">{children}</main>
      </div>

      {/* Phone bottom bar (RV-01) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-[75] grid h-[64px] auto-cols-fr grid-flow-col border-t border-site-rule bg-white/96 px-1 py-1.5 backdrop-blur-xl md:hidden"
        aria-label={L('मुख्य मेन्यू', 'Main menu')}
      >
        {bottomTabs.map((tab) => (
          <Link
            key={tab.key}
            href={p(tab.href)}
            aria-current={active(tab.href) ? 'page' : undefined}
            className={`grid min-h-[44px] place-items-center gap-0.5 text-xs font-bold ${active(tab.href) ? 'text-site-saffron-deep' : 'text-site-body'}`}
          >
            <Icon name={tab.icon} />
            {L(tab.labelHi, tab.labelEn)}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** Compact EN/हिं toggle for the topbar (writes NEXT_LOCALE, hard-navigates). */
function LangToggle({ locale }: { locale: 'hi' | 'en' }) {
  const pathname = usePathname();
  function switchTo(next: 'hi' | 'en') {
    if (next === locale) return;
    document.cookie = `NEXT_LOCALE=${next}; path=/; max-age=31536000; samesite=lax`;
    void fetch(`${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'}/api/v1/auth/locale`, {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ locale: next }),
    }).catch(() => undefined);
    const rest = pathname.replace(/^\/(hi|en)(?=\/|$)/, '');
    window.location.assign(`/${next}${rest || ''}`);
  }
  return (
    <div className="rounded-xl border border-site-rule bg-site-mist p-[3px]" role="group" aria-label="Language">
      {(['en', 'hi'] as const).map((l) => (
        <button key={l} type="button" aria-pressed={locale === l} onClick={() => switchTo(l)} className={`rounded-lg px-2 py-1.5 text-xs font-black ${locale === l ? 'bg-site-ink text-white' : 'text-site-body'}`}>
          {l === 'en' ? 'EN' : 'हिं'}
        </button>
      ))}
    </div>
  );
}
