'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Alert, Button, ConfirmDialog, Logo } from '@rajyarank/ui';
import { normalisePhone, phoneError, SUPPORT_PHONE, SUPPORT_PHONE_TEXT, supportWhatsAppUrl, typedPhone, type MeResponse, type MyApproval } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { phoneErrorText } from '@/lib/phone-text';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { LogoutButton } from '@/components/LogoutButton';
import { PhoneField } from '@/components/site/form';

const CHECK_EVERY_MS = 30_000;
const BIG_BUTTON = 'flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl px-4 text-center text-base font-extrabold transition focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-site-sky-ink';
const QUIET_LINK = 'inline-flex min-h-[44px] items-center px-2 text-sm font-bold';

export function WaitingClient({ locale, name, approval }: { locale: 'hi' | 'en'; name: string | null; approval: MyApproval }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [status, setStatus] = useState(approval.status);
  const [checking, setChecking] = useState(false);
  const [answer, setAnswer] = useState<'waiting' | 'failed' | null>(null);
  const leaving = useRef(false);
  const rejected = status === 'REJECTED';

  /** True when the server answered. Goes in by itself once it says yes. */
  const check = useCallback(async (): Promise<boolean> => {
    if (leaving.current) return true;
    try {
      const me = await apiFetch<MeResponse>('/auth/me');
      if (me.approval) setStatus(me.approval.status);
      else {
        leaving.current = true;
        // A full page load: the browser may still hold the redirect to here.
        window.location.assign(`/${locale}/dashboard`);
      }
      return true;
    } catch (e) {
      if ((e as Partial<ApiError>).code !== 'AUTH_INVALID_CREDENTIALS') return false; // signed out
      leaving.current = true;
      window.location.assign(`/${locale}/login`);
      return true;
    }
  }, [locale]);

  useEffect(() => {
    const timer = setInterval(() => void check(), CHECK_EVERY_MS);
    // A phone stops timers while another app is open, such as the call itself.
    const onReturn = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [check]);

  async function checkAgain() {
    setChecking(true);
    setAnswer(null);
    const answered = await check();
    setChecking(false);
    if (!leaving.current) setAnswer(answered ? 'waiting' : 'failed');
  }

  const message = L(
    `नमस्ते RajyaRank! मैंने RajyaRank पर खाता बनाया है।${name ? ` मेरा नाम ${name} है।` : ''}`,
    `Hello RajyaRank! I have made an account on RajyaRank.${name ? ` My name is ${name}.` : ''}`,
  );

  return (
    <div className="flex min-h-screen flex-col bg-site-mist">
      <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-site-rule bg-white/95 px-5 backdrop-blur-xl sm:px-7">
        <Link href={`/${locale}`} aria-label={L('RajyaRank, होमपेज पर जाएँ', 'RajyaRank, go to homepage')} className="inline-flex min-h-[44px] items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
          <Logo size={40} />
        </Link>
        <LanguageSwitch locale={locale} />
      </header>

      <main id="main" className="mx-auto flex w-full max-w-[520px] flex-1 flex-col gap-4 px-4 py-6 sm:py-10">
        <section className="rounded-panel border border-site-rule bg-white p-6 shadow-card sm:p-7">
          {name ? <p className="break-words text-base font-bold text-site-body">{L(`नमस्ते, ${name}`, `Hello, ${name}`)}</p> : null}
          <h1 className="font-display mt-1 text-[26px] font-black leading-[1.25] text-site-ink">
            {rejected ? L('आपका खाता अभी चालू नहीं हुआ है', 'Your account hasn’t been opened') : L('आपका खाता अप्रूवल में है', 'Your account is waiting for approval')}
          </h1>
          {rejected ? null : (
            <p className="mt-3 text-base leading-[1.6] text-site-body">
              {L('हम आपसे बात करके खाता चालू करेंगे और बताएँगे कि आगे क्या करना है।', 'We’ll talk to you, open your account and show you what to do next.')}
            </p>
          )}

          <div className="mt-6 grid gap-3">
            <a href={`tel:${SUPPORT_PHONE}`} className={`${BIG_BUTTON} bg-site-saffron text-site-ink hover:bg-site-saffron-deep hover:text-white`}>
              <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-none">
                <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
              </svg>
              {L(`कॉल करें ${SUPPORT_PHONE_TEXT}`, `Call ${SUPPORT_PHONE_TEXT}`)}
            </a>
            {/* Dark text: white on WhatsApp green is too faint to read. */}
            <a href={supportWhatsAppUrl(message)} target="_blank" rel="noopener noreferrer" className={`${BIG_BUTTON} bg-[#25D366] text-site-ink hover:bg-[#20bd5a]`}>
              {L('WhatsApp पर लिखें', 'Write on WhatsApp')}
            </a>
          </div>
        </section>

        {rejected ? null : (
          <>
            <NumberBox hi={hi} saved={approval.contactPhone} />
            <div>
              <Button type="button" variant="outline" loading={checking} onClick={() => void checkAgain()} className="w-full">{L('फिर से देखें', 'Check again')}</Button>
              <p role="status" className="mt-2 min-h-[24px] text-center text-sm text-site-body">
                {answer === 'waiting' ? L('अभी अप्रूवल बाकी है।', 'Still waiting for approval.') : null}
                {answer === 'failed' ? L('अभी देख नहीं पाए। अपना इंटरनेट जाँचें और फिर कोशिश करें।', 'We couldn’t check. Look at your internet connection and try again.') : null}
              </p>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-center gap-x-4">
          <LogoutButton locale={locale} label={L('साइन आउट', 'Sign out')} className={`${QUIET_LINK} text-site-ink hover:underline disabled:opacity-60`} />
          <DeleteAccount hi={hi} />
        </div>
      </main>
    </div>
  );
}

/** The number to call. It is only for calling: it never becomes a way to sign in. */
function NumberBox({ hi, saved: savedBefore }: { hi: boolean; saved: string | null }) {
  const L = (h: string, e: string) => (hi ? h : e);
  const [value, setValue] = useState(() => typedPhone('91', savedBefore ?? ''));
  const [saved, setSaved] = useState(savedBefore);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const number = normalisePhone(value.phone.startsWith('+') ? value.phone : `+${value.dial}${value.phone}`);
  const isSaved = !!number && number === saved;

  async function save() {
    if (!number) return setError(phoneErrorText(phoneError(value.dial, value.phone) ?? 'phoneInvalid', value.dial, value.phone, hi));
    setError(undefined);
    setBusy(true);
    try {
      const { approval } = await apiFetch<{ approval: MyApproval | null }>('/auth/me/approval-contact', { method: 'PUT', body: JSON.stringify({ phone: number }) });
      // Null when the account was opened meanwhile; the next check goes in.
      setSaved(approval?.contactPhone ?? number);
    } catch {
      setError(L('नंबर सेव नहीं हुआ। एक मिनट बाद फिर कोशिश करें।', 'The number wasn’t saved. Try again in a minute.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="rounded-panel border border-site-rule bg-white p-6 shadow-card sm:p-7">
      <h2 className="mb-4 text-lg font-extrabold leading-snug text-site-ink">{L('अपना मोबाइल नंबर दें, हम कॉल करेंगे', 'Leave your mobile number and we’ll call you')}</h2>
      <PhoneField id="call-me" hi={hi} dial={value.dial} phone={value.phone} error={error} onChange={(v) => { setError(undefined); setValue((old) => ({ ...old, ...v })); }} />
      <div role="status" className="mt-4">
        {isSaved ? <p className="rounded-xl bg-site-mint px-3.5 py-3 text-sm font-bold text-site-mint-ink">✓ {L('नंबर सेव है। हम इसी पर कॉल करेंगे।', 'Number saved. We’ll call you on it.')}</p> : null}
      </div>
      {isSaved ? null : <Button type="submit" loading={busy} className="w-full bg-site-ink text-white hover:bg-site-raised">{L('नंबर सेव करें', 'Save number')}</Button>}
    </form>
  );
}

/** Asks for deletion, nothing else: our team deletes the account. */
function DeleteAccount({ hi }: { hi: boolean }) {
  const L = (h: string, e: string) => (hi ? h : e);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'done' | 'failed' | null>(null);

  async function ask() {
    setBusy(true);
    const ok = await apiFetch('/student/account-deletion-request', { method: 'POST' }).then(() => true, () => false);
    setResult(ok ? 'done' : 'failed');
    setBusy(false);
    setOpen(false);
  }

  return (
    <>
      {result === 'done' ? null : (
        <button type="button" onClick={() => setOpen(true)} className={`${QUIET_LINK} text-site-body hover:underline`}>{L('मेरा खाता हटाएँ', 'Delete my account')}</button>
      )}
      {result ? (
        <div className="mt-2 w-full">
          <Alert tone={result === 'done' ? 'success' : 'error'}>
            {result === 'done'
              ? L('अनुरोध मिल गया। हम इसे कुछ कार्य दिवसों में पूरा करेंगे।', 'Request received. We’ll process it within a few business days.')
              : L('अनुरोध नहीं भेजा जा सका। फिर कोशिश करें।', 'The request wasn’t sent. Please try again.')}
          </Alert>
        </div>
      ) : null}
      <ConfirmDialog
        open={open}
        title={L('खाता हटाएँ?', 'Delete your account?')}
        message={L('आपका नाम, ईमेल और फ़ोन नंबर हमेशा के लिए हटा दिए जाएँगे। इसे वापस नहीं किया जा सकता। हम अनुरोध को कुछ कार्य दिवसों में पूरा करेंगे।', 'Your name, email and phone number will be removed for good. This can’t be undone. We’ll process the request within a few business days.')}
        confirmLabel={L('मेरा खाता हटाएँ', 'Delete my account')}
        cancelLabel={L('रद्द करें', 'Cancel')}
        tone="danger"
        busy={busy}
        onConfirm={() => void ask()}
        onCancel={() => setOpen(false)}
      />
    </>
  );
}
