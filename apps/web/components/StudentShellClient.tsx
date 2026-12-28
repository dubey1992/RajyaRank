'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogoMark, SidebarItem, SidebarSection, formatDate } from '@rajyarank/ui';
import type { FeatureKey, PlanAccessView, StudentMenu } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { planDate } from '@/lib/plans';
import { clearAllTutorDrafts } from '@/lib/tutor';
import { OfflineBanner } from './OfflineBanner';

type IconName = 'home' | 'book' | 'clipboard' | 'bookmark' | 'heart' | 'newspaper' | 'help' | 'bell' | 'user' | 'headphones' | 'search' | 'menu' | 'video' | 'users' | 'chat';

const ICONS: Record<IconName, ReactNode> = {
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
};

function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className ?? 'h-[19px] w-[19px]'} aria-hidden>
      {ICONS[name]}
    </svg>
  );
}

interface NavItem { href: string; label: string; icon: IconName; count?: number; feature?: FeatureKey }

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
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Set<'learn' | 'connect'>>(new Set());
  const toggleSection = (key: 'learn' | 'connect') =>
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Escape dismisses the mobile drawer, matching the backdrop-click dismissal
  // it already has.
  useEffect(() => {
    if (!sidebarOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setSidebarOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const p = (path: string) => `/${locale}${path}`;
  const active = (path: string) => pathname === p(path) || pathname.startsWith(p(path) + '/');

  const learn: NavItem[] = ([
    { href: '/dashboard', label: L('डैशबोर्ड', 'Dashboard'), icon: 'home' },
    { href: '/tutor', label: L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor'), icon: 'chat', feature: 'student_tutor' },
    { href: '/live-classes', label: L('लाइव क्लासेस', 'Live Classes'), icon: 'video' },
    ...(menu.myBatch ? [{ href: '/my-batch', label: L('मेरा बैच', 'My Batch'), icon: 'users' as const }] : []),
    { href: '/my-subjects', label: L('मेरे विषय', 'My subjects'), icon: 'book', feature: 'my_subjects' },
    { href: '/study-plan', label: L('स्टडी प्लान', 'Study Plan'), icon: 'clipboard' },
    // Same gap as the two below: Phase 10 shipped this whole flow with no
    // nav entry anywhere, caught by the same live-browser walkthrough — a
    // logged-in student had no way to ever find it.
    { href: '/self-learning/start', label: L('सेल्फ़-लर्निंग', 'Self-learning'), icon: 'book', feature: 'self_learning' },
    // These two had no nav entry at all until now — only reachable via a
    // link buried on a topic card or the PYQ page, which a live-browser
    // walkthrough of the "how do students discover features" gap flagged
    // as a real problem, not just a missing explainer.
    { href: '/my-quizzes', label: L('मेरे प्रैक्टिस टेस्ट', 'My Practice Tests'), icon: 'clipboard' },
    { href: '/my-papers', label: L('मेरे पेपर', 'My Papers'), icon: 'newspaper' },
    { href: '/my-courses', label: L('मेरे कोर्स', 'My Courses'), icon: 'book' },
    { href: '/wishlist', label: L('विशलिस्ट', 'Wishlist'), icon: 'heart' },
    ...(menu.tests ? [{ href: '/tests', label: L('टेस्ट और अभ्यास', 'Tests & Practice'), icon: 'clipboard' as const }] : []),
    // Not for institute students only (unlike /tests) — real past exam papers are
    // expected to often be platform-wide content useful to every student
    // regardless of institute, not institute-private.
    { href: '/pyq', label: L('पिछले वर्ष के प्रश्न', 'Previous Year Questions'), icon: 'newspaper' },
    { href: '/revision', label: L('रिवीज़न', 'Revision'), icon: 'bookmark' },
    { href: '/current-affairs', label: L('करंट अफेयर्स', 'Current Affairs'), icon: 'newspaper' },
  ] satisfies NavItem[] as NavItem[]).filter((it) => !it.feature || !paused.includes(it.feature));
  const connect: NavItem[] = [
    { href: '/explore', label: L('सभी सुविधाएँ', 'Explore features'), icon: 'search' },
    { href: '/doubts', label: L('मेरे सवाल', 'My Doubts'), icon: 'help' },
    { href: '/notifications', label: L('सूचनाएँ', 'Notifications'), icon: 'bell', count: notifCount },
    { href: '/account', label: L('प्रोफ़ाइल व सेटिंग्स', 'Profile & Settings'), icon: 'user' },
    { href: '/support', label: L('सहायता', 'Help & Support'), icon: 'headphones' },
  ];
  const mobileNav: NavItem[] = [
    { href: '/dashboard', label: L('डैशबोर्ड', 'Dashboard'), icon: 'home' },
    { href: '/my-courses', label: L('कोर्स', 'Courses'), icon: 'book' },
    { href: '/live-classes', label: L('लाइव', 'Live'), icon: 'video' },
    ...(menu.tests ? [{ href: '/tests', label: L('टेस्ट', 'Tests'), icon: 'clipboard' as const }] : []),
    { href: '/revision', label: L('रिवीज़न', 'Revision'), icon: 'bookmark' },
    { href: '/account', label: L('प्रोफ़ाइल', 'Profile'), icon: 'user' },
  ];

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

  const NavLink = ({ item }: { item: NavItem }) => (
    <SidebarItem
      as={Link}
      href={p(item.href)}
      onClick={() => setSidebarOpen(false)}
      label={item.label}
      icon={<Icon name={item.icon} />}
      count={item.count}
      active={active(item.href)}
    />
  );

  return (
    <div className="min-h-screen bg-surface-soft">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-[90] flex w-[272px] flex-col overflow-auto bg-navy-950 px-3.5 py-5 text-white transition-transform md:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <Link href={p('/dashboard')} className="flex items-center gap-3 border-b border-white/10 px-2.5 pb-5">
          <LogoMark size={44} />
          <div>
            <div className="text-xl font-black tracking-tight">Rajya<span className="text-orange-400">Rank</span></div>
            <div className="mt-0.5 text-[10px] font-bold text-[#9fc0d4]">{L('सीखें • अभ्यास • सुधारें', 'Learn • Practise • Improve')}</div>
          </div>
        </Link>

        <div className="my-4 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.07] p-3">
          <span className="grid h-11 w-11 flex-none place-items-center rounded-[14px] bg-gradient-to-br from-orange-500 to-orange-100 font-black text-white">{initials}</span>
          <div className="min-w-0">
            <strong className="block truncate text-[13px]">{name}</strong>
            <small className="block truncate text-[10.5px] text-[#a9c5d7]">{target}</small>
          </div>
        </div>

        <SidebarSection
          label={L('पढ़ाई', 'Learn')}
          expanded={!collapsedSections.has('learn') || learn.some((it) => active(it.href))}
          onToggle={() => toggleSection('learn')}
        >
          {learn.map((it) => <NavLink key={it.href} item={it} />)}
        </SidebarSection>
        <SidebarSection
          label={L('सहायता', 'Connect')}
          expanded={!collapsedSections.has('connect') || connect.some((it) => active(it.href))}
          onToggle={() => toggleSection('connect')}
        >
          {connect.map((it) => <NavLink key={it.href} item={it} />)}
        </SidebarSection>

        {hasActivePlan !== undefined ? (
          <div className="mt-auto pt-5">
            <div className={`rounded-2xl border p-4 ${plan ? 'border-teal-500/20 bg-gradient-to-br from-teal-600/25 to-white/[0.07]' : 'border-orange-500/25 bg-gradient-to-br from-orange-500/20 to-white/[0.07]'}`}>
              <strong className="text-[13px]">{freeDays ? L('मुफ़्त दिन', 'Free days') : plan ? L('मेरा प्लान', 'My plan') : L('कोई सक्रिय प्लान नहीं', 'No active plan')}</strong>
              <p className="my-1.5 text-[10.5px] text-[#bcd3df]">
                {!plan
                  ? planAccess
                    ? L('पाठ, टेस्ट और ट्यूटर के लिए प्लान चुनें।', 'Choose a plan for lessons, tests and the tutor.')
                    : L('पूरे कोर्स व टेस्ट सीरीज़ खोलने के लिए एक प्लान खरीदें।', 'Buy a plan to unlock full courses and test series.')
                  : planEnd
                    ? L(`एक्सेस ${planEnd} तक वैध।`, `Access valid until ${planEnd}.`)
                    : freeDays ? L('कोई अंतिम तिथि नहीं।', 'No end date.') : L('आजीवन एक्सेस।', 'Lifetime access.')}
              </p>
              {plan && !freeDays ? (
                <Link href={p('/account')} className="block w-full rounded-lg bg-white py-2 text-center text-[11px] font-black text-navy-900">{L('मेरा प्लान देखें', 'View my plan')}</Link>
              ) : (
                <Link href={p(paused.includes('one_student_plan') ? '/pricing' : '/self-learning/plans')} className="block w-full rounded-lg bg-orange-500 py-2 text-center text-[11px] font-black text-white">{L('प्लान खरीदें', 'Buy a plan')}</Link>
              )}
            </div>
          </div>
        ) : null}
      </aside>
      {sidebarOpen ? <div aria-hidden className="fixed inset-0 z-[80] bg-navy-950/50 md:hidden" onClick={() => setSidebarOpen(false)} /> : null}

      {/* Main */}
      <div className="min-h-screen md:ml-[272px]">
        <div className="sticky top-0 z-[70]">
          {!paused.includes('offline_indicator') ? <OfflineBanner hi={hi} /> : null}
          <header className="flex h-[74px] items-center justify-between gap-5 border-b border-line/90 bg-white/92 px-4 backdrop-blur-xl sm:px-7">
            <button type="button" onClick={() => setSidebarOpen(true)} className="grid h-[42px] w-[42px] place-items-center rounded-xl border border-line text-navy-900 md:hidden" aria-label={L('मेन्यू', 'Open navigation')}>
              <Icon name="menu" />
            </button>
            <div className="relative hidden max-w-md flex-1 sm:block">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7890a3]"><Icon name="search" className="h-[18px] w-[18px]" /></span>
              <input
                onKeyDown={onSearch}
                placeholder={L('लेसन, टेस्ट, करंट अफेयर्स खोजें…', 'Search lessons, tests, current affairs…')}
                className="h-11 w-full rounded-[14px] border border-line bg-[#f8fafc] px-11 text-sm text-ink outline-none focus:border-navy-800/40 focus:bg-white"
              />
            </div>
            <div className="flex items-center gap-2.5">
              <LangToggle locale={locale} />
              <Link href={p('/notifications')} className="relative grid h-[42px] w-[42px] place-items-center rounded-xl border border-line text-navy-900" aria-label={L('सूचनाएँ', 'Notifications')}>
                <Icon name="bell" />
                {notifCount ? <i className="absolute right-2 top-1.5 h-2 w-2 rounded-full border-2 border-white bg-orange-500" /> : null}
              </Link>
              <div className="relative">
                <button type="button" onClick={() => setMenuOpen((v) => !v)} aria-label={L('खाता मेन्यू', 'Account menu')} className="flex items-center gap-2.5 rounded-lg p-1">
                  <span className="grid h-[37px] w-[37px] place-items-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-100 text-[12px] font-black text-white">{initials}</span>
                  <span className="hidden text-left sm:block">
                    <strong className="block text-[12px] text-navy-900">{name}</strong>
                    <small className="text-[10px] text-muted">{L('विद्यार्थी', 'Student')}</small>
                  </span>
                </button>
                {menuOpen ? (
                  <>
                    <div className="fixed inset-0 z-[95]" onClick={() => setMenuOpen(false)} />
                    <div className="absolute right-0 top-[52px] z-[100] w-56 rounded-2xl border border-line bg-white p-2 shadow-[0_18px_48px_rgba(6,29,49,0.12)]">
                      <Link href={p('/account')} className="block rounded-lg px-3 py-2.5 text-[12px] font-semibold text-[#42586a] hover:bg-surface-soft">{L('अकाउंट सेटिंग्स', 'Account settings')}</Link>
                      <Link href={p('/support')} className="block rounded-lg px-3 py-2.5 text-[12px] font-semibold text-[#42586a] hover:bg-surface-soft">{L('सहायता और सपोर्ट', 'Help & Support')}</Link>
                      <button type="button" onClick={() => void logout()} className="block w-full rounded-lg px-3 py-2.5 text-left text-[12px] font-semibold text-danger hover:bg-surface-soft">{L('साइन आउट', 'Sign out')}</button>
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          </header>
        </div>

        <main id="main-content" className="mx-auto max-w-[1540px] px-4 py-6 pb-24 sm:px-7 md:pb-8">{children}</main>
      </div>

      {/* Mobile bottom nav */}
      <nav
        className="fixed inset-x-0 bottom-0 z-[75] grid h-[70px] border-t border-line bg-white/96 px-1 py-1.5 backdrop-blur-xl md:hidden"
        style={{ gridTemplateColumns: `repeat(${mobileNav.length}, minmax(0, 1fr))` }}
      >
        {mobileNav.map((it) => (
          <Link key={it.href} href={p(it.href)} className={`grid place-items-center gap-0.5 text-[8px] font-black ${active(it.href) ? 'text-orange-600' : 'text-[#708698]'}`}>
            <Icon name={it.icon} />
            {it.label}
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
    <div className="hidden rounded-xl border border-line bg-[#f7f9fb] p-[3px] sm:flex" role="group" aria-label="Language">
      {(['en', 'hi'] as const).map((l) => (
        <button key={l} type="button" aria-pressed={locale === l} onClick={() => switchTo(l)} className={`rounded-lg px-2 py-1.5 text-[10.5px] font-black ${locale === l ? 'bg-navy-900 text-white' : 'text-muted'}`}>
          {l === 'en' ? 'EN' : 'हिं'}
        </button>
      ))}
    </div>
  );
}
