import type { ReactNode } from 'react';
import Link from 'next/link';
import { Logo } from '@rajyarank/ui';

/** Pages for a parent with no account. No menu, sign-in or tracking: see
 *  isParentPage in the layout. The logo opens the home page — a parent
 *  here was never signed in as a student, so there's no dashboard to send
 *  them to. */
export function ParentPage({ children, wide = false, locale = 'en' }: { children: ReactNode; wide?: boolean; locale?: 'hi' | 'en' }) {
  return (
    <main id="main" className="min-h-screen bg-surface-soft px-4 py-8 md:py-14">
      <div className={`mx-auto ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-6 flex justify-center">
          <Link
            href={`/${locale}`}
            aria-label={locale === 'hi' ? 'RajyaRank, होमपेज पर जाएँ' : 'RajyaRank, go to homepage'}
            className="inline-flex min-h-[44px] items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <Logo size={36} />
          </Link>
        </div>
        {children}
      </div>
    </main>
  );
}
export const parentCard = 'rounded-xl border border-line bg-white p-5 shadow-sm sm:p-6';
