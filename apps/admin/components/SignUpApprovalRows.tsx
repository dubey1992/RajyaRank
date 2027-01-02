'use client';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { displayPhone, type SignUpApprovalRow } from '@rajyarank/contracts';
import { Alert, Button, Toast } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';
import type { Locale } from '@/lib/i18n';
import { Nothing } from './OversightParts';
import { callUrl, HOW_LABEL, SIGNED_UP_WITH, waited, whatsAppUrl } from '@/lib/sign-up-approvals';

const contact = 'inline-flex min-h-[46px] items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-extrabold text-navy-900 hover:bg-surface-soft';

export function SignUpApprovalRows({ rows, now, empty, locale }: { rows: SignUpApprovalRow[]; now: string; empty: string; locale: Locale }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const router = useRouter();
  const [, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<SignUpApprovalRow | null>(null);
  const clear = useCallback(() => setDone(null), []);
  const nameOf = (r: SignUpApprovalRow) => r.name || L('नाम नहीं दिया', 'No name yet');

  // Someone may have signed up, or been decided by someone else, meanwhile.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') start(() => router.refresh()); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [router]);

  async function decide(r: SignUpApprovalRow, what: 'approve' | 'reject', note?: string) {
    setBusy(r.userId);
    setError(null);
    try {
      await apiFetch(`/admin/sign-up-approvals/${r.userId}/${what}`, { method: 'POST', body: JSON.stringify(note ? { note } : {}) });
      setDone(what === 'approve' ? L(`${nameOf(r)} को मंज़ूर किया गया।`, `${nameOf(r)} is approved.`) : L(`${nameOf(r)} को अस्वीकार किया गया।`, `${nameOf(r)} is rejected.`));
    } catch (e) {
      const { code, message } = e as Partial<ApiError>;
      setError(
        code === 'CONFLICT' ? L('इस साइन अप पर पहले ही फ़ैसला हो चुका है। सूची अब ताज़ा है।', 'This sign-up was already decided. The list is now up to date.')
          : code === 'NOT_FOUND' ? L('यह खाता अब नहीं है। सूची अब ताज़ा है।', 'This account no longer exists. The list is now up to date.')
            : code === 'MFA_REQUIRED' || code === 'MFA_SETUP_REQUIRED' ? L('इसके लिए दो-चरणीय साइन इन चाहिए। साइन आउट करके फिर से साइन इन करें।', 'This needs two-step sign-in. Sign out and sign in again.')
              : locale === 'en' && code ? message! : L('यह नहीं हो पाया। इंटरनेट देखकर फिर कोशिश करें।', 'That didn’t work. Check your internet and try again.'),
      );
    }
    setRejecting(null);
    setBusy(null);
    start(() => router.refresh());
  }

  return (
    <>
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      {rows.length ? null : <Nothing>{empty}</Nothing>}
      <ul className="grid gap-3">
        {rows.map((r) => (
          <li key={r.userId} className="rounded-lg border border-line bg-white p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="min-w-0 break-words text-base font-black text-navy-900">{nameOf(r)}</h2>
              {r.status === 'WAITING' ? <p className="text-sm font-bold text-ink">{waited(r.requestedAt, now, locale)}</p> : null}
            </div>
            <dl className="mt-1 grid gap-0.5 text-sm text-ink [&_dd]:min-w-0 [&_dd]:break-words [&_dt]:text-muted [&_div]:flex [&_div]:gap-1.5">
              <div><dt>{L('मोबाइल:', 'Mobile:')}</dt><dd>{r.phone ? displayPhone(r.phone) : L('अभी नंबर नहीं दिया', 'No number yet')}</dd></div>
              <div><dt>{r.signedUpWith === 'PARENT_EMAIL' ? L('माता-पिता का ईमेल:', 'Parent’s email:') : L('ईमेल:', 'Email:')}</dt><dd>{r.email ?? '—'}</dd></div>
              <div><dt>{L('साइन अप:', 'Signed up with:')}</dt><dd>{SIGNED_UP_WITH[r.signedUpWith][locale]}</dd></div>
              {r.instituteName ? <div><dt>{L('संस्थान:', 'Institute:')}</dt><dd>{r.instituteName}</dd></div> : null}
              <div><dt>{L('साइन अप का समय:', 'Signed up on:')}</dt><dd>{istDateTime(r.requestedAt)}</dd></div>
              {r.status === 'APPROVED' && r.how ? <div><dt>{L('कैसे:', 'How:')}</dt><dd>{HOW_LABEL[r.how][locale]}</dd></div> : null}
              {r.decidedAt && r.how !== 'INSTITUTE_LINK' ? <div><dt>{r.status === 'REJECTED' ? L('अस्वीकार:', 'Rejected:') : L('मंज़ूर:', 'Approved:')}</dt><dd>{[istDateTime(r.decidedAt), r.decidedByName].filter(Boolean).join(' · ')}</dd></div> : null}
              {r.note ? <div><dt>{L('नोट:', 'Note:')}</dt><dd className="whitespace-pre-wrap">{r.note}</dd></div> : null}
            </dl>
            <div className="mt-3 grid grid-cols-2 gap-2 empty:hidden sm:flex">
              {r.phone ? (
                <>
                  <a href={callUrl(r.phone)} className={contact}>{L('कॉल करें', 'Call')}</a>
                  <a href={whatsAppUrl(r.phone, r.name, locale)} target="_blank" rel="noopener noreferrer" className={contact}>WhatsApp</a>
                </>
              ) : null}
              {r.status !== 'APPROVED' ? <Button variant="secondary" className="text-sm" loading={busy === r.userId && !rejecting} disabled={!!busy} onClick={() => void decide(r, 'approve')}>{L('मंज़ूर करें', 'Approve')}</Button> : null}
              {r.status === 'WAITING' ? <Button variant="outline" className="text-sm !text-danger" disabled={!!busy} onClick={() => setRejecting(r)}>{L('अस्वीकार करें', 'Reject')}</Button> : null}
            </div>
          </li>
        ))}
      </ul>
      {rejecting ? <RejectDialog name={nameOf(rejecting)} locale={locale} busy={!!busy} onClose={() => setRejecting(null)} onReject={(note) => void decide(rejecting, 'reject', note)} /> : null}
      <Toast message={done} onDismiss={clear} />
    </>
  );
}

function RejectDialog({ name, locale, busy, onClose, onReject }: { name: string; locale: Locale; busy: boolean; onClose: () => void; onReject: (note?: string) => void }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const ref = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState('');
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} aria-labelledby="reject-title" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg bg-white p-5 shadow-xl backdrop:bg-navy-950/50">
      <form onSubmit={(e) => { e.preventDefault(); onReject(note.trim() || undefined); }}>
        <h2 id="reject-title" className="break-words text-lg font-black text-navy-900">{L(`${name} को अस्वीकार करें?`, `Reject ${name}?`)}</h2>
        <p className="mt-2 text-sm text-ink">{L('छात्र RajyaRank इस्तेमाल नहीं कर पाएगा। आप बाद में मंज़ूर कर सकते हैं।', 'The student won’t be able to use RajyaRank. You can approve them later.')}</p>
        <label className="mt-3 block text-sm font-bold text-navy-900">
          {L('नोट (ज़रूरी नहीं, सिर्फ़ Super Admin देखेंगे)', 'Note (optional, only Super Admins see it)')}
          <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-md border border-line px-3 py-2 text-base font-normal text-ink outline-none focus:border-orange-500" />
        </label>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="text-sm" disabled={busy} onClick={onClose}>{L('रद्द करें', 'Cancel')}</Button>
          <Button type="submit" variant="danger" className="text-sm" loading={busy}>{L('अस्वीकार करें', 'Reject')}</Button>
        </div>
      </form>
    </dialog>
  );
}
