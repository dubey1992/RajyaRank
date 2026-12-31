import type { ReactNode } from 'react';
import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { Poppins, Noto_Sans_Devanagari, Bricolage_Grotesque, Inter } from 'next/font/google';
import NextTopLoader from 'nextjs-toploader';
import { resolveLocale, getT } from '@/lib/i18n';
import { RegisterSW } from '@/components/RegisterSW';
import { GoogleAnalytics } from '@/components/GoogleAnalytics';
import { MetaPixel } from '@/components/MetaPixel';
import { AttributionCapture } from '@/components/AttributionCapture';
import { WhatsAppButton } from '@/components/WhatsAppButton';
import { getMe } from '@/lib/student';
import '@rajyarank/ui/styles.css';
import './globals.css';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

// Self-hosted at build time (no runtime request to fonts.googleapis.com, no
// layout shift) — previously the site only ever *referenced* 'Poppins' and
// 'Noto Sans Devanagari' by name in CSS with nothing actually loading them,
// so every visitor silently got system-font fallbacks the whole time.
const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800', '900'],
  variable: '--font-sans',
  display: 'swap',
});
const notoSansDevanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari'],
  weight: 'variable',
  variable: '--font-noto-deva',
  display: 'swap',
  // 118 KB: fetched when a page shows Hindi, not ahead of every page's CSS.
  preload: false,
});
// MF-02's wiring (not started yet): page titles/big numbers on the
// revamped student pages. Scoped to those pages' own `font-display`/
// `font-body` classes only, not to body's default — RV-01..03 keep Poppins
// until MF-02 extends this everywhere and to the sign-in pages.
const bricolage = Bricolage_Grotesque({ subsets: ['latin'], weight: '800', variable: '--rr-font-display', display: 'swap', preload: false });
const inter = Inter({ subsets: ['latin'], weight: 'variable', variable: '--rr-font-body', display: 'swap', preload: false });

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  // Pan-India positioning, not Bihar/Jharkhand-only — this is the exact text
  // Google shows as the search-result snippet, so it must match the site's
  // actual positioning everywhere else (e.g. the homepage hero already says
  // "All Over India" / "देश भर में" — this previously didn't match it). It
  // names only what every visitor can use: no mock tests, no daily news.
  const description = hi
    ? 'पूरे भारत में सरकारी परीक्षाओं की तैयारी: BPSC, SSC, रेलवे और पुलिस। RajyaRank AI ट्यूटर, तैयारी के गाइड और अपनी पढ़ाई की योजना, हिंदी और अंग्रेज़ी में।'
    : 'Government exam preparation for students all over India: BPSC, SSC, Railways and Police. RajyaRank AI Tutor, preparation guides and your own study plan, in Hindi and English.';
  return {
    metadataBase: new URL(SITE),
    title: { default: 'RajyaRank', template: '%s · RajyaRank' },
    description,
    manifest: '/manifest.webmanifest',
    icons: { icon: '/icon.svg' },
    alternates: {
      canonical: `/${locale}`,
      languages: { 'hi-IN': '/hi', 'en-IN': '/en', 'x-default': '/en' },
    },
    openGraph: {
      type: 'website',
      siteName: 'RajyaRank',
      locale: hi ? 'hi_IN' : 'en_IN',
      url: `${SITE}/${locale}`,
      title: 'RajyaRank',
      description,
    },
    // Fallback Twitter card for every page that doesn't set its own (most
    // pages previously had none at all — only blog posts did). A page-level
    // `metadata`/`generateMetadata` export can still override this.
    twitter: {
      card: 'summary_large_image',
      title: 'RajyaRank',
      description,
    },
  };
}

export const viewport: Viewport = {
  themeColor: '#0b2f4f',
};

export default async function LocaleLayout(props: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const params = await props.params;
  const { children } = props;
  const locale = resolveLocale(params.locale);
  const t = getT(locale);
  // Only a logged-in student session can ever be a minor — skip the extra
  // /auth/me round-trip entirely for anonymous visitors and staff sessions,
  // so this stays free for the vast majority of page views. See
  // MetaPixel.tsx's own comment on why this must be suppressed, not just
  // the server-side Conversions API call.
  const studentCookie = (await cookies()).get('rr_at');
  const me = studentCookie ? await getMe((await cookies()).toString()) : null;
  const isMinor = Boolean(me?.isMinor || me?.ageUnknown);
  // The parent's pages (SS-02, OL-08, SS-03) hold a secret link or are about a child.
  const isParentPage = /^\/(hi|en)\/(pay|parent-consent|parent-progress|my-family)\/?$/.test((await headers()).get('x-pathname') ?? '');
  const noTracking = isMinor || isParentPage;
  // translate="no": the platform is genuinely bilingual, never machine-translated.
  return (
    <html lang={locale} translate="no" className={`${poppins.variable} ${notoSansDevanagari.variable} ${bricolage.variable} ${inter.variable}`}>
      <body className={locale === 'hi' ? 'font-deva' : 'font-sans'} data-no-tracking={noTracking ? '' : undefined}>
        {/* Progress bar during page transitions — most pages are SSR'd
            (force-dynamic + server-side data fetches), which otherwise gave no
            feedback between clicking a link and the next page appearing. */}
        <NextTopLoader color="#f97316" showSpinner={false} height={3} shadow="0 0 10px #f97316,0 0 5px #f97316" />
        <a href="#main" className="rr-visually-hidden">
          {t('common.appName')}
        </a>
        {children}
        {isParentPage ? null : <WhatsAppButton locale={locale} />}
        <RegisterSW />
        {noTracking ? null : <GoogleAnalytics />}
        <MetaPixel isMinor={noTracking} />
        {isParentPage ? null : <AttributionCapture />}
      </body>
    </html>
  );
}
