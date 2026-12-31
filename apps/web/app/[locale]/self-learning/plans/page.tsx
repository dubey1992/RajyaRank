import { cookies } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { WaitingForParent } from '@/components/WaitingForParent';
import { StudentShell } from '@/components/StudentShell';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import type { StudentSubscriptionPlanView, MyStudentSubscriptionView } from '@rajyarank/contracts';
import { FeaturePaused } from '@/components/FeaturePaused';
import { Alert } from '@rajyarank/ui';
import { MyPlan } from '@/components/MyPlan';
import { PlanShop } from '@/components/PlanShop';
import { getPlanExams } from '@/lib/site';
import SelfLearningPlansClient from './plans-client';

export const dynamic = 'force-dynamic';

export default async function SelfLearningPlansPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ plan?: string; months?: string; paid?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  const picked = searchParams.plan ? `?${new URLSearchParams({ plan: searchParams.plan, months: searchParams.months ?? '1' })}` : '';
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/plans${picked}`)}`);

  const [plans, mine] = await Promise.all([
    apiFetchServer<StudentSubscriptionPlanView[]>('/self-learning/plans', cookie),
    apiFetchServer<MyStudentSubscriptionView | null>('/self-learning/plans/mine', cookie),
  ]);

  if (!isPaused(me, 'one_student_plan')) {
    const paused = isPaused(me, 'self_learning');
    const access = me.planAccess;
    // With only Pro or Plus there is no plan card here; the account page has it.
    const card = mine || (access && access.state !== 'ACTIVE');
    const exams = paused ? [] : await getPlanExams();
    return (
      <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('प्लान', 'Plans')} planNotice={false}>
        <Breadcrumbs items={[{ label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` }, { label: L('प्लान', 'Plans') }]} />
        <h1 className="font-display mb-1 text-2xl font-extrabold text-site-ink">{L('प्लान', 'Plans')}</h1>
        <p className="mb-5 text-sm text-site-body">{L('स्कूल और परीक्षा, दोनों के लिए एक ही सूची। जो कीमत दिखती है, वही पूरा भुगतान है।', 'One list for school and exams. The price you see is all you pay.')}</p>
        {searchParams.paid && mine ? <div className="mb-5"><Alert tone="success">{L('भुगतान हो गया। धन्यवाद।', 'Payment received. Thank you.')}</Alert></div> : null}
        <WaitingForParent me={me} locale={locale} />
        {card ? (
          <section className="mb-6 rounded-xl border border-site-rule bg-white p-5">
            <h2 className="mb-2 text-xs font-extrabold text-site-body">{L('मेरा प्लान', 'My plan')}</h2>
            <MyPlan mine={mine} access={access} locale={locale} />
          </section>
        ) : null}
        {isPaused(me, 'family_plan') || mine?.family ? null : (
          <p className="mb-5 text-sm text-site-body">{L('अभिभावक के पास परिवार प्लान है? ', 'Does a parent have a Family plan? ')}<Link href={`/${locale}/join-family`} className="inline-flex min-h-[44px] items-center font-extrabold text-site-sky-ink underline">{L('उससे जुड़ें', 'Join it')}</Link></p>
        )}
        {paused
          ? <FeaturePaused locale={locale} title={L('प्लान खरीदना', 'Buying a plan')} backHref={`/${locale}/dashboard`} backLabel={L('डैशबोर्ड पर जाएँ', 'Go to dashboard')} />
          : <PlanShop plans={plans ?? []} exams={exams} mine={mine} access={access} locale={locale} loggedIn isMinor={me.isMinor} start={searchParams} />}
      </StudentShell>
    );
  }

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सेल्फ-लर्निंग प्लान', 'Self-learning plans')}>
      <Breadcrumbs
        items={[
          { label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` },
          { label: L('सेल्फ़-लर्निंग', 'Self-learning'), href: `/${locale}/self-learning/start` },
          { label: L('प्लान', 'Plans') },
        ]}
      />
      <div>
        <div className="mb-6">
          <h1 className="font-display text-xl font-extrabold text-site-ink">{L('सेल्फ-लर्निंग प्लान', 'Self-learning plans')}</h1>
          <p className="mt-1 text-sm text-site-body">
            {L('हर प्लान में पाठ खुले रहते हैं — फ़र्क़ सिर्फ़ रोज़ाना RajyaRank AI ट्यूटर से पूछे जा सकने वाले सवालों की संख्या में है।', 'Lessons stay open on every plan — the only difference is how many questions you can ask RajyaRank AI Tutor each day.')}
          </p>
        </div>
        <WaitingForParent me={me} locale={locale} />
        {/* While paused, someone with a plan can still see and cancel it. */}
        {isPaused(me, 'self_learning') && !mine ? (
          <FeaturePaused locale={locale} title={L('सेल्फ़-लर्निंग', 'Self-learning')} backHref={`/${locale}/dashboard`} backLabel={L('डैशबोर्ड पर जाएँ', 'Go to dashboard')} />
        ) : (
        <SelfLearningPlansClient plans={isPaused(me, 'self_learning') ? [] : (plans ?? [])} initialMine={mine ?? null} locale={locale} />
        )}
      </div>
    </StudentShell>
  );
}
