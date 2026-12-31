import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { StudyGoals, SyllabusDraftView, TutorStatusView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { FeaturePaused } from '@/components/FeaturePaused';
import { AskBirthDate } from '@/components/AskBirthDate';
import { ParentConsentGate } from '@/components/ParentConsentGate';
import { TutorOff, type TutorHelp } from '@/components/TutorOff';
import { PlanPaused } from '@/components/PlanPaused';
import { TutorChat } from '@/components/TutorChat';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  return { title: resolveLocale(params.locale) === 'hi' ? 'RajyaRank AI ट्यूटर' : 'RajyaRank AI Tutor', robots: { index: false } };
}

/** Free-form AI tutor chat for every student, with no plan or placement test
 *  needed. The topic-by-topic version lives at /self-learning/session. */
export default async function TutorPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ ask?: string; back?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  // Only ever a path on this same site (RV-05's "Back to the lesson" chip,
  // set by TopicSession's own link here) — never followed if it isn't.
  const backHref = searchParams.back?.startsWith(`/${locale}/`) ? searchParams.back : null;
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/tutor`)}`);
  const paused = isPaused(me, 'student_tutor');
  const status = await apiFetchServer<TutorStatusView>('/agent/tutor-status', cookie);

  const steps: TutorHelp = { hasInstitute: Boolean(me.orgId), expertsPaused: isPaused(me, 'expert_doubts'), mySubjects: !isPaused(me, 'my_subjects') };
  const help = isPaused(me, 'tutor_off_help') ? null : steps;
  const off = paused ? 'paused' : status?.off;

  const plans = !isPaused(me, 'tutor_syllabus') && !isPaused(me, 'my_subjects');
  const unsaved = plans && !off ? await apiFetchServer<SyllabusDraftView>('/student/syllabus-drafts/latest', cookie) : null;
  // So the tutor's starter questions suit a school student instead of
  // always assuming a government-exam one (RV-03 part 6).
  const goals = !off ? await apiFetchServer<StudyGoals>('/student/profile/goals', cookie) : null;

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')} planNotice={!me.planAccess?.paused}>
      {off && help ? <TutorOff locale={locale} reason={off} {...help} /> : paused ? <FeaturePaused locale={locale} title={L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')} backHref={`/${locale}/dashboard`} backLabel={L('डैशबोर्ड पर जाएँ', 'Go to dashboard')} /> : me.planAccess?.paused ? <PlanPaused locale={locale} wasPaid={me.planAccess.state === 'ENDED'} tutor /> : me.ageUnknown && !isPaused(me, 'tutor_parent_consent') ? <AskBirthDate locale={locale} /> : me.parentConsentNeeded ? <ParentConsentGate locale={locale} help={isPaused(me, 'parent_link') ? null : steps} /> : (
      <div className="mx-auto max-w-3xl">
        <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{L('RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor')}</h1>
        <p className="mb-4 mt-1 text-sm text-muted">{L('अपनी पढ़ाई का कोई भी सवाल पूछें और तुरंत जवाब पाएँ।', 'Ask any question about your studies and get an answer right away.')}</p>
        <TutorChat
          locale={locale}
          userId={me.userId}
          help={help}
          steps={steps}
          backHref={backHref}
          canCheck={!isPaused(me, 'tutor_check_this')}
          canFlag={!isPaused(me, 'tutor_feedback')}
          plans={plans}
          unsaved={unsaved}
          ways={{ photos: !isPaused(me, 'tutor_photos'), voice: !isPaused(me, 'tutor_voice'), readAloud: !isPaused(me, 'tutor_read_aloud') }}
          initialStatus={status}
          initialDraft={searchParams.ask === 'retest' ? L('मेरा बाकी पुनः-परीक्षण शुरू करें।', 'Start the re-test I have due.') : ''}
          draftRetry={!isPaused(me, 'tutor_draft_retry')}
          classLevel={goals?.classLevel ?? null}
        />
        {me.parentSees && !isPaused(me, 'parent_link') ? (
          <p className="mt-3 text-xs text-muted">
            {me.parentSees === 'CHATS'
              ? L('आपके अभिभावक आपके टॉपिक, समय, सवालों की गिनती और यहाँ की बातचीत देख सकते हैं।', 'Your parent can see your topics, time spent, number of questions and the chats here.')
              : L('आपके अभिभावक आपके टॉपिक, समय और सवालों की गिनती देख सकते हैं, यहाँ की बातचीत नहीं।', 'Your parent can see your topics, time spent and number of questions, but not the chats here.')}
          </p>
        ) : null}
      </div>
      )}
    </StudentShell>
  );
}
