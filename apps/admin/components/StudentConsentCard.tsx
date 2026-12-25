'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, ConfirmDialog, Field, Toast, formatDate } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import type { StudentConsentView } from '@rajyarank/contracts';
import { CONSENT_LABEL } from '@/lib/consent';

/** Support's view of a student's age and parent consent, with the two things
 *  support can change: withdraw consent, or correct a wrong date of birth. */
export function StudentConsentCard({ studentId, locale }: { studentId: string; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [consent, setConsent] = useState<StudentConsentView | null>(null);
  const [editing, setEditing] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [dob, setDob] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    // Stays hidden if it can't be read: the rest of the page still works.
    apiFetch<StudentConsentView>(`/admin/students/${studentId}/parent-consent`).then(setConsent).catch(() => setConsent(null));
  }, [studentId]);

  async function change(path: string, method: 'POST' | 'PATCH', done: string, body?: object) {
    setBusy(true);
    setError(null);
    try {
      setConsent(await apiFetch<StudentConsentView>(`/admin/students/${studentId}/${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }));
      setToast(done);
      setEditing(false);
    } catch (e) {
      setError((e as ApiError).message ?? L('सहेजा नहीं जा सका।', 'Could not save.'));
    } finally {
      setBusy(false);
      setWithdrawing(false);
    }
  }

  if (!consent) return null;
  const label = CONSENT_LABEL[consent.state];
  return (
    <section className="rounded-lg border border-line bg-white p-5" data-testid="consent-card">
      <h3 className="mb-3 text-sm font-black text-navy-900">{L('उम्र और अभिभावक की सहमति', 'Age and parent consent')}</h3>
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      <dl className="grid gap-1.5 text-xs">
        <div className="flex gap-2"><dt className="w-28 flex-none text-muted">{L('जन्मतिथि', 'Date of birth')}</dt><dd className="font-bold text-ink">{consent.dateOfBirth ? `${formatDate(consent.dateOfBirth)} · ${consent.isMinor ? L('18 से कम', 'under 18') : L('18 या ज़्यादा', '18 or over')}` : L('नहीं पूछी गई', 'Not asked')}</dd></div>
        <div className="flex gap-2"><dt className="w-28 flex-none text-muted">{L('सहमति', 'Consent')}</dt><dd className={`font-bold ${label.tone}`}>{hi ? label.hi : label.en}</dd></div>
      </dl>

      {editing ? (
        <form className="mt-4" noValidate onSubmit={(e) => { e.preventDefault(); void change('date-of-birth', 'PATCH', L('जन्मतिथि बदल दी गई।', 'Date of birth corrected.'), { dateOfBirth: dob, reason }); }}>
          <Field label={L('सही जन्मतिथि', 'Correct date of birth')} name="dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
          <Field label={L('आपने कैसे जाँचा?', 'How did you check it?')} name="reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={L('जैसे: अभिभावक ने स्कूल का प्रमाण दिखाया', 'e.g. Parent showed a school record')} />
          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={!dob || reason.trim().length < 5}>{L('सहेजें', 'Save')}</Button>
            <button type="button" className="rounded-md border border-line px-3 py-2 text-sm font-bold" onClick={() => { setEditing(false); setError(null); }}>{L('रद्द करें', 'Cancel')}</button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => { setDob(consent.dateOfBirth ?? ''); setReason(''); setEditing(true); }} className="rounded-md border border-line px-3 py-1.5 text-xs font-bold text-navy-900 hover:bg-surface-soft">{L('जन्मतिथि ठीक करें', 'Correct date of birth')}</button>
          {consent.state === 'PARENT' || consent.state === 'INSTITUTE' ? (
            <button type="button" disabled={busy} onClick={() => setWithdrawing(true)} className="rounded-md border border-line px-3 py-1.5 text-xs font-bold text-danger hover:bg-orange-100/50">{L('सहमति वापस लें', 'Withdraw consent')}</button>
          ) : null}
        </div>
      )}
      <ConfirmDialog
        open={withdrawing}
        title={L('सहमति वापस लें?', 'Withdraw consent?')}
        message={L('यह तभी करें जब अभिभावक ने कहा हो। RajyaRank AI ट्यूटर इस छात्र के लिए तुरंत रुक जाएगा, और अभिभावक के दोबारा सहमत होने तक रुका रहेगा।', 'Do this when a parent asks. RajyaRank AI Tutor stops for this student at once, until a parent agrees again.')}
        confirmLabel={L('सहमति वापस लें', 'Withdraw consent')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        tone="danger"
        busy={busy}
        onConfirm={() => void change('parent-consent/withdraw', 'POST', L('सहमति वापस ले ली गई।', 'Consent withdrawn.'))}
        onCancel={() => setWithdrawing(false)}
      />
      <Toast message={toast} tone="success" onDismiss={() => setToast(null)} />
    </section>
  );
}
