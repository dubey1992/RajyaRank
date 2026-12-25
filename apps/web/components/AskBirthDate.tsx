'use client';
import { useState } from 'react';
import { Alert, Button, Field } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { isUnder18, stopTracking } from '@/lib/analytics';

/** Shown in place of the tutor to a student who never gave a date of birth,
 *  so a child isn't taken for an adult. Asked once. */
export function AskBirthDate({ locale }: { locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [dob, setDob] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  async function submit() {
    setFailed(null);
    const bad = !dob || dob > today || dob < '1920-01-01';
    setError(bad ? L('सही जन्मतिथि भरें।', 'Enter the correct date of birth.') : null);
    if (bad) return;
    setBusy(true);
    try {
      await apiFetch('/student/start', { method: 'POST', body: JSON.stringify({ path: 'doubt', dateOfBirth: dob, locale }) });
      if (isUnder18(dob)) stopTracking();
      window.location.reload();
    } catch (e) {
      setFailed((e as ApiError).message);
      setBusy(false);
    }
  }

  return (
    <form noValidate className="mx-auto max-w-md" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h1 className="mb-1 text-2xl font-black text-navy-950">{L('आपकी जन्मतिथि क्या है?', 'When were you born?')}</h1>
      <p className="mb-6 text-sm text-muted">{L('ट्यूटर खोलने से पहले बस एक बार पूछ रहे हैं। 18 साल से कम उम्र हो तो माता-पिता की सहमति चाहिए।', 'We ask once, before the tutor opens. Under 18, a parent agrees first.')}</p>
      {failed ? <div className="mb-4"><Alert tone="error">{failed}</Alert></div> : null}
      <Field label={L('जन्मतिथि', 'Date of birth')} name="dateOfBirth" type="date" min="1920-01-01" max={today} value={dob} error={error ?? undefined} onChange={(e) => setDob(e.target.value)} />
      <Button type="submit" loading={busy} className="w-full">{L('ट्यूटर खोलें', 'Open the tutor')}</Button>
      <p className="mt-6 rounded-md bg-orange-50 p-3 text-xs text-ink">
        {L('परेशान हैं या किसी से बात करनी है? टेली-मानस को 14416 पर कॉल करें। यह मुफ़्त है और 24 घंटे खुला है।', 'Upset, or need to talk to someone? Call Tele-MANAS on 14416. It’s free and open 24 hours.')}
      </p>
    </form>
  );
}
