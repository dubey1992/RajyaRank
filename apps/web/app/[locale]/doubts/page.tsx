import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { DoubtComposer } from './composer';
import type { DoubtView } from '@rajyarank/contracts';
import { SiteCard, EmptyState, formatDate } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

const STATUS_TONE: Record<string, string> = {
  OPEN: 'bg-site-cream text-site-saffron-deep',
  ASSIGNED: 'bg-site-cream text-site-saffron-deep',
  ANSWERED: 'bg-site-mint text-site-mint-ink',
  RESOLVED: 'bg-site-mint text-site-mint-ink',
  REOPENED: 'bg-site-cream text-site-error',
  CLOSED: 'bg-site-rule text-site-body',
};

const STATUS_LABEL: Record<string, { hi: string; en: string }> = {
  OPEN: { hi: 'खुला', en: 'Open' },
  ASSIGNED: { hi: 'सौंपा गया', en: 'Assigned' },
  ANSWERED: { hi: 'जवाब मिला', en: 'Answered' },
  RESOLVED: { hi: 'हल हो गया', en: 'Resolved' },
  REOPENED: { hi: 'फिर से खोला गया', en: 'Reopened' },
  CLOSED: { hi: 'बंद', en: 'Closed' },
};
const HELP_ICON = <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.2.9-1.2 1.8M12 17h.01" /></>;
function Icon({ path, className }: { path: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className ?? 'h-5 w-5'} aria-hidden>
      {path}
    </svg>
  );
}

export default async function DoubtsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  // The experts' queue is for students with no institute; institute doubts go to
  // the institute's own teachers and aren't part of this switch.
  const paused = !me.orgId && isPaused(me, 'expert_doubts');
  const doubts = (await apiFetchServer<DoubtView[]>('/student/doubts', cookie)) ?? [];

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('मेरे सवाल', 'My Doubts')}>
      <div className="mb-6">
        <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('मेरे सवाल', 'My Doubts')}</h1>
        <p className="mt-1 text-sm text-site-body">{L('अपने शिक्षकों से पूछें और हर उत्तर को ट्रैक करें।', 'Ask your educators and track every response.')}</p>
        <p className="mt-1 text-xs text-site-body">
          {me.orgId
            ? L('आपके शिक्षक आमतौर पर 24 घंटे के अंदर जवाब देते हैं।', 'Your teacher usually replies within 24 hours.')
            : L('RajyaRank का एक विशेषज्ञ आमतौर पर 24 घंटे के अंदर जवाब देता है।', 'A RajyaRank expert usually replies within 24 hours.')}
        </p>
      </div>

      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Doubt list */}
        <section>
          {doubts.length === 0 ? (
            <EmptyState message={L('दाईं ओर से अपना पहला सवाल पूछें।', 'Ask your first doubt from the form on the right.')} />
          ) : (
            <div className="grid gap-2.5">
              {doubts.map((d) => (
                <article key={d.id} className="grid grid-cols-[auto_1fr_auto] items-start gap-3 rounded-[16px] border border-site-rule bg-white p-4">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-site-lilac text-site-sky-ink"><Icon path={HELP_ICON} className="h-[18px] w-[18px]" /></span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-site-ink">{d.bodyText.slice(0, 140)}</h3>
                    {d.replies.map((r) => (
                      <p key={r.id} className="mt-2 rounded-md bg-site-mist p-2 text-xs text-site-ink">↳ {r.bodyText}</p>
                    ))}
                    <div className="mt-2 flex gap-2 text-xs text-site-body">
                      <span>{formatDate(d.createdAt)}</span>
                      {d.replies.length ? <><span>•</span><span>{d.replies.length} {L('उत्तर', 'replies')}</span></> : null}
                    </div>
                  </div>
                  <span className={`whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-black ${STATUS_TONE[d.status] ?? 'bg-site-rule'}`}>{hi ? STATUS_LABEL[d.status]?.hi ?? d.status : STATUS_LABEL[d.status]?.en ?? d.status}</span>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Ask a doubt */}
        <aside className="lg:sticky lg:top-[94px] lg:self-start">
          <SiteCard>
            <h2 className="mb-3 font-display text-base font-extrabold text-site-ink">{L('नया सवाल पूछें', 'Ask a new doubt')}</h2>
            {paused ? (
              <p className="text-sm text-site-body">{L('नए सवाल अभी नहीं लिए जा रहे हैं। आपके पुराने सवाल और जवाब यहीं रहेंगे।', 'We’re not taking new doubts right now. Your earlier doubts and answers stay here.')}</p>
            ) : (
              <DoubtComposer locale={locale} />
            )}
          </SiteCard>
        </aside>
      </div>
    </StudentShell>
  );
}
