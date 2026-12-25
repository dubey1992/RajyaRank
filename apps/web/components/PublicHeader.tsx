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
 *  scrolls sideways. Pricing, Blog and FAQ are in the footer. Below 768px the
 *  button labels take two lines, so all three buttons fit beside the logo.
 *
 *  `me` is a prop, not fetched here: pass it wherever the page already has it.
 *  Without it the signed-out header is shown. */
export function PublicHeader({ locale, me = null }: { locale: Locale; me?: MeResponse | null }) {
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
  const pill = 'inline-flex min-h-[44px] items-center justify-center rounded-full px-2 text-center text-[12px] font-bold leading-[1.15] max-md:w-min min-[380px]:px-3 md:whitespace-nowrap md:px-4 md:text-sm';
  const outline = `${pill} border border-site-edge text-white hover:bg-site-raised`;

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
              {/* No-break spaces keep each label to two lines on a phone. */}
              <Link href={`/${locale}/request-demo`} prefetch={false} className={`${pill} bg-site-saffron text-site-ink hover:bg-site-saffron-soft`}>{L('डेमो बुक\u00a0करें', 'Book\u00a0a demo')}</Link>
              <Link href={`/${locale}/login?tab=student`} prefetch={false} className={outline}>{L('छात्र लॉगिन', 'Student Login')}</Link>
              <Link href={`/${locale}/login?tab=staff`} prefetch={false} className={outline}>{L('स्टाफ़ लॉगिन', 'Staff Login')}</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
