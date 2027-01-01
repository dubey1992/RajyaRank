'use client';
import { useState, type FormEvent } from 'react';
import { AI_CREDIT_LIMIT_MAX, AI_CREDIT_ROLE_LABELS, type AiCreditLimitsView, type AiCreditsOff } from '@rajyarank/contracts';
import { Alert, Button } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';

type Locale = 'hi' | 'en';
const INPUT = 'rounded-md border border-line bg-white px-3 py-1.5 text-sm text-ink outline-none focus:border-orange-500';

/** Switches the institute's AI credits off for one person, with a reason, and
 *  back on. Used here and in a person's activity history. */
export function AiPersonSwitch({ userId, name, off, locale, onChange }: { userId: string; name: string; off: AiCreditsOff | null; locale: Locale; onChange: (off: AiCreditsOff | null) => void }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(on: boolean) {
    setBusy(true);
    setError(null);
    try {
      const done = await apiFetch<{ off: AiCreditsOff | null }>(`/academic/ai-credits/limits/people/${userId}/${on ? 'on' : 'off'}`, { method: 'POST', body: JSON.stringify(on ? {} : { reason }) });
      onChange(done.off);
      setAsking(false);
      setReason('');
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 5) return setError(L('कारण लिखें (कम से कम 5 अक्षर)।', 'Write a reason of at least 5 characters.'));
    void send(false);
  }
  const button = 'rounded-md border border-line bg-white px-3 py-1.5 text-xs font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-50';

  return (
    <div className="grid gap-2 text-sm">
      {off ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-danger"><b>{L('क्रेडिट बंद', 'Credits off')}</b> · {istDateTime(off.since)} · {off.reason}</p>
          <button type="button" className={button} disabled={busy} aria-label={L(`${name} के लिए फिर चालू करें`, `Switch back on for ${name}`)} onClick={() => void send(true)}>{L('फिर चालू करें', 'Switch back on')}</button>
        </div>
      ) : asking ? (
        <form onSubmit={submit} noValidate className="grid gap-2">
          <label className="grid gap-1 text-xs font-bold text-muted">
            {L('कारण (सिर्फ़ संस्थान प्रमुख को दिखेगा)', 'Reason (only Academic Heads see it)')}
            <input maxLength={300} value={reason} onChange={(e) => { setReason(e.target.value); setError(null); }} className={INPUT} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} className="text-xs">{L('क्रेडिट बंद करें', 'Switch credits off')}</Button>
            <button type="button" className={button} onClick={() => { setAsking(false); setError(null); }}>{L('रहने दें', 'Cancel')}</button>
          </div>
        </form>
      ) : (
        <div><button type="button" className={button} aria-label={L(`${name} के लिए क्रेडिट बंद करें`, `Switch credits off for ${name}`)} onClick={() => setAsking(true)}>{L('बंद करें', 'Switch off')}</button></div>
      )}
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}

function LimitForm({ path, name, limit, locale, onSaved }: { path: string; name: string; limit: number | null; locale: Locale; onSaved: (limit: number | null) => void }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [value, setValue] = useState(limit?.toString() ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const next = value.trim() ? Number(value) : null;
    if (next !== null && !(Number.isInteger(next) && next >= 1 && next <= AI_CREDIT_LIMIT_MAX)) {
      return setNote({ tone: 'error', text: L('1 से 1,00,000 तक की संख्या लिखें, या खाली छोड़ें।', 'Enter 1 to 1,00,000, or leave it empty.') });
    }
    setBusy(true);
    setNote(null);
    try {
      await apiFetch(path, { method: 'PUT', body: JSON.stringify({ monthlyLimit: next }) });
      onSaved(next);
      setNote({ tone: 'success', text: L('सेव हो गया।', 'Saved.') });
    } catch (err) {
      setNote({ tone: 'error', text: (err as ApiError).message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} noValidate className="grid gap-1">
      <div className="flex gap-2">
        <input inputMode="numeric" value={value} onChange={(e) => { setValue(e.target.value); setNote(null); }} placeholder={L('कोई सीमा नहीं', 'No limit')} aria-label={L(`${name} की मासिक सीमा`, `Monthly limit for ${name}`)} className={`${INPUT} w-28`} />
        <button type="submit" disabled={busy || value.trim() === (limit?.toString() ?? '')} aria-label={L(`${name} की सीमा सहेजें`, `Save the limit for ${name}`)} className="rounded-md border border-line px-3 py-1.5 text-xs font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-50">{L('सहेजें', 'Save')}</button>
      </div>
      {note ? <p role="status" className={`text-xs ${note.tone === 'error' ? 'text-danger' : 'text-muted'}`}>{note.text}</p> : null}
    </form>
  );
}

/** Monthly limits for staff and batches, and credits switched off for one
 *  person (CL-03). */
export function AiCreditLimits({ initial, myId, locale }: { initial: AiCreditLimitsView; myId: string; locale: Locale }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [{ people, batches }, setView] = useState(initial);
  const change = (userId: string, data: Partial<AiCreditLimitsView['people'][number]>) => setView((v) => ({ ...v, people: v.people.map((p) => (p.userId === userId ? { ...p, ...data } : p)) }));
  const used = (n: number, limit: number | null) => (
    <p className={`text-xs ${limit !== null && n >= limit ? 'font-bold text-danger' : 'text-muted'}`}>
      {L('इस महीने के क्रेडिट: ', 'Credits this month: ')}{n.toLocaleString('en-IN')}
      {limit !== null && n >= limit ? L(' · सीमा पूरी', ' · limit reached') : ''}
    </p>
  );
  const row = 'grid gap-2 border-t border-line py-3 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center md:gap-6';

  return (
    <section id="limits" aria-labelledby="limits-title" className="mt-4 rounded-lg border border-line bg-white p-5">
      <h2 id="limits-title" className="text-sm font-bold text-navy-900">{L('हर व्यक्ति और बैच की सीमा', 'Limits per person and batch')}</h2>
      <p className="mt-1 text-xs text-muted">
        {L(
          'मासिक सीमा हर महीने की 1 तारीख़ से फिर शुरू होती है। सीमा पूरी होने या क्रेडिट बंद होने पर स्टाफ़ AI सहायक से नहीं पूछ सकता, और छात्र अपने निजी प्लान से पूछते हैं।',
          'Monthly limits start again on the 1st. Once a limit is reached or credits are off, staff can’t ask the AI assistant, and students ask from their own plan.',
        )}
      </p>
      <h3 className="mt-4 text-xs font-bold text-muted">{L('लोग: पूरा स्टाफ़, और इस महीने सबसे ज़्यादा इस्तेमाल करने वाले 10 छात्र', 'People: all staff, and the 10 students who used the most this month')}</h3>
      <ul className="mt-2">
        {people.map((p) => {
          const name = p.name ?? L('बिना नाम', 'No name');
          return (
            <li key={p.userId} className={row}>
              <div>
                <p className="text-sm font-bold text-navy-900">{name} <span className="text-xs font-normal text-muted">{AI_CREDIT_ROLE_LABELS[p.role][locale]}</span></p>
                {used(p.used, p.monthlyLimit)}
              </div>
              {p.role === 'STUDENT' ? <span /> : <LimitForm path={`/academic/ai-credits/limits/staff/${p.userId}`} name={name} limit={p.monthlyLimit} locale={locale} onSaved={(monthlyLimit) => change(p.userId, { monthlyLimit })} />}
              {p.userId === myId ? <span /> : <AiPersonSwitch userId={p.userId} name={name} off={p.off} locale={locale} onChange={(off) => change(p.userId, { off })} />}
            </li>
          );
        })}
      </ul>
      <h3 className="mt-4 text-xs font-bold text-muted">{L('बैच: छात्रों के ट्यूटर के सवालों की सीमा', 'Batches: a limit for the students’ tutor questions')}</h3>
      {batches.length ? (
        <ul className="mt-2">
          {batches.map((b) => {
            const name = (hi ? b.nameHi : b.nameEn) || b.nameEn || b.nameHi;
            return (
              <li key={b.batchId} className={row}>
                <div>
                  <p className="text-sm font-bold text-navy-900">{name}</p>
                  {used(b.used, b.monthlyLimit)}
                </div>
                <LimitForm path={`/academic/ai-credits/limits/batches/${b.batchId}`} name={name} limit={b.monthlyLimit} locale={locale} onSaved={(monthlyLimit) => setView((v) => ({ ...v, batches: v.batches.map((x) => (x.batchId === b.batchId ? { ...x, monthlyLimit } : x)) }))} />
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-2 text-xs text-muted">{L('अभी कोई बैच नहीं है।', 'No batches yet.')}</p>}
    </section>
  );
}
