import type { ReactNode } from 'react';
import { Logo } from '@rajyarank/ui';

/** Pages for a parent with no account. No menu, sign-in or tracking: see
 *  isParentPage in the layout. */
export function ParentPage({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main id="main" className="min-h-screen bg-surface-soft px-4 py-8 md:py-14">
      <div className={`mx-auto ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-6 flex justify-center"><Logo size={36} /></div>
        {children}
      </div>
    </main>
  );
}
export const parentCard = 'rounded-xl border border-line bg-white p-5 shadow-sm sm:p-6';
