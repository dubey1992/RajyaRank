'use client';
import { useEffect, useState } from 'react';
import { Alert, Button } from '@rajyarank/ui';
import type { ParentConsentStatus } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { AskParentConsent } from './AskParentConsent';

const inputCls = 'mb-4 w-full rounded-md border border-line bg-white px-3 py-3 outline-none focus:border-orange-500';

interface Props { locale: 'hi' | 'en'; onVerified: () => void | Promise<void> }

/** Asks for a parent's consent. Used before the placement test, in place of the
 *  tutor, and before a payment link. `parent_link` decides which form. */
export function ParentConsentForm(props: Props) {
  const [status, setStatus] = useState<ParentConsentStatus | 'old' | null>(null);
  useEffect(() => {
    apiFetch<ParentConsentStatus>('/student/parent-consent').then((s) => setStatus(s.canShare ? s : 'old')).catch(() => setStatus('old'));
  }, []);
  if (!status) return <p role="status" className="text-sm text-muted">{props.locale === 'hi' ? 'लोड हो रहा है…' : 'Loading…'}</p>;
  return status === 'old' ? <CodeForm {...props} /> : <AskParentConsent {...props} initial={status} />;
}

/** The parent's code is typed here, on the child's screen. */
function CodeForm({ locale, onVerified }: Props) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [parentPhone, setParentPhone] = useState('');
  const [parentEmail, setParentEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(task: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await task();
    } catch (e) {
      const err = e as ApiError;
      const known: Partial<Record<string, string>> = {
        AUTH_OTP_INVALID: L('कोड सही नहीं है। फिर से जाँचें।', 'That code isn’t right. Check it and try again.'),
        AUTH_OTP_EXPIRED: L('कोड का समय खत्म हो गया। नया कोड भेजें।', 'That code has expired. Send a new one.'),
        AUTH_OTP_TOO_MANY_ATTEMPTS: L('बहुत बार कोशिश हुई। 15 मिनट बाद फिर कोशिश करें।', 'Too many tries. Wait 15 minutes and try again.'),
      };
      setError((err.code && known[err.code]) || err.message);
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    run(async () => {
      const email = parentEmail.trim();
      await apiFetch('/student/parent-consent/request', { method: 'POST', body: JSON.stringify({ parentPhone: parentPhone.trim(), parentEmail: email }) });
      setCode('');
      setSentTo(email);
    });

  const verify = () =>
    run(async () => {
      await apiFetch('/student/parent-consent/verify', { method: 'POST', body: JSON.stringify({ code: code.trim() }) });
      await onVerified();
    });

  return (
    <>
      {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}
      {!sentTo ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-ink">{L('माता-पिता का ईमेल', "Parent's email")}</span>
            <input type="email" autoComplete="off" className={inputCls} value={parentEmail} onChange={(e) => setParentEmail(e.target.value)} placeholder="parent@example.com" required />
          </label>
          <p className="-mt-2 mb-4 text-xs text-muted">{L('कोड इसी ईमेल पर जाएगा। हफ़्ते का पढ़ाई सारांश भी यहीं भेजा जा सकता है।', 'The code goes to this email. We may also send a weekly study summary here.')}</p>
          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-ink">{L('माता-पिता का मोबाइल नंबर', "Parent's mobile number")}</span>
            <input type="tel" inputMode="numeric" autoComplete="off" className={inputCls} value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} placeholder="98XXXXXXXX" required />
          </label>
          <Button type="submit" loading={busy} className="w-full" disabled={parentPhone.trim().length < 10 || !parentEmail.includes('@')}>{L('कोड भेजें', 'Send code')}</Button>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void verify(); }}>
          <p className="mb-4 text-sm text-ink">{L(`हमने ${sentTo} पर कोड भेजा है। यह 30 मिनट तक चलेगा। ईमेल न मिले तो स्पैम फ़ोल्डर देखें।`, `We sent a code to ${sentTo}. It works for 30 minutes. If it isn’t there, check the spam folder.`)}</p>
          <label className="block">
            <span className="mb-1 block text-sm font-extrabold text-ink">{L('ईमेल में आया कोड', 'Code from the email')}</span>
            <input inputMode="numeric" autoComplete="one-time-code" className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} required />
          </label>
          <Button type="submit" loading={busy} className="w-full" disabled={code.trim().length < 4}>{L('पुष्टि करें', 'Confirm')}</Button>
          <button type="button" disabled={busy} className="mt-4 w-full text-sm font-bold text-orange-600" onClick={() => { setError(null); setSentTo(null); }}>{L('ईमेल बदलें या नया कोड भेजें', 'Change the email or send a new code')}</button>
        </form>
      )}
    </>
  );
}
