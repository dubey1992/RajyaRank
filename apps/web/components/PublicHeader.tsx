import Link from 'next/link';
import { LogoMark } from '@rajyarank/ui';
import { LanguageSwitch } from './LanguageSwitch';
import { HeaderMenu } from './site/HeaderMenu';
import { initialsOf } from '@/lib/student';
import { SITE_CLASS } from '@/lib/site-fonts';
import type { Locale } from '@/lib/i18n';
import type { MeResponse } from '@rajyarank/contracts';

/** Shared header for every public page, so the links, the menu and the look
 *  can't drift between pages.
 *
 *  `me` is a prop, not fetched here: pass it wherever the page already has it.
 *  Without it the signed-out header is shown. */
export function PublicHeader({ locale, me = null }: { locale: Locale; me?: MeResponse | null }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const isStudent = me?.kind === 'STUDENT';

  const main = [
    { href: `/${locale}/ai-tutor`, label: L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor') },
    { href: `/${locale}#students`, label: L('छात्रों के लिए', 'For students') },
    { href: `/${locale}#institutes`, label: L('संस्थानों के लिए', 'For institutes') },
    { href: `/${locale}/exams`, label: L('परीक्षाएँ', 'Exams') },
    { href: `/${locale}#pricing`, label: L('मूल्य', 'Pricing') },
  ];
  const more = [
    { href: `/${locale}/courses`, label: L('कोर्स', 'Courses') },
    { href: `/${locale}/current-affairs`, label: L('करेंट अफेयर्स', 'Current affairs') },
    { href: `/${locale}/blog`, label: L('ब्लॉग', 'Blog') },
    { href: `/${locale}/faq`, label: L('सामान्य प्रश्न', 'FAQ') },
  ];
  const pill = 'min-h-[44px] items-center justify-center whitespace-nowrap rounded-full px-4 text-sm font-bold';
  const saffron = `${pill} bg-site-saffron text-site-ink hover:bg-site-saffron-soft`;
  const outline = `${pill} border border-site-edge text-white hover:bg-site-raised`;
  const menuLink = 'flex min-h-[44px] items-center rounded-xl px-3 hover:bg-site-mist';

  return (
    <header className={`${SITE_CLASS} sticky top-0 z-50 border-b border-site-line bg-site-ink text-white`}>
      <div className="rr-on-ink mx-auto flex min-h-[68px] max-w-[1240px] items-center gap-3 px-4 md:px-5">
        <Link href={`/${locale}`} className="flex min-h-[44px] flex-none items-center gap-2.5 rounded-lg">
          <span className="flex rounded-[11px] ring-1 ring-white/25" aria-hidden="true"><LogoMark size={36} /></span>
          <span className="font-display text-[21px] font-extrabold">RajyaRank</span>
        </Link>

        <nav className="ml-3 hidden items-center gap-5 text-[15px] font-medium xl:flex" aria-label={L('मुख्य', 'Primary')}>
          {main.map((item, i) => (
            <Link key={item.href} href={item.href} prefetch={false} className={`flex min-h-[44px] items-center whitespace-nowrap hover:text-white hover:underline hover:underline-offset-4 ${i ? 'text-site-soft' : 'text-white'}`}>
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <LanguageSwitch locale={locale} tone="ink" />
          {isStudent ? (
            <Link href={`/${locale}${me.homeRoute}`} className={`${saffron} hidden gap-2 sm:inline-flex`}>
              <span className="grid h-7 w-7 place-items-center rounded-full bg-site-ink text-[11px] text-white" aria-hidden="true">{initialsOf(me.displayName)}</span>
              {L('डैशबोर्ड', 'Dashboard')}
            </Link>
          ) : (
            <>
              <Link href={`/${locale}/login?tab=student`} prefetch={false} className={`${pill} hidden !px-2 hover:underline hover:underline-offset-4 lg:inline-flex`}>{L('लॉगिन', 'Log in')}</Link>
              <Link href={`/${locale}/request-demo`} prefetch={false} className={`${outline} hidden md:inline-flex`}>{L('डेमो बुक करें', 'Book a demo')}</Link>
              <Link href={`/${locale}/signup`} prefetch={false} className={`${saffron} hidden sm:inline-flex`}>{L('मुफ़्त शुरू करें', 'Start free')}</Link>
            </>
          )}

          <HeaderMenu
            summaryClass="flex h-11 min-w-[44px] cursor-pointer list-none items-center justify-center rounded-full border border-site-edge hover:bg-site-raised [&::-webkit-details-marker]:hidden"
            label={
              <>
                <span className="rr-visually-hidden">{L('मेनू', 'Menu')}</span>
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              </>
            }
          >
            <div className="rr-on-white absolute right-0 top-[calc(100%+10px)] max-h-[calc(100vh-90px)] w-[min(300px,calc(100vw-32px))] overflow-y-auto rounded-card border border-site-rule bg-white p-3 text-site-ink shadow-card">
              <nav className="text-[15px] font-medium" aria-label={L('मेनू', 'Menu')}>
                <div className="xl:hidden">
                  {main.map((item) => <Link key={item.href} href={item.href} prefetch={false} className={menuLink}>{item.label}</Link>)}
                </div>
                {more.map((item) => <Link key={item.href} href={item.href} prefetch={false} className={menuLink}>{item.label}</Link>)}
              </nav>
              <div className="mt-2 grid gap-2 border-t border-site-rule pt-3">
                {isStudent ? (
                  <Link href={`/${locale}${me.homeRoute}`} className={`${saffron} flex`}>{L('डैशबोर्ड पर जाएँ', 'Go to Dashboard')}</Link>
                ) : (
                  <>
                    <Link href={`/${locale}/signup`} prefetch={false} className={`${saffron} flex sm:hidden`}>{L('मुफ़्त शुरू करें', 'Start free')}</Link>
                    <Link href={`/${locale}/request-demo`} prefetch={false} className={`${pill} flex border border-site-field hover:bg-site-mist md:hidden`}>{L('डेमो बुक करें', 'Book a demo')}</Link>
                    <Link href={`/${locale}/login?tab=student`} prefetch={false} className={`${pill} flex border border-site-field hover:bg-site-mist`}>{L('छात्र लॉगिन', 'Student Login')}</Link>
                    <Link href={`/${locale}/login?tab=staff`} prefetch={false} className={`${pill} flex border border-site-field hover:bg-site-mist`}>{L('स्टाफ़ लॉगिन', 'Staff Login')}</Link>
                  </>
                )}
              </div>
            </div>
          </HeaderMenu>
        </div>
      </div>
    </header>
  );
}
