import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { WaitingForParent } from '@/components/WaitingForParent';
import { StudentShell } from '@/components/StudentShell';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import type { StudentSubscriptionPlanView, MyStudentSubscriptionView } from '@rajyarank/contracts';
import { FeaturePaused } from '@/components/FeaturePaused';
import SelfLearningPlansClient from './plans-client';

export const dynamic = 'force-dynamic';

export default async function SelfLearningPlansPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = cookies().toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/plans`)}`);

  const [plans, mine] = await Promise.all([
    apiFetchServer<StudentSubscriptionPlanView[]>('/self-learning/plans', cookie),
    apiFetchServer<MyStudentSubscriptionView | null>('/self-learning/plans/mine', cookie),
  ]);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सेल्फ-लर्निंग प्लान', 'Self-learning plans')} hasInstitute={Boolean(me.orgId)}>
      <Breadcrumbs
        items={[
          { label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` },
          { label: L('सेल्फ़-लर्निंग', 'Self-learning'), href: `/${locale}/self-learning/start` },
          { label: L('प्लान', 'Plans') },
        ]}
      />
      <div className="mx-auto max-w-md">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold text-navy-950">{L('सेल्फ-लर्निंग प्लान', 'Self-learning plans')}</h1>
          <p className="mt-1 text-sm text-muted">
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
