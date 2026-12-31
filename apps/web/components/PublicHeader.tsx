import Link from 'next/link';
import { LogoMark } from '@rajyarank/ui';
import { LanguageSwitch } from './LanguageSwitch';
import { PublicHeaderMobileMenu } from './PublicHeaderMobileMenu';
import { affairsAreEmpty } from '@/lib/public-lists';
import { initialsOf } from '@/lib/student';
import { SITE_CLASS } from '@/lib/site-fonts';
import type { Locale } from '@/lib/i18n';
import type { MeResponse } from '@rajyarank/contracts';

/** Shared header for every public page, so the links and the look can't drift
 *  between pages. It stays at the top, unchanged, while the page scrolls. At
 *  1200px and up the links sit inline, spread evenly; below that a hamburger
 *  button opens a drawer with every link instead. The header is as wide as
 *  the page content (`wrap` in site/ui). Pricing, Blog and FAQ are in the
 *  footer. Signed-out visitors get one Log in button (staff switch tabs on
 *  the login page). The hero, the demo section and the footer offer the demo.
 *  Current affairs is left out while it has nothing to read (IX-01).
 *
 *  `me` is a prop, not fetched here: pass it wherever the page already has it.
 *  Without it the signed-out header is shown. */
export async function PublicHeader({ locale, me = null }: { locale: Locale; me?: MeResponse | null }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const isStudent = me?.kind === 'STUDENT';

  const links = [
    { href: `/${locale}/ai-tutor`, label: L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor') },
    { href: `/${locale}/courses`, label: L('कोर्स', 'Courses') },
    { href: `/${locale}/exams`, label: L('परीक्षाएँ', 'Exams') },
    ...((await affairsAreEmpty()) ? [] : [{ href: `/${locale}/current-affairs`, label: L('करेंट अफेयर्स', 'Current Affairs') }]),
    { href: `/${locale}#students`, label: L('छात्रों के लिए', 'For students') },
    { href: `/${locale}#institutes`, label: L('संस्थानों के लिए', 'For institutes') },
  ];
  const pill = 'inline-flex min-h-[44px] items-center justify-center rounded-full whitespace-nowrap px-4 text-sm font-bold';

  return (
    <header className={`${SITE_CLASS} sticky top-0 z-50 border-b border-site-line bg-site-ink text-white`}>
      <div className="rr-on-ink mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-2 px-5 sm:gap-x-3 md:px-6 min-[1200px]:flex-nowrap min-[1200px]:gap-x-0">
        <Link
          href={isStudent ? `/${locale}${me.homeRoute}` : `/${locale}`}
          aria-label={isStudent ? L('RajyaRank, डैशबोर्ड पर जाएँ', 'RajyaRank, go to dashboard') : L('RajyaRank, होमपेज पर जाएँ', 'RajyaRank, go to homepage')}
          className="my-3 flex min-h-[44px] flex-none items-center gap-2.5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <span className="flex rounded-[11px] ring-1 ring-white/25" aria-hidden="true"><LogoMark size={36} /></span>
          <span className="hidden font-display text-[21px] font-extrabold min-[480px]:inline">RajyaRank</span>
        </Link>

        <nav className="hidden min-[1200px]:flex min-[1200px]:flex-1 text-[14.5px] font-medium" aria-label={L('मुख्य', 'Primary')}>
          <ul className="flex w-full justify-evenly gap-0">
            {links.map((item) => (
              <li key={item.href}>
                <Link href={item.href} prefetch={false} className="flex min-h-[44px] items-center whitespace-nowrap text-site-soft hover:text-white hover:underline hover:underline-offset-4">{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-1 min-[380px]:gap-1.5 sm:gap-2">
          <LanguageSwitch locale={locale} tone="ink" />
          {isStudent ? (
            <Link href={`/${locale}${me.homeRoute}`} className={`${pill} gap-2 bg-site-saffron text-site-ink hover:bg-site-saffron-soft`}>
              <span className="grid h-7 w-7 place-items-center rounded-full bg-site-ink text-[11px] text-white" aria-hidden="true">{initialsOf(me.displayName)}</span>
              {L('डैशबोर्ड', 'Dashboard')}
            </Link>
          ) : (
            <Link href={`/${locale}/login`} prefetch={false} className={`${pill} border border-site-edge text-white hover:bg-site-raised`}>{L('लॉगिन', 'Log in')}</Link>
          )}
          <PublicHeaderMobileMenu links={links} hi={hi} />
        </div>
      </div>
    </header>
  );
}
