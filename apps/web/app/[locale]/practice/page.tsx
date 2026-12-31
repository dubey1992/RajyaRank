import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { studentMenu, studentMenuShows } from '@rajyarank/contracts';
import type { CustomTopicView, PersonalQuizView, StudentPaperView, StudentPyqPaperListItem, StudentTestListItem, WeakTopic } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { PracticeTabs, type PracticeDueRetest } from '@/components/PracticeTabs';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return { title: resolveLocale((await props.params).locale) === 'hi' ? 'अभ्यास' : 'Practice', robots: { index: false } };
}

interface RevisionResponse {
  bookmarked: { lessonId: string }[];
  inProgress: { lessonId: string }[];
  dueRetests: PracticeDueRetest[];
}

/** RV-06: the phone bottom bar's "Practice" tab — My tests / Revision /
 *  Past papers as one page with 3 sub-tabs (a 4th, institute-only "Tests"
 *  tab/section), matching the Practice board. Wider screens keep using the
 *  side menu's own separate pages (/my-quizzes, /revision, /pyq, /my-papers,
 *  /tests); this route exists for the phone tab bar. */
export default async function PracticePage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/practice`)}`);

  const showTests = studentMenu(me).tests && studentMenuShows(me.studentMenuVisibleKeys, 'tests');
  const [quizzes, quizTopics, weak, revision, pyqPapers, myPapers, tests] = await Promise.all([
    apiFetchServer<PersonalQuizView[]>('/student/my-quizzes', cookie),
    apiFetchServer<CustomTopicView[]>('/student/study-plan/custom-topics', cookie),
    apiFetchServer<WeakTopic[]>('/student/weak-topics', cookie),
    apiFetchServer<RevisionResponse>('/student/revision', cookie),
    apiFetchServer<StudentPyqPaperListItem[]>('/student/pyq-papers', cookie),
    apiFetchServer<StudentPaperView[]>('/student/my-papers', cookie),
    showTests ? apiFetchServer<StudentTestListItem[]>('/student/tests', cookie) : Promise.resolve([]),
  ]);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('अभ्यास', 'Practice')}>
      <PracticeTabs
        locale={locale}
        quizzes={quizzes ?? []}
        quizTopics={quizTopics ?? []}
        dueRetests={revision?.dueRetests ?? []}
        weakCount={weak?.length ?? 0}
        pyqPapers={pyqPapers ?? []}
        myPapers={myPapers ?? []}
        showTests={showTests}
        visibleKeys={me.studentMenuVisibleKeys}
        tests={tests ?? []}
        tutorPaused={isPaused(me, 'student_tutor')}
        aiTestsOn={!isPaused(me, 'ai_tests')}
      />
    </StudentShell>
  );
}
