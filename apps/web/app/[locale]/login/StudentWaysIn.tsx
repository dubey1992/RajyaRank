'use client';
import { useEffect, useState } from 'react';
import { Alert, Button, Field } from '@rajyarank/ui';
import { displayPhone, normalisePhone, PHONE_COUNTRIES, typedPhone, type EmailCodeResult, type SignInMethods } from '@rajyarank/contracts';
import { apiFetch, API_BASE, type ApiError } from '@/lib/api';
import { getReferralCode } from '@/lib/referral';

export type WayIn = 'email' | 'phone' | 'child';

interface Sent { to: string; at: number }

/** After this long with no code, the other ways in are offered. */
const SLOW_CODE_SECONDS = 60;
const RESEND_WAIT_SECONDS = 30;
const PHONE_TRIES = 2;
const link = 'font-extrabold text-site-sky-ink hover:underline';
const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/** Student sign-in/create-account with every way in on one screen (OL-01,
 *  restyled and reordered for RV-02: Google first, then a code, mobile or
 *  email). The password way lives outside this component now — LoginClient
 *  renders its own password form when that bottom link is chosen instead. */
export function StudentWaysIn({ hi, locale, methods, mode, start, newStudentsWait, onSignedIn }: {
  hi: boolean;
  locale: 'hi' | 'en';
  methods: SignInMethods;
  /** Sign in never asks a name; create account always does (except for a
   *  child, who is named via the child fields below). */
  mode: 'sign-in' | 'create-account';
  start: WayIn;
  newStudentsWait: boolean;
  onSignedIn: (homeRoute: string) => void | Promise<void>;
}) {
  const L = (h: string, e: string) => (hi ? h : e);
  const [way, setWay] = useState<WayIn>(start);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('IN');
  const [phone, setPhone] = useState('');
  const [child, setChild] = useState({ name: '', dob: '', email: '' });
  const [code, setCode] = useState('');
  // Kept per way, so a late code still works after trying another way.
  const [sent, setSent] = useState<Partial<Record<WayIn, Sent>>>({});
  const [phoneTries, setPhoneTries] = useState(0);
  const [phoneFailed, setPhoneFailed] = useState(false);
  const [choice, setChoice] = useState<Extract<EmailCodeResult, { status: 'CHOOSE' }> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);

  const current = sent[way];
  useEffect(() => {
    if (!current) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [current]);
  const waited = current ? Math.max(0, Math.floor((now - current.at) / 1000)) : 0;
  const resendIn = Math.max(0, RESEND_WAIT_SECONDS - waited);

  const fullPhone = () => {
    const c = PHONE_COUNTRIES.find((x) => x.code === country);
    const typed = phone.trim();
    return normalisePhone(typed.startsWith('+') || !c ? `+${typed.replace(/^\+/, '')}` : `+${c.dial}${typed}`);
  };

  /** Digits only, as many as the country uses. A code not on the list keeps its +. */
  function typePhone(raw: string) {
    const c = PHONE_COUNTRIES.find((x) => x.code === country);
    const next = typedPhone(c?.dial ?? '', raw);
    const known = PHONE_COUNTRIES.find((x) => x.dial === next.dial);
    if (known) setCountry(known.code);
    setPhone(next.phone);
  }

  function go(next: WayIn) {
    setWay(next);
    setErrors({});
    setCode('');
    setChoice(null);
  }

  /** Plain words in the student's language for anything the API refuses. */
  function show(e: unknown) {
    const err = e as Partial<ApiError>;
    const known: Partial<Record<string, string>> = {
      AUTH_OTP_INVALID: L('कोड सही नहीं है। फिर से जाँचें।', 'That code isn’t right. Check it and try again.'),
      AUTH_OTP_EXPIRED: L('कोड का समय खत्म हो गया। नया कोड भेजें।', 'That code has expired. Send a new one.'),
      AUTH_OTP_TOO_MANY_ATTEMPTS: L('बहुत बार कोशिश हुई। 15 मिनट बाद फिर कोशिश करें, या नीचे से दूसरा तरीका चुनें।', 'Too many tries. Wait 15 minutes, or pick another way below.'),
      ACCOUNT_DISABLED: L('यह खाता बंद है। मदद के लिए हमें लिखें।', 'This account is closed. Write to us for help.'),
      INSTITUTION_SUSPENDED: L('आपके संस्थान का खाता अभी रुका हुआ है। मदद के लिए हमें लिखें।', 'Your institute’s account is paused right now. Write to us for help.'),
    };
    const field = err.fieldErrors?.[0];
    const readable = err.message && (!hi || /[\u0900-\u097F]/.test(err.message)) && err.code && err.code !== 'INTERNAL_ERROR' ? err.message : null;
    const text = (err.code && known[err.code]) || readable || L('अभी यह नहीं हो पाया। फिर कोशिश करें, या नीचे से दूसरा तरीका चुनें।', 'That didn’t work. Try again, or pick another way below.');
    setErrors({ [field?.path ?? '_form']: text });
  }

  async function run(task: () => Promise<void>, failed?: () => void) {
    setErrors({});
    setBusy(true);
    try {
      await task();
    } catch (e) {
      show(e);
      failed?.();
    } finally {
      setBusy(false);
    }
  }

  const post = <T,>(path: string, body: object) => apiFetch<T>(`/auth/student/${path}`, { method: 'POST', body: JSON.stringify(body) });

  function check(): Record<string, string> {
    const errs: Record<string, string> = {};
    const badEmail = L('सही ईमेल पता लिखें।', 'Enter a valid email address.');
    const badPhone = L('चुने हुए देश का सही मोबाइल नंबर लिखें।', 'Enter a valid mobile number for the country you chose.');
    if (way === 'email' && !isEmail(email)) errs.email = badEmail;
    if (way !== 'email' && way !== 'child' && !fullPhone()) errs.phone = badPhone;
    if (way === 'child') {
      if (!child.name.trim()) errs.childName = L('बच्चे का नाम लिखें।', 'Enter the child’s name.');
      if (!child.dob) errs.dateOfBirth = L('जन्मतिथि चुनें।', 'Choose the date of birth.');
      if (!isEmail(child.email)) errs.parentEmail = badEmail;
    } else if (mode === 'create-account' && !name.trim()) {
      errs.name = L('अपना नाम लिखें।', 'Enter your name.');
    }
    return errs;
  }

  /** Phone codes failed twice: move to email and say why. */
  function phoneProblem(): boolean {
    const tries = phoneTries + 1;
    setPhoneTries(tries);
    if (tries < PHONE_TRIES) return false;
    setPhoneFailed(true);
    go('email');
    return true;
  }

  const childBody = () => ({ childName: child.name.trim(), dateOfBirth: child.dob, parentEmail: child.email.trim(), parentPhone: fullPhone(), locale });

  function send(again = false) {
    const errs = check();
    if (Object.keys(errs).length) return setErrors(errs);
    // Asking again means the last code never came.
    if (way === 'phone' && again && phoneProblem()) return;
    void run(
      async () => {
        if (way === 'phone') await post('otp/request', { phone: fullPhone() });
        else if (way === 'child') await post('child/request', childBody());
        else await post('email-code/request', { email: email.trim(), locale });
        const to = way === 'phone' ? displayPhone(fullPhone()!) : (way === 'child' ? child.email : email).trim();
        setCode('');
        setSent((s) => ({ ...s, [way]: { to, at: Date.now() } }));
      },
      () => { if (way === 'phone' && !again) phoneProblem(); },
    );
  }

  async function finish(res: EmailCodeResult) {
    if (res.status === 'CHOOSE') setChoice(res);
    else return onSignedIn(res.homeRoute);
  }

  function verify() {
    if (!/^\d{6}$/.test(code)) return setErrors({ code: L('6 अंकों का कोड लिखें।', 'Enter the 6-digit code.') });
    const referralCode = getReferralCode();
    // A name is only ever applied when the code actually creates a new
    // account — the API never uses it to rename an existing one.
    const newName = mode === 'create-account' ? name.trim() : undefined;
    void run(async () => {
      if (way === 'phone') await onSignedIn((await post<{ homeRoute: string }>('otp/verify', { phone: fullPhone(), code, referralCode, name: newName })).homeRoute);
      else if (way === 'child') await finish(await post('child/verify', { ...childBody(), code, referralCode }));
      else await finish(await post('email-code/verify', { email: email.trim(), code, locale, referralCode, name: newName }));
    }, () => setCode(''));
  }

  function pick(userId: string) {
    const pickToken = choice!.pickToken;
    void run(async () => finish(await post('email-code/choose', { pickToken, userId })), () => {
      setChoice(null);
      setSent((s) => ({ ...s, [way]: undefined }));
    });
  }

  const tabs = [
    { key: 'phone' as const, label: L('मोबाइल नंबर', 'Mobile number') },
    { key: 'email' as const, label: L('ईमेल', 'Email') },
  ];
  const help = <a href={`/${locale}/contact`} className={link}>{L('हमें लिखें', 'Write to us')}</a>;
  const google = methods.google ? (
    <a
      href={`${API_BASE}/api/v1/auth/student/google/start${getReferralCode() ? `?ref=${encodeURIComponent(getReferralCode()!)}` : ''}`}
      className="flex min-h-[48px] w-full items-center justify-center rounded-md border border-site-rule bg-white px-4 text-sm font-extrabold text-site-ink hover:bg-site-mist"
    >
      {L('Google से जारी रखें', 'Continue with Google')}
    </a>
  ) : null;

  const phoneFields = (label: string) => (
    <div className="mb-4">
      <label htmlFor="phone" className="mb-1 block text-sm font-extrabold text-site-ink">{label}</label>
      <div className="flex gap-2">
        <select
          aria-label={L('देश', 'Country')}
          value={country}
          onChange={(e) => setCountry(e.target.value)}
          className="w-[8.5rem] flex-none rounded-md border border-site-rule bg-white px-2 py-3 text-sm outline-none focus:border-site-saffron"
        >
          {PHONE_COUNTRIES.map((c) => <option key={c.code} value={c.code}>{`${hi ? c.nameHi : c.nameEn} +${c.dial}`}</option>)}
          <option value="OTHER">{L('दूसरा देश', 'Other country')}</option>
        </select>
        <input
          id="phone"
          type="tel"
          autoComplete={way === 'child' ? 'off' : country === 'IN' ? 'tel-national' : 'tel'}
          value={phone}
          inputMode={country === 'OTHER' ? 'tel' : 'numeric'}
          onChange={(e) => typePhone(e.target.value)}
          placeholder={PHONE_COUNTRIES.find((c) => c.code === country)?.example ?? '+49 1512 3456789'}
          aria-invalid={errors.phone ? true : undefined}
          aria-describedby={errors.phone ? 'phone-error' : undefined}
          className="w-full min-w-0 rounded-md border border-site-rule bg-white px-3 py-3 outline-none focus:border-site-saffron"
        />
      </div>
      {errors.phone ? <p id="phone-error" role="alert" className="mt-1 text-sm text-site-error">{errors.phone}</p> : null}
    </div>
  );

  const nameField = mode === 'create-account' && way !== 'child' ? (
    <Field label={L('आपका नाम', 'Your name')} name="name" autoComplete="name" value={name} error={errors.name} onChange={(e) => setName(e.target.value)} />
  ) : null;

  const fields = () => {
    if (way === 'phone') return <>{nameField}{phoneFields(L('मोबाइल नंबर', 'Mobile number'))}</>;
    if (way === 'email') {
      return (
        <>
          {nameField}
          <Field label={L('ईमेल', 'Email')} name="email" type="email" autoComplete="email" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </>
      );
    }
    return (
      <>
        <p className="mb-4 text-sm text-site-body">{L('खाता बच्चे का रहेगा। कोड माता-पिता के ईमेल पर जाएगा, और कोड देकर वे अपनी अनुमति देते हैं।', 'The account is the child’s. The code goes to the parent’s email, and by sharing it they give their consent.')}</p>
        <Field label={L('बच्चे का नाम', 'Child’s name')} name="childName" autoComplete="off" value={child.name} error={errors.childName} onChange={(e) => setChild({ ...child, name: e.target.value })} />
        <Field label={L('बच्चे की जन्मतिथि', 'Child’s date of birth')} name="dateOfBirth" type="date" value={child.dob} error={errors.dateOfBirth} onChange={(e) => setChild({ ...child, dob: e.target.value })} />
        <Field label={L('माता-पिता का ईमेल', 'Parent’s email')} name="parentEmail" type="email" autoComplete="off" value={child.email} error={errors.parentEmail} onChange={(e) => setChild({ ...child, email: e.target.value })} placeholder="parent@example.com" />
        {phoneFields(L('माता-पिता का मोबाइल नंबर', 'Parent’s mobile number'))}
      </>
    );
  };

  const slow = !!current && waited >= SLOW_CODE_SECONDS;
  const verifyLabel = way === 'child' || mode === 'create-account' ? L('खाता बनाएँ', 'Create account') : L('साइन इन करें', 'Sign in');

  if (choice) {
    return (
      <div>
        <h4 className="mb-1 text-lg font-black text-site-ink">{L('कौन पढ़ रहा है?', 'Who is learning?')}</h4>
        <p className="mb-4 text-sm text-site-body">{L('इस ईमेल से एक से ज़्यादा खाते जुड़े हैं।', 'More than one account uses this email.')}</p>
        <div className="grid gap-2">
          {choice.accounts.map((a) => (
            <Button key={a.id} type="button" variant="outline" disabled={busy} onClick={() => pick(a.id)}>{a.name ?? L('बिना नाम का खाता', 'Account with no name')}</Button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {way === 'child' ? (
        <button type="button" onClick={() => go('email')} className={`mb-4 inline-flex min-h-[44px] items-center text-sm ${link}`}>{L('← साइन-इन पर वापस', '← Back to sign in')}</button>
      ) : (
        <>
          {google}
          <div className="my-4 flex items-center gap-3 text-xs text-site-body">
            <span className="h-px flex-1 bg-site-rule" />
            {L('या कोड से', 'or with a code')}
            <span className="h-px flex-1 bg-site-rule" />
          </div>
          <div role="group" aria-label={L('साइन-इन का तरीका', 'Way to sign in')} className="mb-5 grid grid-cols-2 gap-1.5">
            {tabs.map((x) => (
              <button
                key={x.key}
                type="button"
                aria-pressed={way === x.key}
                onClick={() => go(x.key)}
                className={`min-h-[44px] rounded-md border px-1 text-sm font-extrabold ${way === x.key ? 'border-site-saffron bg-site-cream text-site-ink' : 'border-site-rule bg-white text-site-body hover:text-site-ink'}`}
              >
                {x.label}
              </button>
            ))}
          </div>
        </>
      )}

      {way === 'email' && phoneFailed ? (
        <div className="mb-4"><Alert tone="info">{L('फ़ोन कोड नहीं पहुँच रहे। ईमेल कोड से साइन इन करें।', 'Phone codes aren’t getting through. Use an email code instead.')}</Alert></div>
      ) : null}
      {way === 'phone' && (methods.smsDown || phoneFailed) ? (
        <div className="mb-4">
          <Alert tone="info">
            {L('अभी फ़ोन कोड शायद न पहुँचें। हो सके तो ईमेल कोड लें। आपके खाते में सिर्फ़ फ़ोन नंबर है? ', 'Phone codes may not arrive right now. Use an email code if you can. Is a phone number all your account has? ')}
            {help}{L('।', '.')}
          </Alert>
        </div>
      ) : null}
      {errors._form ? <div className="mb-4"><Alert tone="error">{errors._form}</Alert></div> : null}

      {current ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <p className="mb-3 text-sm text-site-body">
            {L('कोड यहाँ भेजा गया:', 'Code sent to')} <strong className="break-all text-site-ink">{current.to}</strong>{' '}
            <button type="button" className={link} onClick={() => { setSent((s) => ({ ...s, [way]: undefined })); setCode(''); setErrors({}); }}>{L('बदलें', 'Change')}</button>
          </p>
          <Field label={L('6 अंकों का कोड', '6-digit code')} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} error={errors.code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus />
          <Button type="submit" loading={busy} className="w-full">{verifyLabel}</Button>
          <button type="button" disabled={busy || resendIn > 0} onClick={() => send(true)} className="mt-3 min-h-[44px] w-full text-sm font-extrabold text-site-sky-ink disabled:text-site-body">
            {resendIn > 0 ? L(`${resendIn} सेकंड बाद दोबारा भेजें`, `Send again in ${resendIn}s`) : L('कोड दोबारा भेजें', 'Send the code again')}
          </button>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); send(); }}>
          {fields()}
          <Button type="submit" loading={busy} className="w-full">{L('कोड भेजें', 'Send code')}</Button>
          {way === 'email' && mode === 'sign-in' ? <p className="mt-3 text-center text-xs text-site-body">{L('नए हैं? इसी से आपका खाता भी बन जाएगा।', 'New here? This creates your account too.')}{newStudentsWait ? L(' उसे हम मंज़ूर करेंगे, फिर आप शुरू कर सकते हैं।', ' We approve it, and then you can start.') : ''}</p> : null}
        </form>
      )}

      {slow ? (
        <div role="status" className="mt-4 rounded-xl border border-site-rule bg-site-mist p-4">
          <p className="text-sm font-extrabold text-site-ink">{L('कोड नहीं आया?', 'No code yet?')}</p>
          <p className="mb-3 mt-1 text-sm text-site-body">
            {way === 'phone' ? L('दूसरे तरीके से साइन इन करें:', 'Sign in another way:') : L('ईमेल का स्पैम फ़ोल्डर देखें, या दूसरा तरीका चुनें:', 'Check the spam folder, or sign in another way:')}
          </p>
          <div className="grid gap-2">
            {tabs.filter((x) => x.key !== way && !(x.key === 'phone' && (methods.smsDown || phoneFailed))).map((x) => (
              <Button key={x.key} type="button" variant="outline" onClick={() => go(x.key)}>{x.label}</Button>
            ))}
            {google}
          </div>
          <p className="mt-3 text-xs text-site-body">{L('कुछ काम नहीं कर रहा? ', 'Nothing works? ')}{help}</p>
        </div>
      ) : null}

      {way === 'child' ? null : mode === 'create-account' ? (
        <button type="button" onClick={() => go('child')} className="mt-4 min-h-[44px] w-full text-center text-sm font-extrabold text-site-ink hover:underline">
          {L('अपना ईमेल नहीं है? माता-पिता के ईमेल से खाता बनाएँ', 'No email of your own? Sign up with a parent’s')}
        </button>
      ) : null}
    </div>
  );
}
