'use client';
import { useState } from 'react';
import { Alert, Button } from '@rajyarank/ui';
import type { TutorHealthView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';

const usd = (n: number) => `$${n > 0 && n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;

export function TutorHealthPanel({ initial, locale }: { initial: TutorHealthView; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [health, setHealth] = useState(initial);
  const [limit, setLimit] = useState(String(initial.dailyLimitUsd));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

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

  const { lastCheck } = health;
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
    </section>
  );
}
