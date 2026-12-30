import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { MeResponse, ProfileResponse, TicketView } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { StudentShell } from '@/components/StudentShell';
import { SiteCard, EmptyState } from '@rajyarank/ui';
import { SupportTicketComposer } from './composer';
import { TicketCard } from './ticket-card';

export const dynamic = 'force-dynamic';

function initialsOf(name: string | null): string {
  if (!name) return 'S';
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'S';
}

function Icon({ path, className }: { path: React.ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className ?? 'h-5 w-5'} aria-hidden>
      {path}
    </svg>
  );
}
const PHONE_ICON = <><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M10 18h4" /></>;

export default async function SupportPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();
  const [me, profile, tickets] = await Promise.all([
    apiFetchServer<MeResponse>('/auth/me', cookie),
    apiFetchServer<ProfileResponse>('/auth/me/profile', cookie),
    apiFetchServer<TicketView[]>('/student/support-tickets', cookie),
  ]);
  if (!me) redirect(`/${locale}/login`);

  const headPhone = profile?.institution?.headPhone ?? null;
  const faqs = [
    { q: L('ऑफ़लाइन अध्ययन के लिए PDF कैसे डाउनलोड करें?', 'How do I download a PDF for offline study?'), a: L('पाठ खोलें, संसाधन चुनें, और जहाँ अनुमति हो वहाँ डाउनलोड चुनें।', 'Open the lesson, select Resources, and choose Download where your course permits offline access.') },
    { q: L('कोर्स एक्सेस समाप्त होने पर क्या होता है?', 'What happens when my course access expires?'), a: L('सुरक्षित पाठ और टेस्ट अनुपलब्ध हो जाते हैं, पर आपका अकाउंट और खरीद इतिहास बना रहता है।', 'Protected lessons and tests become unavailable, but your account and purchase history remain accessible.') },
    { q: L('क्या एक ही अकाउंट दूसरे डिवाइस पर उपयोग कर सकते हैं?', 'Can I use the same account on another device?'), a: L('हाँ, आपके प्लान की डिवाइस-सीमा के भीतर। संदिग्ध उपयोग पर सत्यापन माँगा जा सकता है।', 'Yes, within the device limits applicable to your plan. Suspicious simultaneous use may trigger verification.') },
  ];

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सहायता केंद्र', 'Help centre')}>
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('सहायता और सपोर्ट', 'Help & Support')}</h1>
          <p className="mt-1 text-sm text-site-body">{L('उत्तर पाएँ या हमारी स्टूडेंट-सपोर्ट टीम से संपर्क करें।', 'Find answers or contact our student-support team.')}</p>
        </div>
        <Link href={`/${locale}/doubts`} className="inline-flex min-h-[44px] items-center gap-2 self-start rounded-xl bg-site-saffron px-4 text-sm font-extrabold text-site-ink transition hover:bg-site-saffron-deep hover:text-white">
          + {L('डाउट पूछें', 'Ask a doubt')}
        </Link>
      </div>

      {/* On a wide screen the form sits beside everything else. The second row
          takes the spare height, so a tall form leaves no gap under the tickets. */}
      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]">
        <section className="min-w-0">
          <h2 className="mb-3 font-display text-base font-extrabold text-site-ink">{L('मेरे सपोर्ट टिकट', 'My support tickets')}</h2>
          {(tickets ?? []).length === 0 ? (
            <EmptyState message={L('फ़ॉर्म भरकर अपना पहला टिकट भेजें।', 'Use the form to send your first ticket.')} />
          ) : (
            <div className="grid gap-2.5">
              {(tickets ?? []).map((t) => (
                <TicketCard key={t.id} ticket={t} locale={locale} meId={me.userId} />
              ))}
            </div>
          )}
        </section>
        <aside className="lg:sticky lg:top-[94px] lg:row-span-2 lg:self-start">
          <SiteCard>
            <h2 className="mb-3 font-display text-base font-extrabold text-site-ink">{L('नया टिकट भेजें', 'Submit a new ticket')}</h2>
            <SupportTicketComposer locale={locale} />
          </SiteCard>
        </aside>

        <div className="grid min-w-0 content-start gap-[18px]">
          <SiteCard className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <span aria-hidden="true" className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-[15px] bg-site-sky text-site-sky-ink"><Icon path={PHONE_ICON} /></span>
            <div className="min-w-0 flex-1 basis-52">
              <h2 className="text-sm font-extrabold text-site-ink">{L('कॉल सपोर्ट', 'Call support')}</h2>
              <p className="mt-0.5 text-xs text-site-body">
                {headPhone
                  ? L('लॉगिन या भुगतान-एक्सेस की तत्काल समस्याओं के लिए अपने संस्थान से संपर्क करें।', 'For urgent login or payment-access issues, contact your institute.')
                  : L('आपका खाता अभी किसी संस्थान से जुड़ा नहीं है, इसलिए कोई कॉल सपोर्ट नंबर उपलब्ध नहीं है।', "Your account isn't linked to an institute yet, so no call support number is available.")}
              </p>
            </div>
            {headPhone ? <a href={`tel:${headPhone}`} className="text-lg font-black text-site-saffron-deep hover:underline">{headPhone}</a> : null}
          </SiteCard>

          <SiteCard>
            <h2 className="mb-4 font-display text-base font-extrabold text-site-ink">{L('अक्सर पूछे जाने वाले प्रश्न', 'Frequently asked questions')}</h2>
            <div className="grid gap-3">
              {faqs.map((f) => (
                <details key={f.q} className="group rounded-md border border-site-rule">
                  <summary className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm font-extrabold text-site-ink [&::-webkit-details-marker]:hidden">
                    <span>{f.q}</span>
                    <span className="text-lg text-site-saffron-deep transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="px-4 pb-3.5 text-sm text-site-body">{f.a}</p>
                </details>
              ))}
            </div>
          </SiteCard>
        </div>
      </div>
    </StudentShell>
  );
}
