import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { ExamLink } from '@/components/ExamLink';
import { StudentShell } from '@/components/StudentShell';
import { StudyPlanWeekView } from '@/components/StudyPlanWeekView';
import type { CustomTopicView, StudyGoals, MyExamView, StudyPlanAccessStatus, StudyPlanDay } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function StudyPlanPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  // Carries a brand-new student straight back here after signup/login — the
  // WhatsApp-link entry point into this whole flow.
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/study-plan`)}`);

  const [week, goals, topics, accessStatus, goal] = await Promise.all([
    apiFetchServer<StudyPlanDay[]>('/student/study-plan/week', cookie),
    apiFetchServer<StudyGoals>('/student/profile/goals', cookie),
    apiFetchServer<CustomTopicView[]>('/student/study-plan/custom-topics', cookie),
    apiFetchServer<StudyPlanAccessStatus>('/student/study-plan/access-status', cookie),
    isPaused(me, 'any_exam') || isPaused(me, 'my_subjects') ? null : apiFetchServer<MyExamView>('/student/my-exam', cookie),
  ]);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('स्टडी प्लान', 'Study plan')}>
      <div className={`mb-6 ${hi ? '' : 'font-body'}`}>
        <h1 className={`text-[27px] font-extrabold tracking-tight text-site-ink md:text-[32px] ${hi ? '' : 'font-display'}`}>{L('स्टडी प्लान', 'Study plan')}</h1>
        <p className="mt-1 text-sm leading-[1.6] text-site-body">{L('आपकी दैनिक अध्ययन योजना — प्रगति को ट्रैक करें और कमज़ोर विषयों पर ध्यान दें।', 'Your day-by-day study plan — track progress and focus on weak topics.')}</p>
      </div>
      <ExamLink locale={locale} exam={goal?.exam} />
      {week ? (
        <StudyPlanWeekView
          initial={week}
          initialGoals={goals}
          initialTopics={topics ?? []}
          initialAccessStatus={accessStatus}
          mySubjects={!isPaused(me, 'my_subjects')}
          sessions={!isPaused(me, 'topic_sessions') && !isPaused(me, 'self_learning')}
          locale={locale}
        />
      ) : (
        <p className="text-sm text-muted">{L('योजना लोड नहीं हो सकी।', 'Could not load your plan.')}</p>
      )}
    </StudentShell>
  );
}
