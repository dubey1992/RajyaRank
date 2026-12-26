'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Field } from '@rajyarank/ui';
import type { ConsentLink, ParentConsentStatus } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { codeErrorText } from '@/lib/parent-consent';

const CHECK_EVERY_MS = 15_000;
const quiet = 'min-h-[44px] w-full text-sm font-bold text-orange-600 hover:underline disabled:opacity-50';
const second = 'flex min-h-[48px] w-full items-center justify-center rounded-md border border-line bg-white px-4 text-center font-extrabold text-navy-950 hover:border-orange-500 disabled:opacity-50';

/** Ask a parent by email or with a link to share, then wait without being stuck
 *  (OL-08). The page moves on by itself once the parent agrees elsewhere. */
export function AskParentConsent({ locale, initial, onVerified }: { locale: 'hi' | 'en'; initial: ParentConsentStatus; onVerified: () => void | Promise<void> }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [waiting, setWaiting] = useState(initial.waiting ?? null);
  const [asking, setAsking] = useState(!initial.waiting);
  const [email, setEmail] = useState(initial.waiting?.sentTo ?? '');
  const [link, setLink] = useState<ConsentLink | null>(null);
  const [code, setCode] = useState('');
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState<'email' | 'link' | 'code' | null>(null);
  const [note, setNote] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const done = useRef(false);

  const finish = async () => {
    if (done.current) return;
    done.current = true;
    await onVerified();
  };

  useEffect(() => {
    if (!waiting) return;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      apiFetch<ParentConsentStatus>('/student/parent-consent').then((s) => { if (s.confirmed) void finish(); }).catch(() => {});
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, [waiting]);

  async function run(what: 'email' | 'link' | 'code', task: () => Promise<void>) {
    setBusy(what);
    setNote(null);
    try {
      await task();
    } catch (e) {
      setNote({ tone: 'error', text: codeErrorText(e, hi) });
    } finally {
      setBusy(null);
    }
  }

  const sendEmail = (to: string, again = false) =>
    run('email', async () => {
      await apiFetch('/student/parent-consent/request', { method: 'POST', body: JSON.stringify({ parentEmail: to }) });
      setWaiting({ sentTo: to });
      setAsking(false);
      setCode('');
      if (again) setNote({ tone: 'success', text: L('नया ईमेल भेज दिया।', 'We sent a new email.') });
    });
  const makeLink = () =>
    run('link', async () => {
      setLink(await apiFetch<ConsentLink>('/student/parent-consent/link', { method: 'POST', body: '{}' }));
      setWaiting((w) => w ?? { sentTo: null });
    });
  const verify = () =>
    run('code', async () => {
      await apiFetch('/student/parent-consent/verify', { method: 'POST', body: JSON.stringify({ code: code.trim() }) });
      await finish();
    });

  const message = link ? L(`मैं RajyaRank पर पढ़ना चाहता/चाहती हूँ। कृपया यह लिंक खोलकर अपनी सहमति दें: ${link.url}`, `I want to study on RajyaRank. Please open this link and give your consent: ${link.url}`) : '';
  async function copy() {
    try {
      await navigator.clipboard.writeText(link!.url);
      setNote({ tone: 'success', text: L('लिंक कॉपी हो गया।', 'Link copied.') });
    } catch {
      setNote({ tone: 'error', text: L('कॉपी नहीं हुआ। नीचे दिए लिंक को दबाकर रखें और कॉपी करें।', 'That didn’t copy. Press and hold the link below to copy it.') });
    }
  }

  const share = link ? (
    <div className="grid gap-2">
      <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className={second}>{L('WhatsApp पर भेजें', 'Send on WhatsApp')}</a>
      <button type="button" onClick={() => void copy()} className={second}>{L('लिंक कॉपी करें', 'Copy the link')}</button>
      <p className="select-all break-all rounded-md bg-surface-soft p-2 text-xs text-muted">{link.url}</p>
      <p className="text-xs text-muted">{L('लिंक 7 दिन चलेगा। इसे सिर्फ़ अपने अभिभावक को भेजें।', 'The link works for 7 days. Send it only to your parent.')}</p>
    </div>
  ) : (
    <button type="button" disabled={busy !== null} onClick={() => void makeLink()} className={second}>{L('अभिभावक के लिए लिंक बनाएँ', 'Get a link to share')}</button>
  );

  return (
    <div className="text-left">
      {note ? <div className="mb-4"><Alert tone={note.tone}>{note.text}</Alert></div> : null}
      {waiting && !asking ? (
        <section aria-labelledby="waiting-for-parent" className="rounded-xl border border-orange-500 bg-orange-50 p-4">
          <h2 id="waiting-for-parent" className="text-base font-black text-navy-950">{L('अभिभावक का इंतज़ार है', 'Waiting for your parent')}</h2>
          <p className="mt-1 break-words text-sm text-ink">
            {waiting.sentTo
              ? L(`हमने ${waiting.sentTo} पर ईमेल भेजा है। वे उसी से सहमति दे सकते हैं। ईमेल न मिले तो स्पैम फ़ोल्डर देखने को कहें।`, `We emailed ${waiting.sentTo}. They can agree from that email. If they can’t find it, ask them to check the spam folder.`)
              : L('अभिभावक लिंक खोलकर अपने ईमेल पर आए कोड से सहमति दे सकते हैं।', 'Your parent can open the link and agree with a code sent to their own email.')}{' '}
            {L('उनके हाँ कहते ही यह पेज अपने आप खुल जाएगा।', 'This page opens by itself once they agree.')}
          </p>
          <div className="mt-3 grid gap-2">
            {waiting.sentTo ? <Button type="button" loading={busy === 'email'} disabled={busy !== null} onClick={() => void sendEmail(waiting.sentTo!, true)} className="w-full">{L('ईमेल फिर भेजें', 'Resend the email')}</Button> : null}
            {share}
            {waiting.sentTo && !typing ? <button type="button" onClick={() => setTyping(true)} className={quiet}>{L('मेरे पास कोड है', 'I have the code')}</button> : null}
            {waiting.sentTo && typing ? (
              <form noValidate onSubmit={(e) => { e.preventDefault(); void verify(); }} className="rounded-md border border-line bg-white p-3">
                <Field label={L('ईमेल में आया कोड', 'Code from the email')} name="parentCode" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
                <Button type="submit" loading={busy === 'code'} disabled={busy !== null || code.length < 4} className="w-full">{L('पुष्टि करें', 'Confirm')}</Button>
              </form>
            ) : null}
            <button type="button" disabled={busy !== null} onClick={() => { setNote(null); setAsking(true); }} className={quiet}>{waiting.sentTo ? L('दूसरा ईमेल भरें', 'Use a different email') : L('इसके बजाय ईमेल भेजें', 'Send an email instead')}</button>
          </div>
        </section>
      ) : (
        <>
          <form noValidate onSubmit={(e) => { e.preventDefault(); void sendEmail(email.trim().toLowerCase()); }}>
            <Field label={L('माता-पिता का ईमेल', "Parent's email")} name="parentEmail" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="parent@example.com" />
            <Button type="submit" loading={busy === 'email'} disabled={busy !== null || !email.includes('@')} className="w-full">{L('ईमेल भेजें', 'Send the email')}</Button>
          </form>
          <p className="my-3 text-center text-sm text-muted">{L('या', 'or')}</p>
          {share}
          {waiting ? <button type="button" disabled={busy !== null} onClick={() => { setNote(null); setAsking(false); }} className={`${quiet} mt-2`}>{L('वापस जाएँ', 'Go back')}</button> : null}
        </>
      )}
    </div>
  );
}
