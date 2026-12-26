import { cookies } from 'next/headers';
import Link from 'next/link';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { Shell } from '@/components/Shell';
import { ProfileForm } from '@/components/ProfileForm';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { TrustedDevicesManager, type TrustedDeviceView } from '@/components/TrustedDevicesManager';
import { MfaSetup } from '@/components/MfaSetup';
import { PaymentMethodsManager } from '@/components/PaymentMethodsManager';
import { Alert, formatDate } from '@rajyarank/ui';
import { roleLabel } from '@/lib/labels';
import type { ProfileResponse, SavedPaymentMethodView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

function initialsOf(name: string | null): string {
  if (!name) return 'S';
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || 'S';
}

const PLAN_STATUS_TONE: Record<string, string> = {
  ACTIVE: 'bg-teal-100 text-success',
  TRIAL: 'bg-blue-100 text-blue-700',
  TRIALING: 'bg-blue-100 text-blue-700',
  PAST_DUE: 'bg-orange-100 text-danger',
  CANCELED: 'bg-line text-muted',
  EXPIRED: 'bg-orange-100 text-danger',
};

export default async function ProfilePage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ subscriptionRequired?: string }>;
}) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  // Both gates skipped: Account Settings must be a stable landing spot no
  // matter what's blocking the rest of the app — a Head redirected here for
  // an inactive subscription must not immediately bounce again to the KYC
  // gate (which would fire next, since a fresh institution normally has
  // neither yet).
  const me = await getMeOrRedirect(locale, { skipSubscriptionGate: true, skipKycGate: true });
  const profile = await apiFetchServer<ProfileResponse>('/auth/me/profile', (await cookies()).toString());
  const title = L('अकाउंट सेटिंग्स', 'Account settings');
  const isHead = me.roleKeys.includes('ACADEMIC_HEAD');
  const subscriptionRequired = searchParams.subscriptionRequired === '1';
  const plan = profile?.institution?.plan ?? null;
  const trustedDevices = profile?.mfaEnabled
    ? ((await apiFetchServer<TrustedDeviceView[]>('/auth/trusted-devices', (await cookies()).toString())) ?? [])
    : null;
  const paymentMethods = (await apiFetchServer<SavedPaymentMethodView[]>('/payment-methods', (await cookies()).toString())) ?? [];

  return (
    <Shell me={me} locale={locale} title={title}>
      {subscriptionRequired ? (
        <div className="mb-4">
          <Alert tone="error">
            <p className="mb-2">
              {L(
                'आपके संस्थान की RajyaRank सदस्यता अभी सक्रिय नहीं है, इसलिए छात्र जोड़ने, स्टाफ़ प्रबंधित करने और अन्य सुविधाओं तक पहुँच अस्थायी रूप से रोक दी गई है।',
                "Your institution's RajyaRank subscription isn't active, so adding students, managing staff, and other features are temporarily unavailable.",
              )}
            </p>
            {isHead ? (
              <Link href={`/${locale}/admin/billing`} className="font-bold underline">
                {L('अभी योजना खरीदें या नवीनीकृत करें →', 'Buy or renew a plan now →')}
              </Link>
            ) : (
              <p>{L('अपने संस्थान के Academic Head से संपर्क करें।', "Contact your institution's Academic Head.")}</p>
            )}
          </Alert>
        </div>
      ) : null}
      {profile ? (
        <div className="grid gap-6">
          <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
            <aside className="h-fit rounded-lg border border-line bg-white p-5 text-center">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-navy-900 to-navy-700 text-lg font-black text-white">
                {initialsOf(profile.displayName ?? profile.fullName)}
              </span>
              <div className="mt-3 text-base font-black text-navy-900">{profile.displayName || profile.fullName || L('स्टाफ़', 'Staff')}</div>
              {profile.title ? <div className="text-xs text-muted">{profile.title}</div> : null}
              <div className="mt-3 flex flex-wrap justify-center gap-1.5">
                {me.roleKeys.map((r) => (
                  <span key={r} className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-extrabold text-success">{roleLabel(r, locale)}</span>
                ))}
              </div>
              <div className="mt-4 grid gap-1 text-left text-xs text-muted">
                {profile.email ? <div>✉️ {profile.email}</div> : null}
                {profile.phone ? <div>📞 {profile.phone}</div> : null}
                {profile.institution ? <div>🏫 {profile.institution.name}</div> : null}
              </div>

              {isHead && profile.institution ? (
                <div className="mt-4 rounded-md border border-line bg-surface-soft p-3 text-left">
                  <div className="text-xs font-extrabold uppercase text-muted">{L('संस्थान एक्सेस कोड', 'Institution access code')}</div>
                  {profile.institution.accessCode ? (
                    <code className="mt-1 block rounded bg-white px-2 py-1.5 text-center text-sm font-black tracking-widest text-navy-900">
                      {profile.institution.accessCode}
                    </code>
                  ) : (
                    <p className="mt-1 text-xs text-muted">{L('अभी जारी नहीं। Super Admin से संपर्क करें।', 'Not issued yet — contact your Super Admin.')}</p>
                  )}
                  <p className="mt-1.5 text-[11px] leading-snug text-muted">
                    {L('यह कोड छात्रों को दें ताकि वे चेकआउट पर आपके संस्थान की कीमत पा सकें। यदि Super Admin इसे बदलते हैं, तो यहाँ हमेशा नया कोड दिखेगा।', "Share this with students so they unlock your institute's pricing at checkout. If your Super Admin rotates it, the new code always shows here.")}
                  </p>
                </div>
              ) : null}
            </aside>

            <section>
              <h2 className="mb-1 text-lg font-black text-navy-900">{L('व्यक्तिगत जानकारी', 'Personal information')}</h2>
              <p className="mb-4 text-sm text-muted">{L('अपनी व्यक्तिगत जानकारी अपडेट करें।', 'Update your personal information.')}</p>
              <ProfileForm initial={profile} locale={locale} />
            </section>
          </div>

          {isHead && profile.institution ? (
            <section className="rounded-lg border border-line bg-white p-5">
              <h2 className="mb-1 text-lg font-black text-navy-900">{L('आपके संस्थान की योजना', "Your institution's plan")}</h2>
              {plan ? (
                <>
                  <div className="mb-4 flex flex-wrap items-center gap-2">
                    <span className="text-base font-extrabold text-navy-900">{hi ? plan.nameHi : plan.nameEn}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${PLAN_STATUS_TONE[plan.status] ?? 'bg-line text-muted'}`}>{plan.status}</span>
                    <span className="text-xs text-muted">
                      {plan.billingCycle === 'MONTHLY' ? L('मासिक बिलिंग', 'Billed monthly') : L('वार्षिक बिलिंग', 'Billed annually')}
                      {plan.currentPeriodEnd ? ` · ${L('अगली अवधि', 'renews')} ${formatDate(plan.currentPeriodEnd)}` : ''}
                    </span>
                    {plan.status !== 'ACTIVE' && plan.status !== 'TRIAL' ? (
                      <Link href={`/${locale}/admin/billing`} className="text-xs font-bold text-navy-900 underline">
                        {plan.status === 'TRIALING' ? L('भुगतान पूरा करें →', 'Complete payment →') : L('नवीनीकृत करें →', 'Renew →')}
                      </Link>
                    ) : plan.status === 'TRIAL' ? (
                      <Link href={`/${locale}/admin/billing`} className="text-xs font-bold text-navy-900 underline">
                        {L('योजना चुनें →', 'Choose a plan →')}
                      </Link>
                    ) : null}
                  </div>
                  <p className="mb-3 text-xs font-extrabold uppercase text-muted">{L('योजना लाभ', 'Plan benefits')}</p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-md border border-line bg-surface-soft p-3">
                      <div className="text-xs font-extrabold uppercase text-muted">{L('सक्रिय छात्र सीमा', 'Active student limit')}</div>
                      <div className="mt-1 text-lg font-black text-navy-950">{plan.maxActiveStudents.toLocaleString('en-IN')}</div>
                    </div>
                    <div className="rounded-md border border-line bg-surface-soft p-3">
                      <div className="text-xs font-extrabold uppercase text-muted">{L('स्टाफ़ सीटें', 'Staff seats')}</div>
                      <div className="mt-1 text-lg font-black text-navy-950">{plan.maxStaffSeats.toLocaleString('en-IN')}</div>
                    </div>
                    <div className="rounded-md border border-line bg-surface-soft p-3">
                      <div className="text-xs font-extrabold uppercase text-muted">{L('आंतरिक बिक्री शुल्क', 'Internal-sale fee')}</div>
                      <div className="mt-1 text-lg font-black text-navy-950">{(plan.internalFeeBps / 100).toFixed(1)}%</div>
                    </div>
                    <div className="rounded-md border border-line bg-surface-soft p-3">
                      <div className="text-xs font-extrabold uppercase text-muted">{L('बाहरी बिक्री शुल्क', 'External-sale fee')}</div>
                      <div className="mt-1 text-lg font-black text-navy-950">{(plan.externalFeeBps / 100).toFixed(1)}%</div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-sm text-muted">
                  <p className="mb-2">{L('आपके संस्थान की अभी कोई सक्रिय योजना नहीं है।', 'Your institution has no active plan yet.')}</p>
                  <Link href={`/${locale}/admin/billing`} className="font-bold text-navy-900 underline">
                    {L('अभी खरीदें →', 'Buy a plan now →')}
                  </Link>
                </div>
              )}
            </section>
          ) : null}

          {/* Saved cards used to pay for the institution's own subscription
              (BillingSelfServe reuses razorpayCustomerId from here) — no
              legitimate use for a non-Head staff role, who never pays for
              anything on this platform. The underlying /payment-methods
              endpoints stay intentionally ungated (self-scoped to whoever's
              logged in, harmless either way) — this is purely hiding a
              section with nothing useful in it for other roles. */}
          {isHead ? <PaymentMethodsManager initial={paymentMethods} locale={locale} /> : null}

          {profile.hasPassword ? (
            <section className="rounded-lg border border-line bg-white p-5">
              <h2 className="mb-1 text-lg font-black text-navy-900">{L('पासवर्ड', 'Password')}</h2>
              <p className="mb-4 text-sm text-muted">{L('अपना पासवर्ड बदलें।', 'Change your password.')}</p>
              <ChangePasswordForm locale={locale} />
            </section>
          ) : null}

          {!profile.mfaEnabled ? (
            <section className="rounded-lg border border-line bg-white p-5">
              <h2 className="mb-1 text-lg font-black text-navy-900">{L('दो-चरणीय सत्यापन (2FA)', 'Two-factor authentication (2FA)')}</h2>
              <MfaSetup locale={locale} />
            </section>
          ) : null}

          {trustedDevices ? <TrustedDevicesManager initial={trustedDevices} locale={locale} /> : null}
        </div>
      ) : (
        <p className="text-sm text-muted">{L('प्रोफ़ाइल लोड नहीं हो सकी।', 'Could not load your profile.')}</p>
      )}
    </Shell>
  );
}
