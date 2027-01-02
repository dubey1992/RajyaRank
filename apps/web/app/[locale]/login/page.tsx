import type { Metadata } from 'next';
import type { SignInMethods, StudentSubscriptionPlanView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getSiteFacts } from '@/lib/site';
import LoginClient from './LoginClient';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'साइन इन करें' : 'Sign in';
  const description = hi
    ? 'RajyaRank में छात्र या स्टाफ़ के रूप में साइन इन करें।'
    : 'Sign in to RajyaRank as a student or staff member.';
  return {
    title,
    description,
    // Auth gateway, not content — same "no SEO value, just noise" reasoning
    // as /search (see sitemap.ts). It was showing up in Search Console
    // impressions despite having nothing for a searcher to land on.
    robots: { index: false },
    alternates: {
      canonical: `/${locale}/login`,
      languages: { 'hi-IN': '/hi/login', 'en-IN': '/en/login', 'x-default': '/en/login' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/login`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function LoginPage() {
  // Without an answer the page still offers email and password.
  const [methods, plans, facts] = await Promise.all([
    apiFetchServer<SignInMethods>('/auth/student/methods', '').catch(() => null),
    apiFetchServer<StudentSubscriptionPlanView[]>('/self-learning/plans', '').catch(() => null),
    getSiteFacts(),
  ]);
  const freeDays = plans?.find((p) => p.code === 'FREE')?.freeDays ?? null;
  return <LoginClient methods={methods} freeDays={freeDays} askByPhoto={facts.askByPhoto} askByVoice={facts.askByVoice} newStudentsWait={facts.newStudentsWait} />;
}
