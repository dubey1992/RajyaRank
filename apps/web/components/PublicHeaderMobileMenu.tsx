'use client';
import { useState } from 'react';
import Link from 'next/link';

/** Hamburger button + slide-over drawer for the marketing header's nav links,
 *  shown below the 1200px breakpoint where the full link row no longer fits
 *  (PublicHeader shows all the links inline at that width and up instead). */
export function PublicHeaderMobileMenu({ links, hi }: { links: { href: string; label: string }[]; hi: boolean }) {
  const [open, setOpen] = useState(false);
  const L = (h: string, e: string) => (hi ? h : e);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={L('मेन्यू खोलें', 'Open menu')}
        aria-expanded={open}
        className="grid h-11 w-11 flex-none place-items-center rounded-xl text-white hover:bg-site-raised min-[1200px]:hidden"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" className="h-6 w-6" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>

      {open ? (
        <div className="fixed inset-0 z-[120] min-[1200px]:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside
            aria-label={L('मेन्यू', 'Navigation menu')}
            className="absolute inset-y-0 right-0 flex w-[280px] max-w-[85vw] flex-col overflow-auto bg-site-ink px-4 py-5 text-white"
          >
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={L('मेन्यू बंद करें', 'Close menu')}
              className="mb-3 grid h-11 w-11 place-items-center self-end rounded-xl text-white/80 hover:bg-white/10"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" className="h-5 w-5" aria-hidden="true"><path d="M5 5 19 19M19 5 5 19" /></svg>
            </button>
            <ul className="flex flex-col gap-1">
              {links.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    prefetch={false}
                    onClick={() => setOpen(false)}
                    className="flex min-h-[44px] items-center rounded-lg px-2.5 text-[15px] font-semibold text-white/90 hover:bg-white/10"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      ) : null}
    </>
  );
}
