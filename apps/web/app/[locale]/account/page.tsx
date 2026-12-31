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
import { SiteCard, ListRow, formatDate } from '@rajyarank/ui';
import { orderStatusLabel, studyLabel } from '@rajyarank/contracts';
import { DeleteAccountSection } from '@/components/DeleteAccountSection';
import { LogoutButton } from '@/components/LogoutButton';
import { PaymentMethodsManager } from '@/components/PaymentMethodsManager';
import type { EntitlementView, ProfileResponse, StudyGoals, SavedPaymentMethodView, MyStudentSubscriptionView, TutorStatusView } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

interface OrderView { id: string; status: string; amountMinor: number; product: string; productHi?: string; createdAt: string }

// RV-07's Me board's own stroke icons (same 2px/24-viewBox convention as the
// shell and every other restyled page) — kept local rather than imported
// from the client-only StudentShellClient icon set.
const ICON_PATH = {
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
  receipt: <><path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2Z" /><path d="M9 7h6M9 11h6M9 15h4" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.2.9-1.2 1.8M12 17h.01" /></>,
  chat: <><path d="M4 4h16v12H9l-5 4V4Z" /><path d="M8 9h8M8 12h5" /></>,
  grid: <><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.5" /><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.5" /><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.5" /><rect x="13" y="13" width="7.5" height="7.5" rx="1.5" /></>,
} as const;
function Icon({ name, className }: { name: keyof typeof ICON_PATH; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className ?? 'h-5 w-5'} aria-hidden>
      {ICON_PATH[name]}
    </svg>
  );
}

/** "+91 98•••••210" — everything but the country code and the last 3 digits.
 *  Kept local: no other page needs a masked phone yet. */
function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const m = /^(\+\d{1,3}\s?)?(\d+)$/.exec(phone.replace(/[\s-]/g, ''));
  const digits = m?.[2];
  if (!m || !digits || digits.length <= 5) return phone;
  return `${m[1] ?? ''}${digits.slice(0, 2)}${'•'.repeat(digits.length - 5)}${digits.slice(-3)}`;
}

/** "SBI PO, 6 Feb" / "SBI PO" / "6 Feb" / null — exam name and target date,
 *  whichever of the two the student has set. */
function examAndDateLabel(goals: StudyGoals | null | undefined, hi: boolean): string | null {
  const exam = goals?.targetExamNameHi || goals?.customExamName ? (hi ? goals?.targetExamNameHi : goals?.targetExamNameEn) || goals?.customExamName : null;
  const date = goals?.targetDate ? formatDate(goals.targetDate) : null;
  return [exam, date].filter(Boolean).join(', ') || null;
}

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

  const maskedContact = maskPhone(profile?.phone) ?? profile?.email ?? '';
  const examDate = examAndDateLabel(goals, hi);
  const studyMinutes = goals?.dailyStudyMinutes;

  return (
    <StudentShell
      locale={locale}
      name={me.displayName ?? L('विद्यार्थी', 'Student')}
      initials={initialsOf(me.displayName)}
      target={L('मैं', 'Me')}
      hasActivePlan={hasActivePlan}
      activeEntitlementEndsAt={activeEntitlementEndsAt}
      planNotice={false}
    >
      <WaitingForParent me={me} locale={locale} />
      <div className="grid gap-[18px] lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Profile header — name, target exam/class and masked contact (RV-07's Me board) */}
        <SiteCard className="text-center">
          <div className="mx-auto grid h-[86px] w-[86px] place-items-center rounded-[27px] bg-site-saffron text-[26px] font-black text-site-ink">{initialsOf(me.displayName)}</div>
          <h1 className="mt-3 font-display text-lg font-extrabold text-site-ink">{me.displayName ?? L('विद्यार्थी', 'Student')}</h1>
          <p className="text-sm text-site-body">{[studyLabel(goals, hi) ?? examDate, maskedContact].filter(Boolean).join(' · ')}</p>
          {profile?.institution ? (
            <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-site-sky px-3 py-1.5 text-[11px] font-extrabold text-site-sky-ink">
              {profile.institution.name}
            </div>
          ) : null}
          <span className="mt-3 block"><span className="inline-flex rounded-full bg-site-mint px-2.5 py-1 text-[12px] font-black text-site-mint-ink">{L('सत्यापित विद्यार्थी', 'VERIFIED STUDENT')}</span></span>
        </SiteCard>

        {/* Right column, grouped as the Me board's MY PLAN / MY STUDY / ACCOUNT / HELP */}
        <div className="grid gap-[16px]">
          <SiteCard id="my-plan">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h2 className="font-display text-base font-extrabold text-site-ink">{L('मेरा प्लान', 'My plan')}</h2>
              <Link href={`/${locale}/${oneList ? 'self-learning/plans' : 'pricing'}`} className={`inline-flex min-h-[44px] items-center justify-center rounded-lg px-3 py-2 text-center text-xs font-black ${plan || oldPlans.length ? 'border border-site-rule text-site-ink' : 'bg-site-saffron text-site-ink'}`}>{L('प्लान देखें', 'See plans')}</Link>
            </div>
            {/* "No plan yet" only when there really is none of any kind. */}
            {myPlan && (plan || !oldPlans.length) ? <MyPlan mine={myPlan} access={me.planAccess} locale={locale} /> : oldPlans.length ? null : <MyPlan mine={null} access={me.planAccess} locale={locale} />}
            {oldPlans.map((e) => (
              <p key={e.id} className="mt-2 text-sm text-site-ink">
                <strong>{hi ? e.productTitleHi : e.productTitleEn}</strong>
                {e.endsAt ? L(`, ${formatDate(e.endsAt)} तक। अपने आप नहीं बढ़ेगा।`, `, until ${formatDate(e.endsAt)}. Doesn’t renew.`) : null}
              </p>
            ))}
            {oneList || isPaused(me, 'self_learning') ? null : (
              <Link href={`/${locale}/self-learning/plans`} className="-ml-1 mt-3 flex min-h-[44px] items-center px-1 text-xs font-extrabold text-site-sky-ink hover:underline">{L('रोज़ के ज़्यादा ट्यूटर सवालों के प्लान', 'Plans with more tutor questions a day')}</Link>
            )}
          </SiteCard>

          {bought.length ? (
            <SiteCard>
              <h2 className="mb-3 font-display text-base font-extrabold text-site-ink">{L('मेरे खरीदे कोर्स और आइटम', 'Courses and items I bought')}</h2>
              <ul className="grid gap-2 text-sm">
                {bought.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-site-rule bg-white p-3">
                    <span className="text-[13px] font-bold text-site-ink">{hi ? e.productTitleHi : e.productTitleEn}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${isLive(e) ? 'bg-site-mint text-site-mint-ink' : 'bg-site-rule text-site-body'}`}>
                      {isLive(e) ? (e.endsAt ? L(`${formatDate(e.endsAt)} तक`, `Until ${formatDate(e.endsAt)}`) : L('चालू', 'Active')) : L('खत्म', 'Ended')}
                    </span>
                  </li>
                ))}
              </ul>
            </SiteCard>
          ) : null}

          {/* MY STUDY — exam/date, daily study time, class & DOB, join an institute */}
          <div>
            <p className="mb-2 px-1 text-xs font-black uppercase tracking-[0.1em] text-site-body">{L('मेरी पढ़ाई', 'My study')}</p>
            <SiteCard className="grid gap-5">
              <div>
                <h3 className="mb-1 text-sm font-extrabold text-site-ink">{L('व्यक्तिगत जानकारी', 'Personal information')}</h3>
                {profile ? <ProfileForm initial={profile} locale={locale} /> : <p className="text-sm text-site-body">{L('प्रोफ़ाइल लोड नहीं हो सकी।', 'Could not load your profile.')}</p>}
              </div>
              <div className="border-t border-site-rule pt-5">
                <h3 className="mb-1 text-sm font-extrabold text-site-ink">{L('लक्ष्य परीक्षा व अध्ययन लक्ष्य', 'Target exam and study goals')}</h3>
                <p className="mb-3 text-xs text-site-body">{L('अपनी लक्ष्य परीक्षा, दैनिक अध्ययन समय व तिथि कभी भी बदलें।', 'Change your target exam, daily study time, or target date any time.')}</p>
                {goals ? <StudyGoalsForm initial={goals} locale={locale} /> : <p className="text-sm text-site-body">{L('लक्ष्य लोड नहीं हो सके।', 'Could not load goals.')}</p>}
                {examDate || studyMinutes ? (
                  <p className="mt-2 text-xs text-site-body">
                    {examDate ? L(`अभी: ${examDate}`, `Currently: ${examDate}`) : null}
                    {examDate && studyMinutes ? ' · ' : null}
                    {studyMinutes ? L(`रोज़ ${studyMinutes} मिनट`, `${studyMinutes} min/day`) : null}
                  </p>
                ) : null}
              </div>
              {isPaused(me, 'simple_start') ? null : (
                <section className="border-t border-site-rule pt-5">
                  <h3 className="mb-1 text-sm font-extrabold text-site-ink">{L('कक्षा और जन्मतिथि', 'Class and date of birth')}</h3>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-site-body">{studyLabel(goals, hi) ?? L('अभी कोई कक्षा नहीं चुनी।', 'No class chosen yet.')}</p>
                    <Link href={`/${locale}/start?edit=school`} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-site-rule px-3 py-2 text-center text-xs font-black text-site-ink">{L('बदलें', 'Change')}</Link>
                  </div>
                </section>
              )}
              <div className="border-t border-site-rule pt-5">
                <h3 className="mb-1 text-sm font-extrabold text-site-ink">{L('संस्थान से जुड़ें', 'Join an institute with a code')}</h3>
                <JoinInstitutionForm locale={locale} institution={profile?.institution ?? null} />
              </div>
            </SiteCard>
          </div>

          {/* ACCOUNT — notifications, orders & receipts, mobile/email, payments */}
          <div>
            <p className="mb-2 px-1 text-xs font-black uppercase tracking-[0.1em] text-site-body">{L('अकाउंट', 'Account')}</p>
            <SiteCard padded={false} className="divide-y divide-site-rule">
              <ListRow as={Link} href={`/${locale}/notifications`} icon={<Icon name="bell" />} title={L('सूचनाएँ', 'Notifications')} className="px-4" />
              <div className="px-4 py-3">
                <h3 className="mb-1 text-sm font-extrabold text-site-ink">{L('फ़ोन नंबर', 'Phone number')}</h3>
                <p className="mb-3 text-xs text-site-body">{L('अपना फ़ोन नंबर बदलें।', 'Change your phone number.')}</p>
                <ChangePhoneForm currentPhone={profile?.phone ?? null} locale={locale} />
              </div>
              {profile?.hasPassword ? (
                <div className="px-4 py-3">
                  <h3 className="mb-2 text-sm font-extrabold text-site-ink">{L('पासवर्ड', 'Password')}</h3>
                  <ChangePasswordForm locale={locale} />
                </div>
              ) : null}
              <div className="px-4 py-3"><PaymentMethodsManager initial={paymentMethods ?? []} locale={locale} /></div>
              <div className="px-4 py-3">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-extrabold text-site-ink"><Icon name="receipt" className="h-[18px] w-[18px]" />{L('ऑर्डर व रसीदें', 'Orders and receipts')}</h3>
                {!orders || orders.length === 0 ? (
                  <p className="text-sm text-site-body">{L('कोई ऑर्डर नहीं।', 'No orders yet.')}</p>
                ) : (
                  <ul className="grid gap-2 text-sm">
                    {orders.map((o) => (
                      <li key={o.id} className="flex items-center justify-between rounded-xl border border-site-rule bg-white p-3">
                        <span className="text-[12px] text-site-ink">{(hi && o.productHi) || o.product} · ₹{(o.amountMinor / 100).toLocaleString('en-IN')}</span>
                        <span className="text-[11px] text-site-body">{orderStatusLabel(o.status, locale)} · {formatDate(o.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </SiteCard>
          </div>

          {/* HELP — tutor status, my doubts, help & support, all features. No
              "Devices signed in" row: there's no real session list to back
              it yet, and RV-03's own rule is never to show a fake number. */}
          <div>
            <p className="mb-2 px-1 text-xs font-black uppercase tracking-[0.1em] text-site-body">{L('मदद', 'Help')}</p>
            <SiteCard>
              <h3 className="mb-1 text-sm font-extrabold text-site-ink">{L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')}</h3>
              {isPaused(me, 'student_tutor') ? (
                <p className="text-sm text-site-body">{L('RajyaRank AI ट्यूटर अभी रुका हुआ है।', 'RajyaRank AI Tutor is paused right now.')}</p>
              ) : me.planAccess?.paused ? (
                <p className="text-sm text-site-body">{L('ट्यूटर रुका हुआ है। आगे पूछने के लिए ऊपर से प्लान चुनें।', 'The tutor is paused. Choose a plan above to carry on.')}</p>
              ) : tutorStatus ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-site-body">
                    <TutorLeft locale={locale} status={tutorStatus} details />
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {tutorStatus.limits?.morePlans === false ? null : <Link href={`/${locale}/${oneList || tutorStatus.limits ? 'self-learning/plans' : 'pricing'}`} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-site-rule px-3 py-2 text-center text-xs font-black text-site-ink">{L('अधिक सवाल पाएँ', 'Get more questions')}</Link>}
                    <Link href={`/${locale}/tutor`} className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-site-saffron px-3 py-2 text-center text-xs font-black text-site-ink">{L('ट्यूटर खोलें', 'Open tutor')}</Link>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-site-body">{L('ट्यूटर की जानकारी लोड नहीं हो सकी।', 'Could not load tutor status.')}</p>
              )}
            </SiteCard>
            <SiteCard padded={false} className="mt-3 divide-y divide-site-rule">
              <ListRow as={Link} href={`/${locale}/doubts`} icon={<Icon name="chat" />} title={L('मेरे सवाल', 'My doubts')} className="px-4" />
              <ListRow as={Link} href={`/${locale}/support`} icon={<Icon name="help" />} title={L('सहायता और सपोर्ट', 'Help and support')} className="px-4" />
              <ListRow as={Link} href={`/${locale}/explore`} icon={<Icon name="grid" />} title={L('सभी सुविधाएँ', 'All features')} className="px-4" />
            </SiteCard>
          </div>

          <SiteCard className="text-center">
            {/* On a phone there's no sidebar sign-out anymore (RV-01) — Me →
             *  Account is the one path, so this must stay reachable here. */}
            <LogoutButton locale={locale} />
          </SiteCard>

          <DeleteAccountSection locale={locale} />
        </div>
      </div>
    </StudentShell>
  );
}
