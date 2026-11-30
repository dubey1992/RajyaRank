'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogoMark, SidebarItem } from '@rajyarank/ui';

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

/** Small uniform leading glyph for panel rows — categories carry the only
 *  distinct icon (on the rail); orange when the row is the active one,
 *  matching the rail's own accent, muted otherwise. */
function ItemDot({ active }: { active?: boolean }) {
  return <span className={`block h-1.5 w-1.5 rounded-full ${active ? 'bg-orange-500' : 'bg-current opacity-60'}`} />;
}

/** Icon rail (always visible, one button per category) + a labelled panel
 *  showing the selected category's items — collapsible down to just the
 *  rail via `collapsed`/`onToggleCollapsed`, which the parent Shell owns so
 *  the same toggle button can live in the content header next to the page
 *  title (matching the reference the user shared), not inside this
 *  component. Clicking a rail icon only switches which category the panel
 *  shows; it never navigates by itself. */
export function SideNav({
  sections,
  locale,
  footerItem,
  collapsed,
}: {
  sections: NavSection[];
  locale: string;
  footerItem?: NavLink;
  collapsed: boolean;
}) {
  const pathname = usePathname();

  const isActive = (href: string) => {
    const full = `/${locale}${href}`;
    return pathname === full || pathname.startsWith(`${full}/`);
  };

  const activeCategoryKey = sections.find((s) => s.items.some((i) => isActive(i.href)))?.key ?? sections[0]?.key;
  const [selectedKey, setSelectedKey] = useState(activeCategoryKey);

  // Re-sync the panel to whichever category the current page belongs to —
  // but only on an actual navigation (pathname change), so clicking a
  // different rail icon to browse another category (without navigating)
  // isn't immediately overridden.
  // Deliberately keyed on pathname alone, not activeCategoryKey (which would
  // re-run this and discard a same-page rail click) — see the comment above.
  // The react-hooks ESLint plugin isn't enabled in this project, so there's
  // no exhaustive-deps warning to suppress here.
  useEffect(() => {
    setSelectedKey(activeCategoryKey);
  }, [pathname]);

  const selected = sections.find((s) => s.key === selectedKey) ?? sections[0];

  return (
    <div className="flex h-full">
      <div className="flex w-[72px] flex-none flex-col items-center gap-1 bg-navy-950 pb-3 pt-4">
        <LogoMark size={28} />
        <div className="mt-2 flex w-full flex-col items-center gap-1 overflow-y-auto">
          {sections.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSelectedKey(s.key)}
              aria-pressed={s.key === selectedKey}
              className={`flex w-[58px] flex-none flex-col items-center gap-1 rounded-xl px-1 py-2 text-center text-[9.5px] font-bold leading-tight transition ${
                s.key === selectedKey ? 'bg-white text-navy-950' : 'text-white/60 hover:text-white'
              }`}
            >
              <span className="grid h-[19px] w-[19px] place-items-center">{s.icon}</span>
              <span>{s.label}</span>
            </button>
          ))}
          {footerItem ? (
            <Link
              href={`/${locale}${footerItem.href}`}
              className={`mt-2 flex w-[58px] flex-none flex-col items-center gap-1 rounded-xl border-t border-white/10 px-1 pt-3 text-center text-[9.5px] font-bold leading-tight transition ${
                isActive(footerItem.href) ? 'bg-white text-navy-950' : 'text-white/60 hover:text-white'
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

      {!collapsed ? (
        <div className="flex w-[220px] flex-none flex-col overflow-y-auto border-l border-white/10 bg-navy-900 text-white">
          <div className="px-4 pb-2 pt-4 text-[10px] font-black uppercase tracking-[0.14em] text-white/40">{selected?.label}</div>
          <nav className="grid gap-1 px-2.5 pb-4">
            {selected?.items.map((n) => (
              <SidebarItem
                key={n.href}
                as={Link}
                href={`/${locale}${n.href}`}
                label={n.label}
                icon={<ItemDot active={isActive(n.href)} />}
                active={isActive(n.href)}
                tone="white"
              />
            ))}
          </nav>
        </div>
      ) : null}
    </div>
  );
}
