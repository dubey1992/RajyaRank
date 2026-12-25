import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { TutorStatusView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { FeaturePaused } from '@/components/FeaturePaused';
import { AskBirthDate } from '@/components/AskBirthDate';
import { ParentConsentGate } from '@/components/ParentConsentGate';
import { TutorOff, type TutorHelp } from '@/components/TutorOff';
import SelfLearningSessionClient from './session-client';

export const dynamic = 'force-dynamic';

export default async function SelfLearningSessionPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = cookies().toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/session`)}`);

  const help: TutorHelp | null = isPaused(me, 'tutor_off_help') ? null : { hasInstitute: Boolean(me.orgId), expertsPaused: isPaused(me, 'expert_doubts'), mySubjects: !isPaused(me, 'my_subjects') };
  const off = !help || isPaused(me, 'self_learning') ? null : isPaused(me, 'student_tutor') ? 'paused' : (await apiFetchServer<TutorStatusView>('/agent/tutor-status', cookie))?.off;

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सेशन', 'Session')} hasInstitute={Boolean(me.orgId)}>
      <Breadcrumbs
        items={[
          { label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` },
          { label: L('सेल्फ़-लर्निंग', 'Self-learning'), href: `/${locale}/self-learning/start` },
          { label: L('सेशन', 'Session') },
        ]}
      />
      {off && help ? (
        <TutorOff locale={locale} reason={off} {...help} />
      ) : isPaused(me, 'self_learning') || isPaused(me, 'student_tutor') ? (
        <FeaturePaused locale={locale} title={isPaused(me, 'self_learning') ? L('सेल्फ़-लर्निंग', 'Self-learning') : L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')} backHref={`/${locale}/dashboard`} backLabel={L('डैशबोर्ड पर जाएँ', 'Go to dashboard')} />
      ) : me.ageUnknown && !isPaused(me, 'tutor_parent_consent') ? (
        <AskBirthDate locale={locale} />
      ) : me.parentConsentNeeded ? (
        <ParentConsentGate locale={locale} />
      ) : (
        <SelfLearningSessionClient help={help} mySubjects={!isPaused(me, 'my_subjects')} ways={{ photos: !isPaused(me, 'tutor_photos'), voice: !isPaused(me, 'tutor_voice'), readAloud: !isPaused(me, 'tutor_read_aloud') }} />
      )}
    </StudentShell>
  );
}
