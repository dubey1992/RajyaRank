import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { CustomTopicView, LiveClassView, MySubjectsView, StudentCourseSummary, StudyGoals, StudyPlanAccessStatus, StudyPlanDay } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { LearnTabs } from '@/components/LearnTabs';
import { learnUpdatesOf, type CurrentAffairItem, type ExamNoticeItem } from '@/lib/learn-updates';
import type { CourseListItem } from '@/lib/courses';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return { title: resolveLocale((await props.params).locale) === 'hi' ? 'पढ़ाई' : 'Learn', robots: { index: false } };
}

/** RV-04: the phone bottom bar's "Learn" tab — My subjects / Study plan /
 *  Courses as one page with 3 sub-tabs, matching the Subjects board. Wider
 *  screens keep using the side menu's own separate pages (/my-subjects,
 *  /study-plan, /my-courses); this route exists for the phone tab bar. */
export default async function LearnPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/learn`)}`);

  const [subjects, affairs, notices, planDays, planGoals, planCustomTopics, planAccessStatus, courses, liveClasses, wishlist] = await Promise.all([
    apiFetchServer<MySubjectsView>('/student/my-subjects', cookie),
    apiFetchServer<CurrentAffairItem[]>('/student/current-affairs', cookie),
    apiFetchServer<ExamNoticeItem[]>('/student/exam-notices', cookie),
    apiFetchServer<StudyPlanDay[]>('/student/study-plan/week', cookie),
    apiFetchServer<StudyGoals>('/student/profile/goals', cookie),
    apiFetchServer<CustomTopicView[]>('/student/study-plan/custom-topics', cookie),
    apiFetchServer<StudyPlanAccessStatus>('/student/study-plan/access-status', cookie),
    apiFetchServer<StudentCourseSummary[]>('/student/courses', cookie),
    apiFetchServer<LiveClassView[]>('/student/live-classes/upcoming', cookie),
    apiFetchServer<CourseListItem[]>('/student/wishlist', cookie),
  ]);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('पढ़ाई', 'Learn')}>
      {planDays ? (
        <LearnTabs
          locale={locale}
          topics={subjects?.topics ?? []}
          updates={learnUpdatesOf(affairs ?? [], notices ?? [], me.studentMenuVisibleKeys)}
          planDays={planDays}
          planGoals={planGoals}
          planCustomTopics={planCustomTopics ?? []}
          planAccessStatus={planAccessStatus}
          mySubjects={!isPaused(me, 'my_subjects')}
          sessions={!isPaused(me, 'topic_sessions') && !isPaused(me, 'self_learning')}
          courses={courses ?? []}
          liveCount={liveClasses?.length ?? 0}
          savedCount={wishlist?.length ?? 0}
          visibleKeys={me.studentMenuVisibleKeys}
        />
      ) : (
        <p className="text-sm text-site-body">{L('लोड नहीं हो सका। पेज फिर से खोलें।', 'Could not load. Reload the page.')}</p>
      )}
    </StudentShell>
  );
}
