'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { TutorAllowance, TutorStatusView } from '@rajyarank/contracts';
import { clockTime } from '@/lib/tutor';
import { TutorNextSteps, type TutorHelp } from './TutorOff';

type Locale = 'hi' | 'en';

/** The student's own time zone. India's until the page has loaded, because the
 *  server can't know theirs. */
function useZone(): string {
  const [zone, setZone] = useState('Asia/Kolkata');
  useEffect(() => setZone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'), []);
  return zone;
}

/** "12 of 15 questions left today", when they start again and, with `details`,
 *  what else is left (OL-07). */
export function TutorLeft({ locale, status, details = false }: { locale: Locale; status: TutorStatusView; details?: boolean }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const zone = useZone();
  const { remainingToday: left, dailyCap: cap, limits } = status;
  const count = left === null ? L('आज के लिए असीमित सवाल', 'Unlimited questions today') : L(`आज ${left} / ${cap} सवाल बचे हैं`, `${left} of ${cap} questions left today`);
  if (!limits) return <>{count}</>;

  const { instituteLeft } = limits;
  const time = clockTime(limits.resetsAt, locale, zone);
  const again = left === null && !instituteLeft ? '' : L(` ${time} फिर पूरे मिलेंगे।`, ` They start again at ${time}.`);
  const row = (a: TutorAllowance | undefined, hi: string, en: string) => (a?.cap ? [L(`${hi}: ${a.left} / ${a.cap}`, `${en}: ${a.left} of ${a.cap}`)] : []);
  const more = [
    // The institute's questions don't use the plan's photos or look-ups.
    ...(instituteLeft ? [] : [...row(limits.photos, 'फ़ोटो', 'Photos'), ...row(limits.lookups, 'आधिकारिक साइटों पर खोज', 'Official look-ups')]),
    ...row(limits.syllabuses, 'इस महीने नए सिलेबस', 'New syllabuses this month'),
  ];
  return (
    <>
      <span className="block">
        {instituteLeft
          ? L(`आज आपके अगले ${instituteLeft} सवाल संस्थान की ओर से हैं। उसके बाद आपका अपना प्लान: ${count}।`, `Your institute covers your next ${instituteLeft} question${instituteLeft === 1 ? '' : 's'} today. After that, your own plan: ${count}.`)
          : instituteLeft === 0
            ? L(`संस्थान की ओर से आज के सवाल पूरे हो गए। आपका अपना प्लान: ${count}।`, `Your institute’s questions for today are used. Your own plan: ${count}.`)
            : `${count}${L('।', '.')}`}
        {again}
      </span>
      {details && more.length ? <span className="mt-0.5 block">{L('बचे हैं: ', 'Also left: ')}{more.join(' · ')}</span> : null}
    </>
  );
}

/** Shown once today's questions are used: when they come back, what the student
 *  can still do, and how to get more. */
export function TutorLimitCard({ locale, status, ...help }: TutorHelp & { locale: Locale; status: TutorStatusView }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const zone = useZone();
  const { limits, dailyCap } = status;
  if (!limits) return null;
  const time = clockTime(limits.resetsAt, locale, zone);
  return (
    <section aria-labelledby="tutor-limit" className="my-3 rounded-xl border border-orange-500 bg-orange-50 p-4">
      <h2 id="tutor-limit" className="text-base font-black text-navy-950">{L('आज के सवाल पूरे हो गए', 'You’ve used today’s questions')}</h2>
      <p className="mt-1 text-sm text-ink">
        {limits.instituteLeft === 0 ? L('संस्थान की ओर से और आपके अपने प्लान के, दोनों सवाल पूरे हो गए। ', 'That’s your institute’s questions and your own plan’s. ') : ''}
        {L(`${time} ${dailyCap} नए सवाल मिलेंगे।`, `You get ${dailyCap} new ones at ${time}.`)}
      </p>
      <TutorNextSteps locale={locale} {...help} />
      {limits.morePlans ? (
        <p className="mt-3 text-sm text-ink">
          {limits.parentPays ? L('ज़्यादा सवाल चाहिए? बड़ा प्लान अभिभावक ले सकते हैं।', 'Need more questions? A parent can get you a bigger plan.') : L('ज़्यादा सवाल चाहिए? बड़े प्लान में हर दिन ज़्यादा सवाल मिलते हैं।', 'Need more questions? A bigger plan gives you more every day.')}
          <Link href={`/${locale}/self-learning/plans`} className="mt-2 flex min-h-[44px] items-center justify-center rounded-md border border-line bg-white px-4 font-extrabold text-navy-950 hover:border-orange-500 sm:inline-flex sm:ml-2 sm:mt-0">
            {limits.parentPays ? L('अभिभावक से कहें', 'Ask my parent') : L('प्लान देखें', 'See plans')}
          </Link>
        </p>
      ) : null}
    </section>
  );
}
