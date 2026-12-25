import Link from 'next/link';
import type { PlanAccessView } from '@rajyarank/contracts';
import { planDate, planEndsSoon } from '@/lib/plans';

type Locale = 'hi' | 'en';

/** The way on from anything that waits for a plan. */
export function SeePlans({ locale }: { locale: Locale }) {
  return (
    <Link href={`/${locale}/self-learning/plans`} className="inline-flex min-h-[44px] flex-none items-center justify-center whitespace-nowrap rounded-lg bg-orange-500 px-5 text-sm font-black text-white">
      {locale === 'hi' ? 'प्लान देखें' : 'See plans'}
    </Link>
  );
}

/** Shown in place of a lesson, a test or the tutor when the free days or the
 *  plan have ended. The server decides; this only explains. */
export function PlanPaused({ locale, wasPaid = false, tutor = false, heading: Heading = 'h1' }: { locale: Locale; wasPaid?: boolean; tutor?: boolean; heading?: 'h1' | 'h2' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const still = [
    { href: '/study-plan', label: L('स्टडी प्लान', 'Study plan') },
    { href: '/my-subjects', label: L('मेरे विषय', 'My subjects') },
    { href: '/dashboard', label: L('डैशबोर्ड', 'Dashboard') },
    { href: '/current-affairs', label: L('करेंट अफेयर्स', 'Current affairs') },
  ];
  return (
    <section className="mx-auto max-w-2xl rounded-[18px] border border-line bg-white p-5 sm:p-6">
      <Heading className="text-xl font-black text-navy-950">{wasPaid ? L('आपका प्लान खत्म हो गया है', 'Your plan has ended') : L('आपके मुफ़्त दिन पूरे हो गए हैं', 'Your free days have ended')}</Heading>
      <p className="mb-4 mt-2 text-sm text-ink">{L('पाठ, टेस्ट और RajyaRank AI ट्यूटर रुक गए हैं। आगे पढ़ने के लिए प्लान चुनें। आपका पुराना काम सुरक्षित है।', 'Lessons, tests and RajyaRank AI Tutor are paused. Choose a plan to carry on. Your earlier work is safe.')}</p>
      <SeePlans locale={locale} />
      <nav aria-labelledby="still-open" className="mt-5 border-t border-line pt-4">
        <h2 id="still-open" className="text-sm font-bold text-navy-950">{L('ये अब भी खुले हैं', 'Still open for you')}</h2>
        <ul className="mt-1 flex flex-wrap gap-x-5">
          {still.map((s) => <li key={s.href}><Link href={`/${locale}${s.href}`} className="flex min-h-[44px] items-center text-sm font-bold text-teal-600 hover:underline">{s.label}</Link></li>)}
        </ul>
        <p className="text-sm text-muted">{L('जो कोर्स या टेस्ट आपने अलग से खरीदे हैं, वे भी खुले हैं।', 'Courses and tests you bought separately are open too.')}</p>
      </nav>
      {tutor ? <p className="mt-4 text-xs text-muted">{L('परेशान हैं या किसी से बात करनी है? टेली-मानस को 14416 पर कॉल करें। यह मुफ़्त है और 24 घंटे खुला है।', 'Upset, or need to talk to someone? Call Tele-MANAS on 14416. It’s free and open 24 hours.')}</p> : null}
    </section>
  );
}

/** One line at the top of every student page, only when something ends soon
 *  or has ended. */
export function PlanNotice({ access, locale }: { access: PlanAccessView; locale: Locale }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const end = access.endsAt ? planDate(access.endsAt, locale === 'hi') : '';
  const text = access.state === 'FREE_ENDED' ? L('आपके मुफ़्त दिन पूरे हो गए। पाठ, टेस्ट और ट्यूटर के लिए प्लान चुनें।', 'Your free days have ended. Choose a plan for lessons, tests and the tutor.')
    : access.state === 'ENDED' ? L('आपका प्लान खत्म हो गया। पाठ, टेस्ट और ट्यूटर के लिए प्लान चुनें।', 'Your plan has ended. Choose a plan for lessons, tests and the tutor.')
    : access.state === 'GRACE' ? L(`आपका प्लान खत्म हो गया। पाठ, टेस्ट और ट्यूटर ${end} तक खुले रहेंगे।`, `Your plan has ended. Lessons, tests and the tutor stay open until ${end}.`)
    : !planEndsSoon(access) ? null
    : access.state === 'FREE' ? L(`आपके मुफ़्त दिन ${end} को पूरे होंगे।`, `Your free days end on ${end}.`)
    : L(`आपका प्लान ${end} को खत्म होगा।`, `Your plan ends on ${end}.`);
  if (!text) return null;
  return (
    <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3">
      <p className="min-w-[200px] flex-1 text-sm font-semibold text-navy-900">{text}</p>
      <SeePlans locale={locale} />
    </div>
  );
}
