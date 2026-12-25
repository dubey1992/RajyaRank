'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/** The header's menu. It opens without JavaScript; with it, choosing a link,
 *  pressing Escape or clicking elsewhere also closes it. */
export function HeaderMenu({ label, summaryClass, children }: { label: ReactNode; summaryClass: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const menu = ref.current;
    if (!menu) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (menu.open && (!menu.contains(target) || target.closest('a'))) menu.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !menu.open) return;
      menu.open = false;
      menu.querySelector('summary')?.focus();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <details ref={ref} className="relative">
      <summary className={summaryClass}>{label}</summary>
      {children}
    </details>
  );
}
