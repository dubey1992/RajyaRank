'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SidebarItem, SidebarSection } from '@rajyarank/ui';

export interface NavLink {
  href: string;
  label: string;
}

export interface NavSection {
  key: string;
  label: string;
  icon: ReactNode;
  items: NavLink[];
}

const COLLAPSE_STORAGE_KEY = 'rr-admin-sidenav-collapsed';

/** Small uniform leading glyph for leaf rows — admin's ~39 links have no
 *  per-item icon set (only the category headers do), so every row gets the
 *  same dot for consistent alignment, mirroring Slack's "#" prefix on every
 *  channel row regardless of what that channel is about. */
function ItemDot() {
  return <span className="block h-1.5 w-1.5 rounded-full bg-current opacity-60" />;
}

/** Sidebar nav grouped into collapsible sections, Slack-style: a "Jump to…"
 *  filter, category headers that toggle their items, collapse state
 *  persisted per-browser, and the section containing the active route is
 *  always force-expanded so navigation never hides where you currently are. */
export function SideNav({ sections, locale, footerItem }: { sections: NavSection[]; locale: string; footerItem?: NavLink }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');

  const isActive = (href: string) => {
    const full = `/${locale}${href}`;
    return pathname === full || pathname.startsWith(`${full}/`);
  };

  // Hydrate collapse state from localStorage after mount. Server-rendered
  // and pre-hydration markup always shows everything expanded (collapsed
  // starts empty), so there's no hydration mismatch — just a brief
  // expanded->collapsed settle for a returning user with saved state.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
      if (raw) setCollapsed(new Set(JSON.parse(raw) as string[]));
    } catch {
      /* ignore — default to all-expanded */
    }
  }, []);

  const activeSectionKey = useMemo(
    () => sections.find((s) => s.items.some((i) => isActive(i.href)))?.key,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sections, pathname],
  );

  function toggle(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, JSON.stringify([...next]));
      } catch {
        /* ignore — collapse state just won't persist this session */
      }
      return next;
    });
  }

  const q = filter.trim().toLowerCase();
  const visibleSections = q
    ? sections
        .map((s) => ({ ...s, items: s.items.filter((i) => i.label.toLowerCase().includes(q)) }))
        .filter((s) => s.items.length > 0)
    : sections;

  return (
    <div>
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={locale === 'hi' ? 'खोजें…' : 'Jump to…'}
        aria-label={locale === 'hi' ? 'नेविगेशन में खोजें' : 'Filter navigation'}
        className="mb-3 h-9 w-full rounded-lg border border-white/10 bg-white/5 px-3 text-[12px] text-white placeholder:text-white/40 outline-none focus:border-white/30 focus:bg-white/10"
      />
      {visibleSections.map((s) => (
        <SidebarSection
          key={s.key}
          label={s.label}
          icon={s.icon}
          count={s.items.length}
          expanded={Boolean(q) || activeSectionKey === s.key || !collapsed.has(s.key)}
          onToggle={() => toggle(s.key)}
        >
          {s.items.map((n) => (
            <SidebarItem key={n.href} as={Link} href={`/${locale}${n.href}`} label={n.label} icon={<ItemDot />} active={isActive(n.href)} />
          ))}
        </SidebarSection>
      ))}
      {footerItem ? (
        <div className="mt-2 border-t border-white/10 pt-2">
          <SidebarItem as={Link} href={`/${locale}${footerItem.href}`} label={footerItem.label} active={isActive(footerItem.href)} />
        </div>
      ) : null}
    </div>
  );
}
