'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Button } from '@rajyarank/ui';
import { MAX_PLAN_DAYS, MAX_PLAN_MINUTES, type BuiltPlanPreview } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { saveErrorText } from '@/lib/save-error';
import { cardClass, dayText } from './SyllabusCard';

const CHOICES = [30, 60, 90, 120, 180, 240, 300, 360, 480];
const WEEKS_SHOWN = 4;
const dayFromNow = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

/** The plan the tutor offers (OL-12). The student's own plan stays until they
 *  press "Use this plan". */
export function PlanCard({ locale, until: firstUntil, minutesPerDay, saves }: { locale: 'hi' | 'en'; until: string; minutesPerDay: number; /** Changes when topics are saved. */ saves: number }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [until, setUntil] = useState(firstUntil);
  const [minutes, setMinutes] = useState(minutesPerDay);
  const [plan, setPlan] = useState<BuiltPlanPreview | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let stale = false;
    setError(null);
    apiFetch<BuiltPlanPreview>('/student/study-plan/built/preview', { method: 'POST', body: JSON.stringify({ until, minutesPerDay: minutes }) })
      .then((p) => { if (!stale) setPlan(p); })
      .catch(() => { if (!stale) { setPlan(null); setError(locale === 'hi' ? 'प्लान नहीं खुला। अपना इंटरनेट जाँचें।' : 'The plan didn’t open. Check your internet.'); } });
    return () => { stale = true; };
  }, [until, minutes, saves, tries, locale]);

  const time = (m: number) => {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    // Short, so "1 hr 30 min" fits the box on a phone.
    if (h && rest) return L(`${h} घं ${rest} मि`, `${h} hr ${rest} min`);
    return h ? L(`${h} ${h === 1 ? 'घंटा' : 'घंटे'}`, `${h} hour${h === 1 ? '' : 's'}`) : L(`${rest} मिनट`, `${rest} min`);
  };

  async function use() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/student/study-plan/built', { method: 'POST', body: JSON.stringify({ until, minutesPerDay: minutes }) });
      setUsed(true);
    } catch (e) {
      setError(saveErrorText(e, hi));
    } finally {
      setBusy(false);
    }
  }

  const link = 'inline-flex min-h-[44px] items-center text-sm font-bold text-orange-600 hover:underline';
  if (used) {
    return (
      <div className={cardClass}>
        <p className="text-sm font-bold text-success">{L(`आपका स्टडी प्लान ${dayText(until, true)} तक तैयार है।`, `Your study plan is set up to ${dayText(until, false)}.`)}</p>
        <Link href={`/${locale}/study-plan`} className={link}>{L('आज का प्लान देखें', 'See today’s plan')}</Link>
      </div>
    );
  }

  const field = 'mt-1 min-h-[44px] w-full rounded-md border border-line bg-white px-2 text-sm text-navy-900';
  const needed = plan ? Math.min(MAX_PLAN_MINUTES, plan.neededMinutesPerDay) : 0;
  return (
    <section aria-label={L('स्टडी प्लान', 'Study plan')} className={cardClass}>
      <h3 className="text-base font-black text-navy-950">{L(`${dayText(until, true)} तक का स्टडी प्लान`, `Study plan to ${dayText(until, false)}`)}</h3>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <label className="text-xs font-bold">
          {L('रोज़ का समय', 'Time a day')}
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className={field}>
            {[...new Set([...CHOICES, minutes])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{time(m)}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold">
          {L('आख़िरी दिन', 'Last day')}
          <input type="date" value={until} min={dayFromNow(1)} max={dayFromNow(MAX_PLAN_DAYS - 1)} onChange={(e) => { if (e.target.value && e.target.validity.valid) setUntil(e.target.value); }} className={field} />
        </label>
      </div>

      {error ? (
        <div className="mt-3">
          <Alert tone="error">{error}</Alert>
          {plan ? null : <button type="button" onClick={() => setTries((n) => n + 1)} className={link}>{L('फिर कोशिश करें', 'Try again')}</button>}
        </div>
      ) : null}
      {!plan ? (error ? null : <p className="mt-3 text-sm text-muted">{L('प्लान खुल रहा है…', 'Opening the plan…')}</p>) : !plan.toLearn ? (
        <p className="mt-3 text-sm">{L('पहले सिलेबस को "मेरे विषय" में सेव करें। प्लान यहीं दिख जाएगा।', 'Save the syllabus to My subjects first. The plan will then appear here.')}</p>
      ) : (
        <>
          <p className="mt-3 text-sm">
            {plan.leftOut
              ? L(`${plan.toLearn} में से ${plan.toLearn - plan.leftOut} टॉपिक ही समय पर पूरे होंगे।`, `Only ${plan.toLearn - plan.leftOut} of ${plan.toLearn} topics fit in this time.`)
              : L(`${plan.toLearn} टॉपिक${plan.learntBy ? `, ${dayText(plan.learntBy, true)} तक पूरे` : ''}। उसके बाद दोहराई।`, `${plan.toLearn} topic${plan.toLearn === 1 ? '' : 's'}${plan.learntBy ? `, all studied by ${dayText(plan.learntBy, false)}` : ''}. Then revision.`)}
          </p>
          {plan.leftOut && needed > minutes ? (
            <button type="button" onClick={() => setMinutes(needed)} className={link}>{L(`सब पूरा करने के लिए रोज़ ${time(needed)} रखें`, `Study ${time(needed)} a day to fit them all`)}</button>
          ) : null}
          <ol className="mt-2 divide-y divide-line border-y border-line">
            {(all ? plan.weeks : plan.weeks.slice(0, WEEKS_SHOWN)).map((w) => (
              <li key={w.from} className="py-2 text-sm">
                <p className="font-bold">{L(`${dayText(w.from, true)} से`, `From ${dayText(w.from, false)}`)}</p>
                {w.subjects.length ? <p className="break-words text-xs">{w.subjects.slice(0, 4).join(', ')}{w.subjects.length > 4 ? L(` और ${w.subjects.length - 4}`, ` and ${w.subjects.length - 4} more`) : ''}</p> : null}
                <p className="text-xs text-muted">
                  {[
                    w.topics ? L(`${w.topics} नए`, `${w.topics} to learn`) : '',
                    w.revisions ? L(`${w.revisions} दोहराने के लिए`, `${w.revisions} to revise`) : '',
                    w.tests ? L(`${w.tests} टेस्ट`, `${w.tests} test${w.tests === 1 ? '' : 's'}`) : '',
                  ].filter(Boolean).join(' · ')}
                </p>
              </li>
            ))}
          </ol>
          {plan.weeks.length > WEEKS_SHOWN ? <button type="button" onClick={() => setAll(!all)} className={link}>{all ? L('कम दिखाएँ', 'Show fewer weeks') : L(`सभी ${plan.weeks.length} हफ़्ते दिखाएँ`, `Show all ${plan.weeks.length} weeks`)}</button> : null}
          <div className="mt-2"><Button type="button" loading={busy} onClick={() => void use()}>{L('यह प्लान इस्तेमाल करें', 'Use this plan')}</Button></div>
          <p className="mt-2 text-xs text-muted">{L('यह आपके अभी के स्टडी प्लान की जगह लेगा।', 'It replaces the study plan you have now.')}</p>
        </>
      )}
    </section>
  );
}
