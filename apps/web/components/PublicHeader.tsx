import Link from 'next/link';
import { LogoMark } from '@rajyarank/ui';
import { LanguageSwitch } from './LanguageSwitch';
import { initialsOf } from '@/lib/student';
import { SITE_CLASS } from '@/lib/site-fonts';
import type { Locale } from '@/lib/i18n';
import type { MeResponse } from '@rajyarank/contracts';

/** Shared header for every public page, so the links and the look can't drift
 *  between pages. It stays at the top, unchanged, while the page scrolls. There
 *  is no menu button: on narrower screens the links get their own row, which
 *  scrolls sideways. Pricing, Blog and FAQ are in the footer. Signed-out
 *  visitors get one Log in button (staff switch tabs on the login page) and,
 *  from 768px up, a quiet Book a demo link; below that, the hero, the demo
 *  section and the footer offer the demo.
 *
 *  `me` is a prop, not fetched here: pass it wherever the page already has it.
 *  Without it the signed-out header is shown. `hideDemoLink` is for the demo
 *  pages themselves. */
export function PublicHeader({ locale, me = null, hideDemoLink = false }: { locale: Locale; me?: MeResponse | null; hideDemoLink?: boolean }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const isStudent = me?.kind === 'STUDENT';

  const links = [
    { href: `/${locale}/ai-tutor`, label: L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor') },
    { href: `/${locale}/courses`, label: L('कोर्स', 'Courses') },
    { href: `/${locale}/exams`, label: L('परीक्षाएँ', 'Exams') },
    { href: `/${locale}/current-affairs`, label: L('करेंट अफेयर्स', 'Current Affairs') },
    { href: `/${locale}#students`, label: L('छात्रों के लिए', 'For students') },
    { href: `/${locale}#institutes`, label: L('संस्थानों के लिए', 'For institutes') },
  ];
  const pill = 'inline-flex min-h-[44px] items-center justify-center rounded-full whitespace-nowrap px-4 text-sm font-bold';

  return (
    <header className={`${SITE_CLASS} sticky top-0 z-50 border-b border-site-line bg-site-ink text-white`}>
      <div className="rr-on-ink mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-2 px-4 sm:gap-x-3 md:px-5 min-[1320px]:flex-nowrap">
        <Link href={`/${locale}`} aria-label="RajyaRank" className="my-3 flex min-h-[44px] flex-none items-center gap-2.5 rounded-lg">
          <span className="flex rounded-[11px] ring-1 ring-white/25" aria-hidden="true"><LogoMark size={36} /></span>
          <span className="hidden font-display text-[21px] font-extrabold min-[480px]:inline">RajyaRank</span>
        </Link>

        <nav
          className="order-last -mx-4 w-[calc(100%+32px)] overflow-x-auto border-t border-site-line px-4 text-[14.5px] font-medium [scrollbar-width:none] md:-mx-5 md:w-[calc(100%+40px)] md:px-5 min-[1320px]:order-none min-[1320px]:mx-0 min-[1320px]:w-auto min-[1320px]:flex-1 min-[1320px]:overflow-visible min-[1320px]:border-0 min-[1320px]:px-0 [&::-webkit-scrollbar]:hidden"
          aria-label={L('मुख्य', 'Primary')}
        >
          <ul className="mx-auto flex w-max gap-5 min-[1440px]:gap-7">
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
            <>
              {hideDemoLink ? null : (
                <Link href={`/${locale}/request-demo`} prefetch={false} className="hidden min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-semibold text-site-saffron hover:text-site-saffron-soft hover:underline hover:underline-offset-4 md:inline-flex">
                  {L('डेमो बुक करें', 'Book a demo')}
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                </Link>
              )}
              <Link href={`/${locale}/login`} prefetch={false} className={`${pill} border border-site-edge text-white hover:bg-site-raised`}>{L('लॉगिन', 'Log in')}</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
