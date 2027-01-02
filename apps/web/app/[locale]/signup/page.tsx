import type { Metadata } from 'next';
import type { SignInMethods, StudentSubscriptionPlanView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getSiteFacts } from '@/lib/site';
import LoginClient from '../login/LoginClient';

// NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in robots.ts.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const title = hi ? 'खाता बनाएँ' : 'Create your account';
  const description = hi
    ? 'RajyaRank पर मुफ़्त खाता बनाएँ और सरकारी परीक्षा की तैयारी शुरू करें।'
    : 'Create a free RajyaRank account and start your government exam preparation.';
  return {
    title,
    description,
    // Auth gateway, not content — same "no SEO value, just noise" reasoning
    // as /search (see sitemap.ts). It was showing up in Search Console
    // impressions despite having nothing for a searcher to land on.
    robots: { index: false },
    alternates: {
      canonical: `/${locale}/signup`,
      languages: { 'hi-IN': '/hi/signup', 'en-IN': '/en/signup', 'x-default': '/en/signup' },
    },
    openGraph: { type: 'website', title, description, url: `${SITE}/${locale}/signup`, images: [`${SITE}/opengraph-image`] },
    twitter: { card: 'summary_large_image', title, description },
  };
}

// /signup is the same one screen as /login, just opened on its Create
// account tab — RV-02. The route itself must keep working, so it stays.
export default async function SignupPage() {
  const [methods, plans, facts] = await Promise.all([
    apiFetchServer<SignInMethods>('/auth/student/methods', '').catch(() => null),
    apiFetchServer<StudentSubscriptionPlanView[]>('/self-learning/plans', '').catch(() => null),
    getSiteFacts(),
  ]);
  const freeDays = plans?.find((p) => p.code === 'FREE')?.freeDays ?? null;
  return <LoginClient methods={methods} freeDays={freeDays} askByPhoto={facts.askByPhoto} askByVoice={facts.askByVoice} newStudentsWait={facts.newStudentsWait} initialScreen="create-account" />;
}
