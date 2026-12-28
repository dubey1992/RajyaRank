import { SITE_CLASS } from '@/lib/site-fonts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { Locale } from '@/lib/i18n';
import type { Faq } from '@/lib/marketing-faq';

/** Building blocks shared by the public website's pages. Server-rendered. */

const BTN = 'inline-flex min-h-[52px] items-center justify-center rounded-full px-6 py-3 text-center text-base font-bold transition-colors';
export const BTN_SAFFRON = `${BTN} bg-site-saffron text-site-ink hover:bg-site-saffron-soft`;
export const BTN_INK = `${BTN} bg-site-ink text-white hover:bg-site-raised`;
export const BTN_ON_INK = `${BTN} border border-site-edge text-white hover:bg-site-raised`;
export const BTN_OUTLINE = `${BTN} border border-site-field bg-white text-site-ink hover:bg-site-mist`;
export const TEXT_LINK = 'inline-flex min-h-[44px] items-center font-bold text-site-ink underline decoration-site-saffron decoration-2 underline-offset-4 hover:text-site-sky-ink';

/** Hindi letters carry marks above and below, so Hindi headings need more
 *  room between lines. */
export const H1 = 'font-display text-[40px] font-extrabold leading-[1.04] tracking-[-0.02em] [&:lang(hi)]:text-[36px] [&:lang(hi)]:leading-[1.25] [&:lang(hi)]:tracking-normal';
export const H2 = 'font-display text-[34px] font-extrabold leading-[1.08] tracking-[-0.01em] md:text-[46px] [&:lang(hi)]:text-[29px] [&:lang(hi)]:leading-[1.3] [&:lang(hi)]:tracking-normal md:[&:lang(hi)]:text-[38px]';
export const WRAP = 'mx-auto w-full max-w-[1200px] px-5 md:px-6';

export const ICONS = {
  cap: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5',
  building: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2z',
  play: 'M5 3l14 9-14 9z',
  file: 'M6 2h9l5 5v15H6zM14 2v6h6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  star: 'M12 2l3 7h7l-5.5 4 2 7L12 16l-6.5 4 2-7L2 9h7z',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  pencil: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  upload: 'M4 16v4h16v-4M12 16V4M7 9l5-5 5 5',
  download: 'M4 16v4h16v-4M12 4v12M7 11l5 5 5-5',
  layers: 'M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  tick: 'M5 12l5 5 9-10',
} as const;

export function Icon({ name, size = 22, strokeWidth = 2, className = '' }: { name: keyof typeof ICONS; size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`flex-none ${className}`}>
      <path d={ICONS[name]} />
    </svg>
  );
}

export type Status = 'live' | 'starting' | 'coming';
const STATUS: Record<Status, [string, string, string]> = {
  live: ['लाइव', 'Live', 'bg-site-mint text-site-mint-ink'],
  starting: ['जल्द शुरू', 'Starting soon', 'bg-site-cream text-site-saffron-deep'],
  coming: ['जल्द आ रहा है', 'Coming soon', 'bg-site-sky text-site-sky-ink'],
};
/** Live means it works in production today. Never set it by hand for
 *  something behind a switch: read the switch (see lib/site.ts). */
export function Badge({ status, hi }: { status: Status; hi: boolean }) {
  const [labelHi, labelEn, tone] = STATUS[status];
  return <span className={`flex-none whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-bold leading-4 ${tone}`}>{hi ? labelHi : labelEn}</span>;
}

export function Kicker({ children, className = 'text-site-saffron-deep' }: { children: ReactNode; className?: string }) {
  return <p className={`text-[13px] font-bold uppercase tracking-[1px] [&:lang(hi)]:text-sm [&:lang(hi)]:tracking-normal ${className}`}>{children}</p>;
}

export function SectionHead({ kicker, title, text, kickerClass, textClass = 'text-site-body' }: { kicker?: string; title: string; text?: string; kickerClass?: string; textClass?: string }) {
  return (
    <div className="flex max-w-[720px] flex-col gap-2.5">
      {kicker ? <Kicker className={kickerClass}>{kicker}</Kicker> : null}
      <h2 className={H2}>{title}</h2>
      {text ? <p className={`text-[17px] leading-[1.6] ${textClass}`}>{text}</p> : null}
    </div>
  );
}

export function FaqList({ faqs }: { faqs: Faq[] }) {
  return (
    <div className="flex flex-col gap-3">
      {faqs.map((f) => (
        <details key={f.id} className="group rounded-[18px] bg-white">
          <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-4 rounded-[18px] px-5 py-4 text-[17px] font-bold [&::-webkit-details-marker]:hidden">
            <span>{f.q}</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true" className="flex-none text-site-saffron-deep transition-transform group-open:rotate-45">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </summary>
          <p className="px-5 pb-5 text-[15px] leading-[1.6] text-site-body">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function ClosingCta({ title, locale }: { title: string; locale: Locale }) {
  const hi = locale === 'hi';
  return (
    <section className="rr-on-ink bg-site-ink text-white">
      <div className={`${WRAP} flex flex-wrap items-center justify-between gap-6 py-16 md:py-[72px]`}>
        <h2 className={`${H2} max-w-[680px] md:!text-[40px] md:[&:lang(hi)]:!text-[34px]`}>{title}</h2>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Link prefetch={false} href={`/${locale}/signup`} className={BTN_SAFFRON}>{hi ? 'मुफ़्त शुरू करें' : 'Start free'}</Link>
          <Link prefetch={false} href={`/${locale}/request-demo`} className={BTN_ON_INK}>{hi ? 'डेमो बुक करें' : 'Book a demo'}</Link>
        </div>
      </div>
    </section>
  );
}

export function SiteFooter({ locale }: { locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const columns: [string, [string, string][]][] = [
    [L('सीखें', 'Learn'), [
      ['/ai-tutor', L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')],
      ['/school-learning', L('स्कूल की पढ़ाई', 'School learning')],
      ['/for-parents', L('अभिभावकों के लिए', 'For parents')],
      ['/exams', L('परीक्षाएँ', 'Exams')],
      ['/courses', L('कोर्स', 'Courses')],
      ['/content', L('अध्ययन सामग्री', 'Study content')],
      ['/#daily-quiz', L('दैनिक क्विज़', 'Daily quiz')],
    ]],
    [L('संसाधन', 'Resources'), [
      ['/current-affairs', L('करेंट अफेयर्स', 'Current affairs')],
      ['/blog', L('ब्लॉग', 'Blog')],
      ['/pricing', L('मूल्य', 'Pricing')],
      ['/faq', L('सामान्य प्रश्न', 'FAQ')],
      ['/#app', L('मोबाइल ऐप', 'Mobile app')],
    ]],
    [L('संस्थान और सहायता', 'Institutes and support'), [
      ['/request-demo', L('डेमो बुक करें', 'Book a demo')],
      ['/contact', L('संपर्क', 'Contact')],
      ['/privacy', L('गोपनीयता', 'Privacy')],
      ['/terms', L('शर्तें', 'Terms')],
    ]],
  ];
  const link = 'inline-flex min-h-[36px] items-center text-site-soft hover:text-white hover:underline';
  return (
    <footer className={`${SITE_CLASS} rr-on-ink border-t border-site-line bg-site-ink text-white`}>
      <div className={`${WRAP} grid gap-x-8 gap-y-10 py-14 sm:grid-cols-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]`}>
        <div>
          <p className="font-display text-[22px] font-extrabold">RajyaRank</p>
          <p className="mt-2 max-w-[280px] text-sm leading-[1.6] text-site-soft">{L('हिंदी-प्रथम परीक्षा तैयारी, पूरे भारत के छात्रों और संस्थानों के लिए।', 'Hindi-first exam preparation for students and institutes all over India.')}</p>
        </div>
        {columns.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h3 className="mb-2 text-[15px] font-bold">{title}</h3>
            <ul className="text-sm">
              {links.map(([href, label]) => (
                <li key={href}><Link prefetch={false} href={`/${locale}${href.replace(/^\/#/, '#')}`} className={link}>{label}</Link></li>
              ))}
              {links.some(([href]) => href === '/contact') ? <li><a href="mailto:support@rajyarank.com" className={link}>support@rajyarank.com</a></li> : null}
            </ul>
          </nav>
        ))}
      </div>
      {/* Bottom padding keeps the last line clear of the floating buttons. */}
      <div className={`${WRAP} border-t border-site-line pb-24 pt-5 text-[13px] leading-[1.6] text-site-soft`}>
        <p>© 2026 RajyaRank</p>
        <p className="mt-1">
          {L('विकसित द्वारा', 'Developed by')} <strong className="text-white">NEXTWEBGEN INFOTECH PRIVATE LIMITED</strong>
          {' · '}Oakwood Estate Akashneem Marg, OE-410, Oakwood Estate Condominium Association, DLF City Phase-II, Gurgaon, Haryana 122002, India
          {' · '}GSTIN: 06AAHCN3398J1Z0
        </p>
      </div>
    </footer>
  );
}
