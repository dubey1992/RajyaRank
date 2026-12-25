import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { MeResponse, ProfileResponse, TicketView } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { StudentShell } from '@/components/StudentShell';
import { SupportTicketComposer } from './composer';
import { TicketCard } from './ticket-card';

export const dynamic = 'force-dynamic';

function initialsOf(name: string | null): string {
  if (!name) return 'S';
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'S';
}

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
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सहायता केंद्र', 'Help centre')} hasInstitute={Boolean(me.orgId)}>
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div>
          <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{L('सहायता और सपोर्ट', 'Help & Support')}</h1>
          <p className="mt-1 text-sm text-muted">{L('उत्तर पाएँ या हमारी स्टूडेंट-सपोर्ट टीम से संपर्क करें।', 'Find answers or contact our student-support team.')}</p>
        </div>
        <Link href={`/${locale}/doubts`} className="inline-flex min-h-[42px] items-center gap-2 self-start rounded-xl bg-orange-500 px-4 text-xs font-extrabold text-white shadow-[0_9px_20px_rgba(245,116,23,0.2)] transition hover:-translate-y-0.5 hover:bg-orange-600">
          + {L('डाउट पूछें', 'Ask a doubt')}
        </Link>
      </div>

      {/* On a wide screen the form sits beside everything else. The second row
          takes the spare height, so a tall form leaves no gap under the tickets. */}
      <div className="grid gap-[18px] lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr]">
        <section className="min-w-0">
          <h2 className="mb-3 text-base font-black tracking-tight text-navy-950">{L('मेरे सपोर्ट टिकट', 'My support tickets')}</h2>
          {(tickets ?? []).length === 0 ? (
            <div className="rounded-[18px] border border-line bg-white p-10 text-center">
              <div className="mx-auto grid h-16 w-16 place-items-center rounded-[20px] bg-surface-soft text-2xl">🎫</div>
              <h3 className="mt-3.5 text-[15px] font-black text-navy-900">{L('अभी कोई टिकट नहीं', 'No tickets yet')}</h3>
              <p className="mx-auto mt-1 max-w-xs text-xs text-muted">{L('फ़ॉर्म भरकर अपना पहला टिकट भेजें।', 'Use the form to send your first ticket.')}</p>
            </div>
          ) : (
            <div className="grid gap-2.5">
              {(tickets ?? []).map((t) => (
                <TicketCard key={t.id} ticket={t} locale={locale} meId={me.userId} />
              ))}
            </div>
          )}
        </section>
        <aside className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)] lg:sticky lg:top-[94px] lg:row-span-2 lg:self-start">
          <h2 className="mb-3 text-base font-black tracking-tight text-navy-950">{L('नया टिकट भेजें', 'Submit a new ticket')}</h2>
          <SupportTicketComposer locale={locale} />
        </aside>

        <div className="grid min-w-0 content-start gap-[18px]">
          <section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <span aria-hidden="true" className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-[15px] bg-navy-100 text-xl">📞</span>
            <div className="min-w-0 flex-1 basis-52">
              <h2 className="text-sm font-black text-navy-900">{L('कॉल सपोर्ट', 'Call support')}</h2>
              <p className="mt-0.5 text-xs text-muted">
                {headPhone
                  ? L('लॉगिन या भुगतान-एक्सेस की तत्काल समस्याओं के लिए अपने संस्थान से संपर्क करें।', 'For urgent login or payment-access issues, contact your institute.')
                  : L('आपका खाता अभी किसी संस्थान से जुड़ा नहीं है, इसलिए कोई कॉल सपोर्ट नंबर उपलब्ध नहीं है।', "Your account isn't linked to an institute yet, so no call support number is available.")}
              </p>
            </div>
            {headPhone ? <a href={`tel:${headPhone}`} className="text-lg font-black text-orange-600 hover:underline">{headPhone}</a> : null}
          </section>

          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <h2 className="mb-4 text-base font-black tracking-tight text-navy-950">{L('अक्सर पूछे जाने वाले प्रश्न', 'Frequently asked questions')}</h2>
            <div className="grid gap-3">
              {faqs.map((f) => (
                <details key={f.q} className="group rounded-md border border-line">
                  <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-[13px] font-extrabold text-navy-900 [&::-webkit-details-marker]:hidden">
                    <span>{f.q}</span>
                    <span className="text-lg text-orange-500 transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="px-4 pb-3.5 text-[13px] text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>
      </div>
    </StudentShell>
  );
}
