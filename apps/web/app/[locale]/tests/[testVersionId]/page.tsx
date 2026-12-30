import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { studentMenu } from '@rajyarank/contracts';
import { LogoMark } from '@rajyarank/ui';
import { resolveLocale } from '@/lib/i18n';
import { getMe } from '@/lib/student';
import { TestRunner } from './runner';

export const dynamic = 'force-dynamic';

// Distraction-free test surface (no sidebar shell) — keep the student focused
// on the attempt; a minimal top bar offers a deliberate exit.
//
// Previously this had NO server-side auth check at all — testVersionId
// validity was checked only client-side, inside TestRunner's POST to start
// an attempt (see runner.tsx). An anonymous crawler (no session cookie, and
// this route is also robots.txt-disallowed) got a 200 response containing
// only the "Preparing your test…" loading shell, since the actual
// valid/invalid state only resolves after a client-side request — a
// textbook Search Console "Soft 404". Every sibling authenticated page
// (dashboard, my-courses/[courseId], learn/[lessonId], and this route's own
// review/page.tsx) already does this same getMe()+redirect check; this was
// the one page in that family missing it.
export default async function TestAttemptPage(props: { params: Promise<{ locale: string; testVersionId: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMe((await cookies()).toString());
  if (!me) redirect(`/${locale}/login`);
  return (
    <div className="min-h-screen bg-site-mist">
      <header className="sticky top-0 z-20 flex h-[64px] items-center justify-between border-b border-site-rule bg-white/95 px-4 backdrop-blur-xl sm:px-7">
        <div className="flex items-center gap-2.5"><LogoMark size={34} /><span className="font-display text-lg font-extrabold tracking-tight text-site-ink">Rajya<span className="text-site-saffron-deep">Rank</span></span></div>
        <Link href={`/${locale}/tests`} className="flex min-h-[44px] items-center rounded-xl border border-site-rule bg-white px-3.5 text-xs font-extrabold text-site-ink transition hover:bg-site-mist">
          {hi ? 'बाहर निकलें' : 'Exit test'}
        </Link>
      </header>
      <main id="main" className="mx-auto max-w-[1180px] px-4 py-6 sm:px-7">
        <TestRunner testVersionId={params.testVersionId} locale={locale} wasPaid={me.planAccess?.state === 'ENDED'} instituteTests={studentMenu(me).tests} />
      </main>
    </div>
  );
}
