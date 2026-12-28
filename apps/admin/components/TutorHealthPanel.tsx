'use client';
import { useState } from 'react';
import { Alert, Button } from '@rajyarank/ui';
import { ACCURACY_TARGETS, type AccuracyRunResult, type TutorHealthView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';

const usd = (n: number) => `$${n > 0 && n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
const ACCURACY_ROWS = [
  { key: 'mathsScienceScore' as const, label: 'Maths/science', target: ACCURACY_TARGETS.mathsScience },
  { key: 'examFactScore' as const, label: 'Exam facts', target: ACCURACY_TARGETS.examFact },
  { key: 'syllabusDraftScore' as const, label: 'Syllabus drafts', target: ACCURACY_TARGETS.syllabusDraft },
];

export function TutorHealthPanel({ initial, locale }: { initial: TutorHealthView; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [health, setHealth] = useState(initial);
  const [limit, setLimit] = useState(String(initial.dailyLimitUsd));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [estimate, setEstimate] = useState<AccuracyRunResult | null>(null);
  const [accuracyBusy, setAccuracyBusy] = useState(false);

  async function save() {
    const dailyLimitUsd = Number(limit);
    if (!Number.isInteger(dailyLimitUsd) || dailyLimitUsd < 1 || dailyLimitUsd > 1000) {
      setMessage({ tone: 'error', text: L('1 से 1000 तक की पूरी संख्या लिखें।', 'Enter a whole number from 1 to 1000.') });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      setHealth(await apiFetch<TutorHealthView>('/admin/tutor-health/limit', { method: 'PUT', body: JSON.stringify({ dailyLimitUsd }) }));
      setMessage({ tone: 'success', text: L('सीमा सहेजी गई।', 'Limit saved.') });
    } catch (e) {
      setMessage({ tone: 'error', text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  }

  async function priceAccuracyRun() {
    setAccuracyBusy(true);
    setMessage(null);
    try {
      setEstimate(await apiFetch<AccuracyRunResult>('/admin/tutor-health/accuracy-run', { method: 'POST', body: JSON.stringify({ confirm: false }) }));
    } catch (e) {
      setMessage({ tone: 'error', text: (e as ApiError).message });
    } finally {
      setAccuracyBusy(false);
    }
  }

  async function runAccuracyForReal() {
    setAccuracyBusy(true);
    setMessage(null);
    try {
      const result = await apiFetch<AccuracyRunResult>('/admin/tutor-health/accuracy-run', { method: 'POST', body: JSON.stringify({ confirm: true }) });
      setEstimate(null);
      if (result.run) setHealth((h) => ({ ...h, lastAccuracyRun: result.run }));
      setMessage({ tone: 'success', text: L('टेस्ट सेट चल गया।', 'The test set ran.') });
    } catch (e) {
      setMessage({ tone: 'error', text: (e as ApiError).message });
    } finally {
      setAccuracyBusy(false);
    }
  }

  const { lastCheck, lastAccuracyRun } = health;
  const facts = [
    { label: L('ट्यूटर', 'Tutor'), ok: health.tutorOn, value: health.tutorOn ? L('चालू', 'Switched on') : L('बंद', 'Switched off') },
    { label: L('API key', 'API key'), ok: health.keyPresent, value: health.keyPresent ? L('मौजूद है', 'Present') : L('नहीं है', 'Missing') },
    {
      label: L('पिछली जाँच', 'Last health check'),
      ok: lastCheck?.ok ?? null,
      value: lastCheck ? `${lastCheck.ok ? L('ठीक', 'Working') : `${L('विफल', 'Failed')}${lastCheck.error ? ` (${lastCheck.error})` : ''}`} · ${istDateTime(lastCheck.at)}` : L('अभी तक नहीं हुई', 'Not run yet'),
      note: health.healthCheckOn ? null : L('नियमित जाँच बंद है', 'The regular check is off'),
    },
    {
      label: L('आज का खर्च', 'Spent today'),
      ok: health.guardOn ? health.spentTodayUsd < health.dailyLimitUsd : null,
      value: L(`$${health.dailyLimitUsd} में से ${usd(health.spentTodayUsd)}`, `${usd(health.spentTodayUsd)} of $${health.dailyLimitUsd}`),
      note: health.guardOn ? L('दिन सुबह 6 बजे से गिना जाता है', 'Counted from 6 AM') : L('सीमा लागू नहीं है: स्विच बंद है', 'Limit not applied: its switch is off'),
    },
    {
      // Total since this counter was added, not just today's — a steady
      // climb (rather than it staying flat) is what says the checker is
      // broken, not one day's count on its own (FX-03).
      label: L('बिना जाँचे दिखाए गए सवाल', 'Questions shown unchecked'),
      ok: health.answerCheckMisses === 0 ? true : null,
      value: String(health.answerCheckMisses),
      note: L('कुल मिलाकर, जब जाँचने वाला नहीं चल पाया', 'Total, whenever the checker couldn’t run'),
    },
  ];

  return (
    <section aria-labelledby="tutor-health" className="mb-6 max-w-4xl rounded-lg border border-line bg-white p-5">
      <h2 id="tutor-health" className="text-base font-extrabold text-navy-900">{L('ट्यूटर की स्थिति', 'Tutor health')}</h2>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label} className="rounded-md border border-line p-3">
            <dt className="text-xs text-muted">{f.label}</dt>
            <dd className={`mt-1 text-sm font-bold ${f.ok === false ? 'text-danger' : 'text-navy-900'}`}>{f.value}</dd>
            {f.note ? <dd className="mt-1 text-[11px] text-muted">{f.note}</dd> : null}
          </div>
        ))}
      </dl>
      <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="tutor-daily-limit" className="mb-1 block text-xs font-bold text-navy-900">{L('रोज़ की खर्च सीमा (US डॉलर)', 'Daily spending limit (US dollars)')}</label>
          <input id="tutor-daily-limit" inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} className="w-28 rounded-md border border-line px-3 py-2 text-sm" />
        </div>
        <Button type="submit" variant="outline" loading={busy} className="min-h-[40px] px-4 text-sm">{L('सीमा सहेजें', 'Save limit')}</Button>
        <p className="basis-full text-xs text-muted">
          {L('सीमा पूरी होने पर मुफ़्त छात्रों के लिए ट्यूटर सुबह 6 बजे तक रुकता है। पेड छात्र और संस्थान के क्रेडिट वाले छात्र पूछते रहते हैं। 80% और 100% पर Super Admin को ईमेल जाता है।', 'At the limit, the tutor rests for Free students until 6 AM. Paid students, and students using institute credits, can keep asking. Super Admins get an email at 80% and 100%.')}
        </p>
      </form>
      {message ? <div className="mt-3"><Alert tone={message.tone}>{message.text}</Alert></div> : null}

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-sm font-extrabold text-navy-900">{L('AI सटीकता टेस्ट सेट', 'AI accuracy test set')}</h3>
        {lastAccuracyRun ? (
          <>
            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
              {ACCURACY_ROWS.map((r) => {
                const score = lastAccuracyRun[r.key];
                return (
                  <div key={r.key} className="rounded-md border border-line p-3">
                    <dt className="text-xs text-muted">{r.label}</dt>
                    <dd className={`mt-1 text-sm font-bold ${score < r.target ? 'text-danger' : 'text-navy-900'}`}>{score}% <span className="font-normal text-muted">/ {r.target}%</span></dd>
                  </div>
                );
              })}
            </dl>
            <p className="mt-2 text-[11px] text-muted">{L(`${istDateTime(lastAccuracyRun.runAt)} को ${lastAccuracyRun.casesRun} मामलों पर चला`, `Run on ${lastAccuracyRun.casesRun} cases on ${istDateTime(lastAccuracyRun.runAt)}`)}</p>
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">{L('अभी तक नहीं चला है।', 'Not run yet.')}</p>
        )}
        {estimate && !estimate.ran ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="text-sm text-navy-900">{L(`${estimate.casesTotal} मामलों पर चलाने का अनुमानित खर्च: लगभग ${usd(estimate.estimateUsd)}`, `Estimated cost to run ${estimate.casesTotal} cases: about ${usd(estimate.estimateUsd)}`)}</p>
            <Button type="button" variant="outline" loading={accuracyBusy} onClick={() => void runAccuracyForReal()} className="min-h-[36px] px-3 text-xs">{L('पुष्टि करें और चलाएँ', 'Confirm and run')}</Button>
          </div>
        ) : (
          <Button type="button" variant="outline" loading={accuracyBusy} onClick={() => void priceAccuracyRun()} className="mt-3 min-h-[36px] px-3 text-xs">{L('खर्च का अनुमान देखें', 'See cost estimate')}</Button>
        )}
      </div>
    </section>
  );
}
