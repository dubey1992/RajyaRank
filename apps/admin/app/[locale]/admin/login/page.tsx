'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { Alert, Button, Field, Logo } from '@rajyarank/ui';
import { apiFetch, type ApiError } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { makeT } from '@/lib/t';
import type { StaffLoginResult } from '@rajyarank/contracts';
import { serverFieldErrors } from '@/lib/form';
import { AdminLangSwitch } from '@/components/AdminLangSwitch';

// "Remember me" does two things: persists the work email (a non-secret
// identifier, never the password) across visits/logout via localStorage
// here, AND is sent as `remember` in the login request body, which the API
// uses to pick the refresh-token cookie's lifetime — REFRESH_TOKEN_TTL (30
// days, sliding: renewed on every /auth/refresh) when true, vs. a deliberately
// short NOT_REMEMBERED_REFRESH_TTL_SECONDS (1 day) when false. See
// apps/api/src/auth/cookies.ts. Defaults to checked here: this is an internal
// staff tool on the admin's own device, not a public/shared-device login, so
// "stay signed in until I log out" is the behavior staff actually expect —
// an unchecked default previously meant any admin who didn't know this
// checkbox also controlled session length got silently logged out after a
// day of not touching the app, which read as "the app logged me out for no
// reason." Passwords are left to the browser's own native password manager
// (the form already carries the right autoComplete hints for that); storing
// a password in localStorage would be readable by any injected script, which
// is not an acceptable risk for a staff/admin login.
const REMEMBER_EMAIL_KEY = 'rr_admin_remember_email';

export default function StaffLoginPage() {
  const params = useParams<{ locale: string }>();
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const t = makeT(locale);
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);

  // Pre-fill the remembered email (if any) once, on first render.
  useEffect(() => {
    const saved = window.localStorage.getItem(REMEMBER_EMAIL_KEY);
    if (saved) {
      setEmail(saved);
      setRemember(true);
    }
  }, []);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  // Mandatory-setup step — distinct from mfaToken/verify above: this is a
  // staff account that has never enrolled MFA at all, so the login response
  // carries a QR code to scan right here instead of just a bare code prompt.
  const [mfaSetup, setMfaSetup] = useState<{ mfaToken: string; secret: string; otpauthUrl: string } | null>(null);
  const [totp, setTotp] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function loginErrors(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (!email.trim()) errs.workEmail = L('कृपया ईमेल पता दर्ज करें।', 'Please enter your email address.');
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.workEmail = L('कृपया मान्य ईमेल पता दर्ज करें।', 'Please enter a valid email address.');
    if (!password) errs.password = L('कृपया पासवर्ड दर्ज करें।', 'Please enter your password.');
    return errs;
  }

  async function submitLogin() {
    const errs = loginErrors();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const res = await apiFetch<StaffLoginResult>('/auth/staff/login', {
        method: 'POST',
        body: JSON.stringify({ workEmail: email, password, remember }),
      });
      // Credentials verified — persist (or clear) the remembered email now.
      if (remember) window.localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim());
      else window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
      if (res.status === 'MFA_REQUIRED') setMfaToken(res.mfaToken);
      else if (res.status === 'MFA_SETUP_REQUIRED') setMfaSetup({ mfaToken: res.mfaToken, secret: res.secret, otpauthUrl: res.otpauthUrl });
      else router.push(`/${locale}${res.homeRoute}`);
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  function validateTotp(): boolean {
    if (!totp.trim()) { setErrors({ totp: L('कृपया प्रमाणीकरण कोड दर्ज करें।', 'Please enter the authenticator code.') }); return false; }
    if (!/^\d{6}$/.test(totp)) { setErrors({ totp: L('कृपया 6-अंकीय कोड दर्ज करें।', 'Please enter the 6-digit code.') }); return false; }
    setErrors({});
    return true;
  }

  async function submitMfa() {
    if (!mfaToken || !validateTotp()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ homeRoute: string }>('/auth/staff/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ mfaToken, totp, trustDevice }),
      });
      router.push(`/${locale}${res.homeRoute}`);
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  async function submitMfaSetup() {
    if (!mfaSetup || !validateTotp()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ homeRoute: string }>('/auth/staff/mfa/setup/confirm', {
        method: 'POST',
        body: JSON.stringify({ mfaToken: mfaSetup.mfaToken, totp, trustDevice }),
      });
      router.push(`/${locale}${res.homeRoute}`);
    } catch (e) {
      setErrors(serverFieldErrors(e as ApiError));
    } finally {
      setBusy(false);
    }
  }

  const heroPoints = [
    { h: L('भूमिकाएँ सुपर एडमिन द्वारा तय', 'Roles assigned by Super Admin'), p: L('शिक्षक, समीक्षक, कंटेंट एडमिन और सपोर्ट भूमिकाएँ लॉगिन से पहले दी जाती हैं।', 'Teacher, Reviewer, Content Admin and Support roles are assigned before login.') },
    { h: L('कोर्स-स्तर की अनुमतियाँ', 'Course-level permissions'), p: L('शिक्षक केवल असाइन किए गए कोर्स, विषय और अपने ड्राफ्ट देख सकते हैं।', 'A teacher only accesses assigned courses, subjects and their own drafts.') },
    { h: L('सर्वर-साइड सुरक्षा', 'Server-side protection'), p: L('बैकएंड हर सुरक्षित कार्रवाई की जाँच करता है, भले ही API सीधे कॉल की जाए।', 'The backend verifies every protected action, even when an API is called directly.') },
  ];

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{
        background:
          'radial-gradient(circle at 90% 0, rgba(249,115,22,0.08), transparent 28%), radial-gradient(circle at 0 100%, rgba(15,139,120,0.08), transparent 32%), #f6f9fb',
      }}
    >
      {/* Topbar */}
      <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-line bg-white/95 px-5 backdrop-blur-xl sm:px-7">
        <Link
          href={`/${locale}/admin/login`}
          aria-label={L('RajyaRank, स्टाफ़ लॉगिन पेज पर जाएँ', 'RajyaRank, go to staff login page')}
          className="inline-flex min-h-[44px] items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <Logo size={40} />
        </Link>
        <AdminLangSwitch locale={locale} />
      </header>

      <main id="main" className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-8 px-4 py-8 md:grid-cols-[1.05fr_0.95fr] md:py-10">
        {/* Hero panel */}
        <section className="relative hidden overflow-hidden rounded-[28px] bg-gradient-to-br from-navy-900 to-navy-950 p-8 text-white shadow-[0_16px_42px_rgba(20,36,58,0.1)] md:block md:p-10">
          <span aria-hidden className="pointer-events-none absolute -right-24 -top-20 h-64 w-64 rounded-full bg-white/[0.08]" />
          <span aria-hidden className="pointer-events-none absolute -bottom-24 -left-20 h-44 w-44 rounded-full bg-orange-500/20" />
          <div className="relative">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-black uppercase tracking-wider">
              {L('सुरक्षित, भूमिका-आधारित प्रवेश', 'Secure, role-based access')}
            </span>
            <h2 className="mt-5 max-w-xl text-4xl font-black leading-[1.05] md:text-5xl">
              {L('स्टाफ़ पोर्टल — बनाएँ, समीक्षा करें और प्रकाशित करें।', 'Staff portal — create, review and publish.')}
            </h2>
            <p className="mt-4 max-w-xl text-[17px] text-[#d9e6f0]">
              {L('कोई भी लॉगिन के समय अपनी भूमिका नहीं चुनता। प्रमाणीकरण के बाद बैकएंड आपकी सौंपी गई भूमिका और अनुमतियाँ लोड करता है।', 'Nobody selects their own role during login. After authentication the backend loads your assigned role and permissions.')}
            </p>
            <div className="mt-8 grid gap-3.5">
              {heroPoints.map((pt) => (
                <div key={pt.h} className="flex items-start gap-3">
                  <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-white/10 text-teal-100">✓</span>
                  <div>
                    <b className="block">{pt.h}</b>
                    <span className="mt-0.5 block text-sm text-[#c8dae8]">{pt.p}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Auth card */}
        <section className="rounded-[28px] border border-line bg-white p-6 shadow-[0_16px_42px_rgba(20,36,58,0.1)] sm:p-7">
          <div className="mb-1 md:hidden">
            <Link
              href={`/${locale}/admin/login`}
              aria-label={L('RajyaRank, स्टाफ़ लॉगिन पेज पर जाएँ', 'RajyaRank, go to staff login page')}
              className="inline-flex min-h-[44px] items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Logo size={34} />
            </Link>
          </div>
          <h3 className="mt-2 text-2xl font-black text-navy-950 md:mt-0">{t('auth.staffLogin')}</h3>
          <p className="mb-6 mt-1 text-sm text-muted">{t('auth.staffNotice')}</p>

          {errors._form ? <div className="mb-4"><Alert tone="error">{errors._form}</Alert></div> : null}

          {!mfaToken && !mfaSetup ? (
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitLogin(); }}>
              <Field
                label={t('auth.workEmail')}
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                error={errors.workEmail}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teacher@rajyarank.com"
              />
              <Field
                label={t('auth.password')}
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                error={errors.password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
              />
              <div className="mb-4 flex items-center justify-between gap-3 text-sm">
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-navy-900">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="h-4 w-4 rounded border-line accent-orange-500"
                  />
                  {L('मुझे याद रखें', 'Remember me')}
                </label>
                <Link href={`/${locale}/admin/forgot-password`} className="font-bold text-orange-600 hover:underline">
                  {L('पासवर्ड भूल गए?', 'Forgot password?')}
                </Link>
              </div>
              <Button type="submit" loading={busy} className="w-full">{t('auth.signInSecurely')}</Button>
            </form>
          ) : mfaSetup ? (
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitMfaSetup(); }}>
              <h4 className="mb-2 text-lg font-extrabold text-navy-900">{L('दो-चरणीय सत्यापन सेट करें', 'Set up two-factor authentication')}</h4>
              <p className="mb-4 text-sm text-muted">
                {L(
                  'आपके संस्थान की सुरक्षा नीति के अनुसार यह हर स्टाफ़ खाते के लिए ज़रूरी है। Google Authenticator, Authy, या अपने पासवर्ड ऐप से यह कोड स्कैन करें, फिर नीचे दिखने वाला 6-अंकों का कोड डालें।',
                  'Required for every staff account. Scan this with Google Authenticator, Authy, or your password manager, then enter the 6-digit code it shows.',
                )}
              </p>
              <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row">
                <div className="rounded-md border border-line bg-white p-3">
                  <QRCodeSVG value={mfaSetup.otpauthUrl} size={140} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="mb-1 text-xs font-extrabold uppercase text-muted">{L("स्कैन नहीं कर सकते? की मैन्युअल रूप से डालें:", "Can't scan? Enter this key manually:")}</p>
                  <code className="block w-fit break-all rounded bg-surface-soft px-2 py-1.5 text-sm font-black tracking-widest text-navy-900">{mfaSetup.secret}</code>
                </div>
              </div>
              <Field
                label={L('प्रमाणीकरण कोड', 'Authentication code')}
                name="totp"
                inputMode="numeric"
                maxLength={6}
                value={totp}
                error={errors.totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                autoFocus
              />
              <label className="mb-4 inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-navy-900">
                <input
                  type="checkbox"
                  checked={trustDevice}
                  onChange={(e) => setTrustDevice(e.target.checked)}
                  className="h-4 w-4 rounded border-line accent-orange-500"
                />
                {L('इस डिवाइस पर 60 दिनों तक याद रखें', 'Trust this device for 60 days')}
              </label>
              <Button type="submit" loading={busy} className="w-full">{L('सत्यापित करें और जारी रखें', 'Verify & continue')}</Button>
              <div className="mt-3 text-center">
                <button type="button" onClick={() => { setMfaSetup(null); setTotp(''); setErrors({}); }} className="text-sm font-bold text-navy-900 hover:underline">
                  {L('वापस लॉगिन पर जाएँ', 'Back to login')}
                </button>
              </div>
            </form>
          ) : (
            <form noValidate onSubmit={(e) => { e.preventDefault(); void submitMfa(); }}>
              <h4 className="mb-2 text-lg font-extrabold text-navy-900">{t('auth.mfaTitle')}</h4>
              <p className="mb-4 text-sm text-muted">{t('auth.mfaPrompt')}</p>
              <Field
                label={t('auth.mfaTitle')}
                name="totp"
                inputMode="numeric"
                maxLength={6}
                value={totp}
                error={errors.totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                autoFocus
              />
              <label className="mb-4 inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-navy-900">
                <input
                  type="checkbox"
                  checked={trustDevice}
                  onChange={(e) => setTrustDevice(e.target.checked)}
                  className="h-4 w-4 rounded border-line accent-orange-500"
                />
                {L('इस डिवाइस पर 60 दिनों तक याद रखें', 'Trust this device for 60 days')}
              </label>
              <Button type="submit" loading={busy} className="w-full">{t('auth.verify')}</Button>
              <div className="mt-3 text-center">
                <button type="button" onClick={() => { setMfaToken(null); setTotp(''); setErrors({}); }} className="text-sm font-bold text-navy-900 hover:underline">
                  {L('वापस जाएँ', 'Back')}
                </button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
