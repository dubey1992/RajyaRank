import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { WaitingForParent } from '@/components/WaitingForParent';
import { StudentShell } from '@/components/StudentShell';
import { ProfileForm } from '@/components/ProfileForm';
import { ChangePhoneForm } from '@/components/ChangePhoneForm';
import { StudyGoalsForm } from '@/components/StudyGoalsForm';
import { JoinInstitutionForm } from '@/components/JoinInstitutionForm';
import { ChangePasswordForm } from '@/components/ChangePasswordForm';
import { MyPlan } from '@/components/MyPlan';
import { TutorLeft } from '@/components/TutorLimits';
import { planIsOpen } from '@/lib/plans';
import { formatDate } from '@rajyarank/ui';
import { orderStatusLabel, studyLabel } from '@rajyarank/contracts';
import { DeleteAccountSection } from '@/components/DeleteAccountSection';
import { LogoutButton } from '@/components/LogoutButton';
import { PaymentMethodsManager } from '@/components/PaymentMethodsManager';
import type { EntitlementView, ProfileResponse, StudyGoals, SavedPaymentMethodView, MyStudentSubscriptionView, TutorStatusView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

interface OrderView { id: string; status: string; amountMinor: number; product: string; productHi?: string; createdAt: string }

export default async function AccountPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);

  const [entitlements, orders, profile, goals, paymentMethods, myPlan, tutorStatus] = await Promise.all([
    apiFetchServer<EntitlementView[]>('/student/entitlements', cookie),
    apiFetchServer<OrderView[]>('/student/orders', cookie),
    apiFetchServer<ProfileResponse>('/auth/me/profile', cookie),
    apiFetchServer<StudyGoals>('/student/profile/goals', cookie),
    apiFetchServer<SavedPaymentMethodView[]>('/payment-methods', cookie),
    apiFetchServer<MyStudentSubscriptionView | null>('/self-learning/plans/mine', cookie),
    apiFetchServer<TutorStatusView>('/agent/tutor-status', cookie),
  ]);
  // For the "My plan" sidebar card: status ACTIVE alone isn't enough — nothing
  // flips it to EXPIRED when endsAt passes, so a lapsed row can still read
  // ACTIVE. Same live-check as the pricing page and the backend's own guards.
  const isLive = (e: EntitlementView) => e.status === 'ACTIVE' && (!e.endsAt || new Date(e.endsAt) > new Date());
  const liveEntitlements = (entitlements ?? []).filter(isLive);
  const oneList = !isPaused(me, 'one_student_plan');
  // Pro and Plus are plans; everything else is something the student bought.
  const oldPlans = liveEntitlements.filter((e) => e.productKind === 'SUBSCRIPTION');
  const bought = (entitlements ?? []).filter((e) => e.productKind !== 'SUBSCRIPTION');
  const plan = planIsOpen(myPlan) ? myPlan : null;
  const boughtPlan = plan?.months ? plan : null;
  const hasActivePlan = liveEntitlements.length > 0 || Boolean(boughtPlan);
  const activeEntitlementEndsAt = [...liveEntitlements.map((e) => e.endsAt), boughtPlan?.currentPeriodEnd ?? null].reduce<string | null>((latest, end) => (end && (!latest || end > latest) ? end : latest), null);

  return (
    <StudentShell
      locale={locale}
      name={me.displayName ?? L('विद्यार्थी', 'Student')}
      initials={initialsOf(me.displayName)}
      target={L('प्रोफ़ाइल व सेटिंग्स', 'Profile & Settings')}
      hasActivePlan={hasActivePlan}
      activeEntitlementEndsAt={activeEntitlementEndsAt}
      planNotice={false}
    >
      <div className="mb-6">
        <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{L('प्रोफ़ाइल व सेटिंग्स', 'Profile & Settings')}</h1>
        <p className="mt-1 text-sm text-muted">{L('अपना अकाउंट, अध्ययन प्राथमिकताएँ और सूचनाएँ प्रबंधित करें।', 'Manage your account, study preferences and notifications.')}</p>
      </div>

      <WaitingForParent me={me} locale={locale} />
      <div className="grid gap-[18px] lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Profile card */}
        <aside className="rounded-[18px] border border-line bg-white p-6 text-center shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
          <div className="mx-auto grid h-[86px] w-[86px] place-items-center rounded-[27px] bg-gradient-to-br from-orange-500 to-orange-100 text-[26px] font-black text-white">{initialsOf(me.displayName)}</div>
          <h2 className="mt-3 text-lg font-black text-navy-950">{me.displayName ?? L('विद्यार्थी', 'Student')}</h2>
          <p className="text-[10.5px] text-muted">{profile?.email ?? profile?.phone ?? ''}</p>
          {profile?.institution ? (
            <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-navy-100 px-3 py-1.5 text-[10px] font-extrabold text-navy-800">
              🏛 {profile.institution.name}
            </div>
          ) : null}
          <span className="mt-3 block"><span className="inline-flex rounded-full bg-teal-100 px-2.5 py-1 text-[9px] font-black text-teal-600">{L('सत्यापित विद्यार्थी', 'VERIFIED STUDENT')}</span></span>
        </aside>

        {/* Right column */}
        <div className="grid gap-[16px]">
          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <h2 className="mb-4 text-base font-black tracking-tight text-navy-950">{L('व्यक्तिगत जानकारी', 'Personal information')}</h2>
            {profile ? <ProfileForm initial={profile} locale={locale} /> : <p className="text-sm text-muted">{L('प्रोफ़ाइल लोड नहीं हो सकी।', 'Could not load your profile.')}</p>}
          </section>

          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <h2 className="mb-1 text-base font-black tracking-tight text-navy-950">{L('फ़ोन नंबर', 'Phone number')}</h2>
            <p className="mb-4 text-xs text-muted">{L('OTP के ज़रिए सत्यापित करके अपना फ़ोन नंबर बदलें।', 'Change your phone number, verified via OTP.')}</p>
            <ChangePhoneForm currentPhone={profile?.phone ?? null} locale={locale} />
          </section>

          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <h2 className="mb-3 text-base font-black tracking-tight text-navy-950">{L('संस्थान सदस्यता', 'Institution membership')}</h2>
            <JoinInstitutionForm locale={locale} institution={profile?.institution ?? null} />
          </section>

          {isPaused(me, 'simple_start') ? null : (
            <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
              <h2 className="mb-1 text-base font-black tracking-tight text-navy-950">{L('कक्षा और जन्मतिथि', 'Class and date of birth')}</h2>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted">{studyLabel(goals, hi) ?? L('अभी कोई कक्षा नहीं चुनी।', 'No class chosen yet.')}</p>
                <Link href={`/${locale}/start?edit=school`} className="rounded-lg border border-line px-3 py-2 text-xs font-black text-navy-900">{L('बदलें', 'Change')}</Link>
              </div>
            </section>
          )}

          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <h2 className="mb-1 text-base font-black tracking-tight text-navy-950">{L('अध्ययन लक्ष्य', 'Study goals')}</h2>
            <p className="mb-4 text-xs text-muted">{L('अपनी लक्ष्य परीक्षा, दैनिक अध्ययन समय व तिथि कभी भी बदलें।', 'Change your target exam, daily study time, or target date any time.')}</p>
            {goals ? <StudyGoalsForm initial={goals} locale={locale} /> : <p className="text-sm text-muted">{L('लक्ष्य लोड नहीं हो सके।', 'Could not load goals.')}</p>}
          </section>

          {profile?.hasPassword ? (
            <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
              <h2 className="mb-3 text-base font-black tracking-tight text-navy-950">{L('पासवर्ड', 'Password')}</h2>
              <ChangePasswordForm locale={locale} />
            </section>
          ) : null}

          <section id="my-plan" className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="text-base font-black tracking-tight text-navy-950">{L('मेरा प्लान', 'My plan')}</h2>
              <Link href={`/${locale}/${oneList ? 'self-learning/plans' : 'pricing'}`} className={`rounded-lg px-3 py-2 text-xs font-black ${plan || oldPlans.length ? 'border border-line text-navy-900' : 'bg-orange-500 text-white'}`}>{L('प्लान देखें', 'See plans')}</Link>
            </div>
            {/* "No plan yet" only when there really is none of any kind. */}
            {myPlan && (plan || !oldPlans.length) ? <MyPlan mine={myPlan} access={me.planAccess} locale={locale} /> : oldPlans.length ? null : <MyPlan mine={null} access={me.planAccess} locale={locale} />}
            {oldPlans.map((e) => (
              <p key={e.id} className="mt-2 text-sm text-ink">
                <strong>{hi ? e.productTitleHi : e.productTitleEn}</strong>
                {e.endsAt ? L(`, ${formatDate(e.endsAt)} तक। अपने आप नहीं बढ़ेगा।`, `, until ${formatDate(e.endsAt)}. Doesn’t renew.`) : null}
              </p>
            ))}
            {oneList || isPaused(me, 'self_learning') ? null : (
              <Link href={`/${locale}/self-learning/plans`} className="mt-3 inline-block text-xs font-extrabold text-teal-600 hover:underline">{L('रोज़ के ज़्यादा ट्यूटर सवालों के प्लान', 'Plans with more tutor questions a day')}</Link>
            )}
          </section>

          {bought.length ? (
          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
              <h2 className="mb-3 text-base font-black tracking-tight text-navy-950">{L('मेरे खरीदे कोर्स और आइटम', 'Courses and items I bought')}</h2>
              <ul className="grid gap-2 text-sm">
                {bought.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-3">
                    <span className="text-[13px] font-bold">{hi ? e.productTitleHi : e.productTitleEn}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${isLive(e) ? 'bg-teal-100 text-success' : 'bg-line text-ink'}`}>
                      {isLive(e) ? (e.endsAt ? L(`${formatDate(e.endsAt)} तक`, `Until ${formatDate(e.endsAt)}`) : L('चालू', 'Active')) : L('खत्म', 'Ended')}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <h2 className="mb-1 text-base font-black tracking-tight text-navy-950">{L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')}</h2>
            {isPaused(me, 'student_tutor') ? (
              <p className="text-sm text-muted">{L('RajyaRank AI ट्यूटर अभी रुका हुआ है।', 'RajyaRank AI Tutor is paused right now.')}</p>
            ) : me.planAccess?.paused ? (
              <p className="text-sm text-muted">{L('ट्यूटर रुका हुआ है। आगे पूछने के लिए ऊपर से प्लान चुनें।', 'The tutor is paused. Choose a plan above to carry on.')}</p>
            ) : tutorStatus ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted">
                  <TutorLeft locale={locale} status={tutorStatus} details />
                </p>
                <div className="flex flex-wrap gap-2">
                  {tutorStatus.limits?.morePlans === false ? null : <Link href={`/${locale}/${oneList || tutorStatus.limits ? 'self-learning/plans' : 'pricing'}`} className="rounded-lg border border-line px-3 py-2 text-xs font-black text-navy-900">{L('अधिक सवाल पाएँ', 'Get more questions')}</Link>}
                  <Link href={`/${locale}/tutor`} className="rounded-lg bg-orange-500 px-3 py-2 text-xs font-black text-white">{L('ट्यूटर खोलें', 'Open tutor')}</Link>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted">{L('ट्यूटर की जानकारी लोड नहीं हो सकी।', 'Could not load tutor status.')}</p>
            )}
          </section>

          <PaymentMethodsManager initial={paymentMethods ?? []} locale={locale} />

          <section className="rounded-[18px] border border-line bg-white p-5 shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            <h2 className="mb-3 text-base font-black tracking-tight text-navy-950">{L('ऑर्डर इतिहास', 'Order history')}</h2>
            {!orders || orders.length === 0 ? (
              <p className="text-sm text-muted">{L('कोई ऑर्डर नहीं।', 'No orders yet.')}</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {orders.map((o) => (
                  <li key={o.id} className="flex items-center justify-between rounded-xl border border-line bg-white p-3">
                    <span className="text-[12px]">{(hi && o.productHi) || o.product} · ₹{(o.amountMinor / 100).toLocaleString('en-IN')}</span>
                    <span className="text-[11px] text-muted">{orderStatusLabel(o.status, locale)} · {formatDate(o.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-[18px] border border-line bg-white p-5 text-center shadow-[0_7px_22px_rgba(6,29,49,0.04)]">
            {/* On a phone there's no sidebar sign-out anymore (RV-01) — Me →
             *  Account is the one path, so this must stay reachable here. */}
            <LogoutButton locale={locale} />
          </section>

          <DeleteAccountSection locale={locale} />
        </div>
      </div>
    </StudentShell>
  );
}
