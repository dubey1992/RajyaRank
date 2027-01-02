'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogoMark, SidebarItem } from '@rajyarank/ui';

export interface NavLink {
  href: string;
  label: string;
  badge?: number;
}

export interface NavSection {
  key: string;
  label: string;
  icon: ReactNode;
  items: NavLink[];
}

/** Small uniform leading glyph for panel rows — categories carry the only
 *  distinct icon (on the rail); orange when the row is the active one,
 *  matching the rail's own accent, muted otherwise. */
function ItemDot({ active }: { active?: boolean }) {
  return <span className={`block h-1.5 w-1.5 rounded-full ${active ? 'bg-orange-500' : 'bg-current opacity-60'}`} />;
}

/** What waits in a category, on its rail button: only one category is open at a
 *  time. */
const waitingIn = (s: NavSection) => s.items.reduce((sum, i) => sum + (i.badge ?? 0), 0);

const FOCUS_RING = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-2 focus-visible:ring-offset-navy-950';

/** Icon rail (always visible, one button per category) + a labelled panel
 *  showing the selected category's items — collapsible down to just the
 *  rail via `collapsed`/`onToggleCollapsed`, which the parent Shell owns so
 *  the same toggle button can live in the content header next to the page
 *  title, not inside this component. Clicking a rail icon only switches
 *  which category the panel shows; it never navigates by itself.
 *
 *  When `collapsed`, each rail button exposes its category's items via a
 *  hover/focus flyout (CSS group-hover + group-focus-within — no JS state
 *  needed for show/hide, so it works identically for mouse and keyboard
 *  users) instead of leaving them unreachable until the panel re-expands. */
export function SideNav({
  sections,
  locale,
  homeHref,
  footerItem,
  collapsed,
}: {
  sections: NavSection[];
  locale: string;
  /** Where the logo should take this signed-in staff member — their own
   *  role's dashboard (me.homeRoute), already locale-prefixed by the caller. */
  homeHref: string;
  footerItem?: NavLink;
  collapsed: boolean;
}) {
  const pathname = usePathname();
  const railRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const isActive = (href: string) => {
    const full = `/${locale}${href}`;
    return pathname === full || pathname.startsWith(`${full}/`);
  };

  const activeCategoryKey = sections.find((s) => s.items.some((i) => isActive(i.href)))?.key ?? sections[0]?.key;
  const [selectedKey, setSelectedKey] = useState(activeCategoryKey);
  const [focusedIndex, setFocusedIndex] = useState(() => Math.max(0, sections.findIndex((s) => s.key === activeCategoryKey)));

  // Re-sync the panel to whichever category the current page belongs to —
  // but only on an actual navigation (pathname change), so clicking a
  // different rail icon to browse another category (without navigating)
  // isn't immediately overridden.
  useEffect(() => {
    setSelectedKey(activeCategoryKey);
  }, [pathname]);

  const selected = sections.find((s) => s.key === selectedKey) ?? sections[0];

  /** Roving tabindex across the rail buttons: only one is ever a real tab
   *  stop, arrow keys move focus (and the DOM focus, not just the index) to
   *  the next/previous one, Home/End jump to the ends — the standard
   *  pattern for a single-row button group acting as one logical control. */
  function onRailKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = Math.min(sections.length - 1, index + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = sections.length - 1;
    if (next === null) return;
    e.preventDefault();
    setFocusedIndex(next);
    railRefs.current[next]?.focus();
  }

  return (
    <div className="flex h-full">
      <div
        role="navigation"
        aria-label={locale === 'hi' ? 'मुख्य नेविगेशन' : 'Primary navigation'}
        className="flex w-[72px] flex-none flex-col items-center gap-1 bg-navy-950 pb-3 pt-4"
      >
        <Link
          href={homeHref}
          aria-label={locale === 'hi' ? 'RajyaRank, डैशबोर्ड पर जाएँ' : 'RajyaRank, go to dashboard'}
          className="grid h-11 w-11 flex-none place-items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <LogoMark size={28} />
        </Link>
        {/* No overflow-y here on purpose: per the CSS spec, pairing
         *  overflow-y:auto with overflow-x:visible silently forces the x
         *  axis to 'auto' too (clipping), which would trap the collapsed-
         *  state flyouts below. Categories are capped at 8 total (a fixed
         *  enum) plus one footer item, so vertical overflow isn't a
         *  realistic concern at any normal viewport height. */}
        <div className="mt-2 flex w-full flex-col items-center gap-1">
          {sections.map((s, i) => (
            <div key={s.key} className="group relative w-full px-1.5">
              <button
                ref={(el) => { railRefs.current[i] = el; }}
                type="button"
                onClick={() => setSelectedKey(s.key)}
                onFocus={() => setFocusedIndex(i)}
                onKeyDown={(e) => onRailKeyDown(e, i)}
                tabIndex={i === focusedIndex ? 0 : -1}
                aria-pressed={s.key === selectedKey}
                className={`flex w-full flex-none flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-[9.5px] font-bold leading-tight transition-colors ${FOCUS_RING} ${
                  s.key === selectedKey ? 'bg-white text-navy-950' : 'text-white/60 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="relative grid h-[19px] w-[19px] place-items-center">
                  {s.icon}
                  {waitingIn(s) ? <span className="absolute -right-3 -top-1.5 rounded-full bg-danger px-1.5 text-[10px] leading-4 text-white">{waitingIn(s)}</span> : null}
                </span>
                <span>{s.label}</span>
              </button>
              {collapsed ? (
                <div
                  onKeyDown={(e) => { if (e.key === 'Escape') (document.activeElement as HTMLElement | null)?.blur(); }}
                  className="invisible absolute left-full top-0 z-50 ml-1 w-[200px] rounded-xl border border-white/10 bg-navy-900 p-2 opacity-0 shadow-xl transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 motion-reduce:transition-none"
                >
                  <div className="px-2 pb-1.5 pt-1 text-[10px] font-black uppercase tracking-[0.14em] text-white/40">{s.label}</div>
                  <nav aria-label={s.label} className="grid gap-1">
                    {s.items.map((n) => (
                      <SidebarItem key={n.href} as={Link} href={`/${locale}${n.href}`} label={n.label} count={n.badge} icon={<ItemDot active={isActive(n.href)} />} active={isActive(n.href)} tone="white" />
                    ))}
                  </nav>
                </div>
              ) : null}
            </div>
          ))}
          {footerItem ? (
            <Link
              href={`/${locale}${footerItem.href}`}
              className={`mt-2 flex w-[58px] flex-none flex-col items-center gap-1 rounded-xl border-t border-white/10 px-1 pt-3 text-center text-[9.5px] font-bold leading-tight transition-colors ${FOCUS_RING} ${
                isActive(footerItem.href) ? 'bg-white text-navy-950' : 'text-white/60 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="grid h-[19px] w-[19px] place-items-center">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className="h-full w-full" aria-hidden>
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-4-4" />
                </svg>
              </span>
              <span>{footerItem.label}</span>
            </Link>
          ) : null}
        </div>
      </div>

      <div
        aria-hidden={collapsed}
        className={`flex-none overflow-hidden border-white/10 bg-navy-900 text-white transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none ${
          collapsed ? 'w-0 border-l-0 opacity-0' : 'w-[220px] border-l opacity-100'
        }`}
      >
        <div className="flex h-full w-[220px] flex-col overflow-y-auto">
          <div className="px-4 pb-2 pt-4 text-[10px] font-black uppercase tracking-[0.14em] text-white/40">{selected?.label}</div>
          <nav aria-label={selected?.label} className="grid gap-1 px-2.5 pb-4">
            {selected?.items.map((n) => (
              <SidebarItem
                key={n.href}
                as={Link}
                href={`/${locale}${n.href}`}
                label={n.label}
                count={n.badge}
                icon={<ItemDot active={isActive(n.href)} />}
                active={isActive(n.href)}
                tone="white"
              />
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}
