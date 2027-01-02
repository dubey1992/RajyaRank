'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, Field, Logo, PasswordChecklist } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { serverFieldErrors, validate } from '@/lib/form';
import { getReferralCode } from '@/lib/referral';
import { reportClientMetric } from '@/lib/metrics';
import { LanguageSwitch } from '@/components/LanguageSwitch';
import { PASSWORD_RULES, studentLoginSchema, studentSignupVerifySchema, type MeResponse, type SignInMethods } from '@rajyarank/contracts';
import { StudentWaysIn, type WayIn } from './StudentWaysIn';

type Screen = 'sign-in' | 'create-account';
/** 'password' here means "showing the password form instead of the code
 *  ways in" — on sign-in that's an existing account's password; on create
 *  account it's the always-on email + password signup, kept working for
 *  when sign_in_options is off (methods is then null and this is forced). */
type AuthMode = 'ways-in' | 'password';
type SignupStep = 'request' | 'verify';

// Staff authenticate on the separate admin portal (its own origin + cookies),
// which already has its own full login + MFA screen.
const ADMIN_URL = process.env.NEXT_PUBLIC_ADMIN_URL ?? 'http://localhost:3001';

/** `methods` is null while "more ways to sign in" is off or the API is older
 *  than this page — the only way in is then email + password, both tabs.
 *  `freeDays` comes from the FREE plan's admin-configured setting, never a
 *  typed-in number; it's left out of the hero copy entirely when unknown. */
export default function LoginClient({ methods, freeDays, askByPhoto, askByVoice, newStudentsWait, initialScreen = 'sign-in' }: { methods: SignInMethods | null; freeDays: number | null; askByPhoto: boolean; askByVoice: boolean; /** New accounts need RajyaRank's approval. */ newStudentsWait: boolean; initialScreen?: Screen }) {
  const params = useParams<{ locale: string }>();
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  const searchParams = useSearchParams();
  const oauthError = searchParams.get('error');
  // Where to send a student back to after signing in (e.g. the pricing page
  // they clicked "Buy" from while logged out). Only ever a same-app relative
  // path — never trust it as an absolute/protocol-relative URL (open-redirect guard).
  const rawNext = searchParams.get('next');
  const nextPath = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : null;

  // A plain router.push back to `next` can show stale logged-out content —
  // Next's client Router Cache may still hold the page's pre-login RSC
  // payload from moments earlier (e.g. the pricing page the student was just
  // on). A full navigation guarantees a fresh, cookie-aware server render;
  // homeRoute doesn't need this since it's a route the client hasn't cached yet.
  async function goAfterLogin(homeRoute: string) {
    if (nextPath) window.location.assign(await afterLogin(nextPath));
    else router.push(`/${locale}${homeRoute}`);
  }

  /** `next` can be a public page, which doesn't send a waiting student to the
   *  waiting page. Right after signing in they must see it all the same. */
  async function afterLogin(path: string): Promise<string> {
    const me = await apiFetch<MeResponse>('/auth/me').catch(() => null);
    return me?.approval ? `/${locale}/waiting` : path;
  }

  // Old bookmarks/links to the staff tab still work — they just land
  // straight on the admin app's own login + MFA screen now.
  const tabParam = searchParams.get('tab');
  useEffect(() => {
    if (tabParam === 'staff') window.location.replace(`${ADMIN_URL}/${locale}/admin/login`);
  }, [tabParam, locale]);

  const wayParam = searchParams.get('way') === 'child' ? 'child' : null;
  const [screen, setScreen] = useState<Screen>(wayParam ? 'create-account' : initialScreen);
  const [authMode, setAuthMode] = useState<AuthMode>(methods?.emailCode ? 'ways-in' : 'password');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // Sign-in password form (an existing account).
  const [signInEmail, setSignInEmail] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [remember, setRemember] = useState(false);

  // Create-account password form (always on, for when sign_in_options is
  // off — the one account-creation path guaranteed to work either way).
  const [signupStep, setSignupStep] = useState<SignupStep>('request');
  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupCode, setSignupCode] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const startedAt = useRef(Date.now());

  function switchScreen(next: Screen) {
    setScreen(next);
    setErrors({});
    setSignupStep('request');
  }

  function switchAuthMode(next: AuthMode) {
    setAuthMode(next);
    setErrors({});
  }

  async function submitSignIn() {
    const payload = { email: signInEmail.trim(), password: signInPassword, remember };
    const errs = validate(studentLoginSchema, payload);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ homeRoute: string }>('/auth/student/login', { method: 'POST', body: JSON.stringify(payload) });
      await goAfterLogin(res.homeRoute);
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  function signupEmailError(): string | undefined {
    if (!signupEmail.trim()) return L('कृपया अपना ईमेल दर्ज करें।', 'Please enter your email address.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(signupEmail)) return L('कृपया मान्य ईमेल पता दर्ज करें।', 'Please enter a valid email address.');
    return undefined;
  }

  async function submitSignupRequest() {
    const err = signupEmailError();
    if (err) return setErrors({ email: err });
    setErrors({});
    setBusy(true);
    try {
      await apiFetch('/auth/student/signup/request', { method: 'POST', body: JSON.stringify({ email: signupEmail.trim() }) });
      setSignupStep('verify');
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  async function submitSignupVerify() {
    const payload = { email: signupEmail.trim(), code: signupCode.trim(), password: signupPassword, referralCode: getReferralCode(), name: signupName.trim() || undefined };
    const errs = validate(studentSignupVerifySchema, payload);
    if (!signupName.trim()) errs.name = L('अपना नाम लिखें।', 'Enter your name.');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ homeRoute: string }>('/auth/student/signup/verify', { method: 'POST', body: JSON.stringify(payload) });
      reportClientMetric({ kind: 'SIGNUP', durationMs: Math.min(120_000, Date.now() - startedAt.current) });
      // Same full-navigation rationale as goAfterLogin: homeRoute is a route
      // the client hasn't cached yet this session, so a hard navigation
      // sidesteps the Router Cache race a plain push/refresh can hit.
      window.location.assign(nextPath ? await afterLogin(nextPath) : `/${locale}${res.homeRoute}`);
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  const signInPasswordForm = (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submitSignIn(); }}>
      <Field label={L('ईमेल', 'Email')} name="signInEmail" type="email" autoComplete="username" value={signInEmail} error={errors.email} onChange={(e) => setSignInEmail(e.target.value)} placeholder="you@example.com" />
      <Field label={L('पासवर्ड', 'Password')} name="signInPassword" type="password" autoComplete="current-password" value={signInPassword} error={errors.password} onChange={(e) => setSignInPassword(e.target.value)} placeholder="••••••••" />
      <div className="mb-4 flex items-center justify-between gap-3 text-sm">
        <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-site-ink">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 rounded border-site-rule accent-site-saffron" />
          {L('मुझे याद रखें', 'Remember me')}
        </label>
        <a href={`/${locale}/forgot-password`} className="font-bold text-site-sky-ink hover:underline">{L('पासवर्ड भूल गए?', 'Forgot password?')}</a>
      </div>
      <Button type="submit" loading={busy} className="w-full bg-site-saffron text-site-ink hover:bg-site-saffron-deep hover:text-white">{L('साइन इन करें', 'Sign in')}</Button>
    </form>
  );

  const createAccountPasswordForm = (
    <>
      {signupStep === 'request' ? (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void submitSignupRequest(); }}>
          <Field label={L('ईमेल', 'Email')} name="signupEmail" type="email" autoComplete="email" value={signupEmail} error={errors.email} onChange={(e) => setSignupEmail(e.target.value)} placeholder="you@example.com" />
          <Button type="submit" loading={busy} className="w-full bg-site-saffron text-site-ink hover:bg-site-saffron-deep hover:text-white">{L('सत्यापन कोड भेजें', 'Send verification code')}</Button>
        </form>
      ) : (
        <form noValidate onSubmit={(e) => { e.preventDefault(); void submitSignupVerify(); }}>
          <p className="mb-3 text-sm text-site-body">
            {L('कोड भेजा गया', 'Code sent to')} <strong className="text-site-ink">{signupEmail}</strong>{' '}
            <button type="button" onClick={() => { setSignupStep('request'); setSignupCode(''); setErrors({}); }} className="font-extrabold text-site-sky-ink hover:underline">{L('बदलें', 'Change')}</button>
          </p>
          <Field label={L('आपका नाम', 'Your name')} name="signupName" autoComplete="name" value={signupName} error={errors.name} onChange={(e) => setSignupName(e.target.value)} />
          <Field label={L('सत्यापन कोड', 'Verification code')} name="signupCode" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={signupCode} error={errors.code} onChange={(e) => setSignupCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus />
          <Field label={L('पासवर्ड सेट करें', 'Set a password')} name="signupPassword" type="password" autoComplete="new-password" value={signupPassword} error={errors.password} onChange={(e) => setSignupPassword(e.target.value)} />
          <PasswordChecklist rules={PASSWORD_RULES.map((r) => ({ label: hi ? r.labelHi : r.labelEn, met: r.test(signupPassword) }))} />
          <Button type="submit" loading={busy} className="w-full bg-site-saffron text-site-ink hover:bg-site-saffron-deep hover:text-white">{L('खाता बनाएँ', 'Create account')}</Button>
        </form>
      )}
    </>
  );

  const waysInStart: WayIn = wayParam ?? 'email';
  // Only promise a way of asking the tutor while its own switch is on —
  // never "speaking" or "a photo" when tutor_voice/tutor_photos are off.
  const askWaysHi = ['टाइप करके', ...(askByVoice ? ['बोलकर'] : []), ...(askByPhoto ? ['फ़ोटो खींचकर'] : [])];
  const askWaysEn = ['typing', ...(askByVoice ? ['speaking'] : []), ...(askByPhoto ? ['a photo'] : [])];
  const joinWithOr = (parts: string[], hiText: boolean) =>
    parts.length < 2 ? parts[0] : `${parts.slice(0, -1).join(', ')} ${hiText ? 'या' : 'or'} ${parts[parts.length - 1]}`;
  const bulletPoints = [
    ...(freeDays ? [L(`${freeDays} दिन मुफ़्त, बिना कार्ड के`, `${freeDays} free days, no card needed`)] : []),
    L('हिंदी या अंग्रेज़ी में रोज़ का पढ़ाई प्लान', 'A daily plan, in Hindi or English'),
    L(`RajyaRank AI ट्यूटर से ${joinWithOr(askWaysHi, true)} पूछें`, `Ask RajyaRank AI Tutor by ${joinWithOr(askWaysEn, false)}`),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-site-mist">
      <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-site-rule bg-white/95 px-5 backdrop-blur-xl sm:px-7">
        <Link
          href={`/${locale}`}
          aria-label={L('RajyaRank, होमपेज पर जाएँ', 'RajyaRank, go to homepage')}
          className="inline-flex min-h-[44px] items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <Logo size={40} />
        </Link>
        <LanguageSwitch locale={locale} />
      </header>

      <main id="main" className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-8 px-4 py-8 md:grid-cols-[1.05fr_0.95fr] md:py-10">
        {/* Hero panel */}
        <section className="relative hidden overflow-hidden rounded-panel bg-gradient-to-br from-site-ink to-site-deep p-8 text-white shadow-card md:block md:p-10">
          <span aria-hidden className="pointer-events-none absolute -right-24 -top-20 h-64 w-64 rounded-full bg-white/[0.08]" />
          <span aria-hidden className="pointer-events-none absolute -bottom-24 -left-20 h-44 w-44 rounded-full bg-site-saffron/20" />
          <div className="relative">
            <h2 className="font-display max-w-xl text-4xl font-black leading-[1.05] md:text-5xl">
              {L('अपनी कक्षा या परीक्षा — अपनी रफ़्तार से पढ़ें', 'Study any class or exam, at your own pace')}
            </h2>
            <div className="mt-8 grid gap-3.5">
              {bulletPoints.map((p) => (
                <div key={p} className="flex items-start gap-3">
                  <span aria-hidden className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-white/10 text-site-mint-soft">✓</span>
                  <span className="mt-1 block text-[15px] text-site-soft">{p}</span>
                </div>
              ))}
            </div>
            <a href={`/${locale}/login?way=child`} className="mt-8 inline-block text-sm font-extrabold text-site-soft underline hover:text-white">
              {L('18 साल से कम उम्र के बच्चों के लिए माता-पिता साइन इन करें', 'Parents sign in for children under 18')}
            </a>
          </div>
        </section>

        {/* Auth card */}
        <section className="rounded-panel border border-site-rule bg-white p-6 shadow-card sm:p-7">
          <div className="mb-1 md:hidden">
            <Link
              href={`/${locale}`}
              aria-label={L('RajyaRank, होमपेज पर जाएँ', 'RajyaRank, go to homepage')}
              className="inline-flex min-h-[44px] items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Logo size={34} />
            </Link>
          </div>
          <h3 className="font-display mt-2 text-2xl font-black text-site-ink md:mt-0">
            {screen === 'sign-in' ? L('वापसी पर स्वागत है', 'Welcome back') : L('खाता बनाएँ', 'Create your account')}
          </h3>
          <p className={`mb-6 mt-1 text-sm ${newStudentsWait && screen === 'create-account' ? 'font-bold leading-[1.5] text-site-ink' : 'text-site-body'}`}>
            {newStudentsWait && screen === 'create-account' ? L('खाता बनाने के बाद हम उसे मंज़ूर करेंगे, फिर आप शुरू कर सकते हैं।', 'After you sign up, we approve your account and then you can start.') : screen === 'sign-in' ? L('अपनी पढ़ाई जारी रखने के लिए साइन इन करें।', 'Sign in to continue your learning.') : L('शुरू करने के लिए मुफ़्त खाता बनाएँ।', 'Create a free account to get started.')}
          </p>

          {/* Tabs — role="tab", not a plain button, so its label never
              collides with a same-named submit button in the panel below. */}
          <div role="tablist" aria-label={L('स्क्रीन चुनें', 'Choose a screen')} className="mb-6 grid grid-cols-2 gap-1 rounded-[14px] bg-site-mist p-1">
            {(['sign-in', 'create-account'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                onClick={() => switchScreen(k)}
                aria-selected={screen === k}
                className={`min-h-[44px] rounded-xl px-3 py-2.5 text-sm font-extrabold transition ${screen === k ? 'bg-white text-site-ink shadow-[0_4px_12px_rgba(11,23,54,0.08)]' : 'text-site-body hover:text-site-ink'}`}
              >
                {k === 'sign-in' ? L('साइन इन करें', 'Sign in') : L('खाता बनाएँ', 'Create account')}
              </button>
            ))}
          </div>

          {errors._form ? <div className="mb-4"><Alert tone="error">{errors._form}</Alert></div> : null}
          {oauthError ? (
            <div className="mb-4">
              <Alert tone="error">
                {oauthError === 'google_unavailable'
                  ? L('Google साइन-इन अभी उपलब्ध नहीं है। नीचे दिए किसी और तरीके से साइन इन करें।', 'Google sign-in is not available right now. Use another way below.')
                  : L('Google साइन-इन नहीं हो पाया। फिर कोशिश करें, या नीचे से दूसरा तरीका चुनें।', 'Google sign-in didn’t work. Try again, or use another way below.')}
              </Alert>
            </div>
          ) : null}

          {screen === 'sign-in' ? (
            authMode === 'ways-in' && methods ? (
              <StudentWaysIn hi={hi} locale={locale} methods={methods} mode="sign-in" start={waysInStart} newStudentsWait={newStudentsWait} onSignedIn={goAfterLogin} />
            ) : (
              signInPasswordForm
            )
          ) : authMode === 'ways-in' && methods ? (
            <StudentWaysIn hi={hi} locale={locale} methods={methods} mode="create-account" start={waysInStart} newStudentsWait={newStudentsWait} onSignedIn={goAfterLogin} />
          ) : (
            createAccountPasswordForm
          )}

          {/* Bottom links */}
          <div className="mt-5 grid gap-1 text-center text-sm">
            {methods?.emailCode ? (
              <button type="button" onClick={() => switchAuthMode(authMode === 'ways-in' ? 'password' : 'ways-in')} className="inline-flex min-h-[44px] items-center justify-center font-extrabold text-site-sky-ink hover:underline">
                {authMode === 'ways-in'
                  ? screen === 'sign-in'
                    ? L('पासवर्ड से साइन इन करें', 'Sign in with a password')
                    : L('इसके बजाय पासवर्ड से खाता बनाएँ', 'Create an account with a password instead')
                  : L('← इसके बजाय कोड का उपयोग करें', '← Use a code instead')}
              </button>
            ) : null}
            <a href={`${ADMIN_URL}/${locale}/admin/login`} className="inline-flex min-h-[44px] items-center justify-center font-bold text-site-ink hover:underline">
              {L('संस्थान स्टाफ़? यहाँ लॉग इन करें', 'Institute staff? Log in here')}
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
