import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { StudyPlanDay, TutorStatusView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import { FeaturePaused } from '@/components/FeaturePaused';
import { AskBirthDate } from '@/components/AskBirthDate';
import { ParentConsentGate } from '@/components/ParentConsentGate';
import { TutorOff, type TutorHelp } from '@/components/TutorOff';
import { PlanPaused } from '@/components/PlanPaused';
import { TopicSession } from '@/components/TopicSession';
import { topicHref, type TopicRef } from '@/lib/topic-session';
import SelfLearningSessionClient from './session-client';

export const dynamic = 'force-dynamic';

export default async function SelfLearningSessionPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ own?: string; topic?: string; skip?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/session`)}`);

  const help: TutorHelp | null = isPaused(me, 'tutor_off_help') ? null : { hasInstitute: Boolean(me.orgId), expertsPaused: isPaused(me, 'expert_doubts'), mySubjects: !isPaused(me, 'my_subjects') };
  const off = !help || isPaused(me, 'self_learning') ? null : isPaused(me, 'student_tutor') ? 'paused' : (await apiFetchServer<TutorStatusView>('/agent/tutor-status', cookie))?.off;

  // Learn, Examples, Practice, Check (OL-05). Without a topic, today's next one.
  const sessions = !isPaused(me, 'topic_sessions') && !isPaused(me, 'self_learning');
  const { own, topic: rrTopic, skip } = searchParams;
  const topic: TopicRef | null = !sessions ? null : own ? { customTopicId: own } : rrTopic ? { topicId: rrTopic } : null;
  const ended = me.planAccess?.paused && !isPaused(me, 'self_learning');
  if (sessions && !topic && !ended) {
    const today = await apiFetchServer<StudyPlanDay>('/student/study-plan/today', cookie);
    const refs = (today?.items ?? []).flatMap((it): TopicRef[] => {
      if (it.status !== 'PENDING') return [];
      if (it.kind === 'WEAK_TOPIC_DRILL' && it.topicId) return [{ topicId: it.topicId }];
      return it.kind === 'CUSTOM' && it.customTopicId && !isPaused(me, 'my_subjects') ? [{ customTopicId: it.customTopicId }] : [];
    });
    const next = refs.find((r) => (r.customTopicId ?? r.topicId) !== skip);
    if (next) redirect(topicHref(locale, next));
    if (refs.length) redirect(`/${locale}/study-plan`);
  }
  const offHelp: TutorHelp = help ?? { hasInstitute: Boolean(me.orgId), expertsPaused: isPaused(me, 'expert_doubts'), mySubjects: !isPaused(me, 'my_subjects') };
  // With a topic open, "off" still shows its RajyaRank lesson and what was
  // written before, but never before a child's parent has agreed.
  const waitsForParent = Boolean(me.parentConsentNeeded || (me.ageUnknown && !isPaused(me, 'tutor_parent_consent')));

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सेशन', 'Session')} hasInstitute={Boolean(me.orgId)} planNotice={!ended}>
      <Breadcrumbs
        items={[
          { label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` },
          { label: L('सेल्फ़-लर्निंग', 'Self-learning'), href: `/${locale}/self-learning/start` },
          { label: L('सेशन', 'Session') },
        ]}
      />
      {ended ? (
        <PlanPaused locale={locale} wasPaid={me.planAccess?.state === 'ENDED'} tutor />
      ) : topic && !waitsForParent && (off || !isPaused(me, 'student_tutor')) ? (
        <TopicSession key={own ?? rrTopic} locale={locale} topic={topic} off={off ?? null} help={offHelp} readAloud={!isPaused(me, 'tutor_read_aloud')} />
      ) : off && help ? (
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
