import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { MyExamView, MySubjectsView, TutorStatusView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused, photoGate } from '@/lib/student';
import { ExamLink } from '@/components/ExamLink';
import { StudentShell } from '@/components/StudentShell';
import { MySubjects } from '@/components/MySubjects';
import { learnUpdatesOf, type CurrentAffairItem, type ExamNoticeItem } from '@/lib/learn-updates';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  return { title: resolveLocale(params.locale) === 'hi' ? 'मेरे विषय' : 'My subjects', robots: { index: false } };
}

/** The student's own syllabus (OL-03): typed, spoken, or read from a photo. */
export default async function MySubjectsPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ add?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/my-subjects`)}`);
  if (isPaused(me, 'my_subjects')) redirect(`/${locale}/study-plan`);
  const [saved, tutor, goal, affairs, notices] = await Promise.all([
    apiFetchServer<MySubjectsView>('/student/my-subjects', cookie),
    apiFetchServer<TutorStatusView>('/agent/tutor-status', cookie),
    isPaused(me, 'any_exam') ? null : apiFetchServer<MyExamView>('/student/my-exam', cookie),
    apiFetchServer<CurrentAffairItem[]>('/student/current-affairs', cookie),
    apiFetchServer<ExamNoticeItem[]>('/student/exam-notices', cookie),
  ]);

  // Only the photo uses the AI, so only the photo waits for any of these.
  const gate = photoGate(me, tutor);
  const add = searchParams.add === 'photo' || searchParams.add === 'type' ? searchParams.add : null;
  const updates = learnUpdatesOf(affairs ?? [], notices ?? [], me.studentMenuVisibleKeys);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('मेरे विषय', 'My subjects')}>
      <ExamLink locale={locale} exam={goal?.exam} />
      {saved ? (
        <MySubjects locale={locale} initial={saved} gate={gate} voice={!isPaused(me, 'voice_typing')} first={add} sessions={!isPaused(me, 'topic_sessions') && !isPaused(me, 'self_learning')} updates={updates} />
      ) : (
        <p className="text-sm text-muted">{L('आपके विषय नहीं खुल सके। पेज फिर से खोलें।', 'Your subjects couldn’t be loaded. Reload the page.')}</p>
      )}
    </StudentShell>
  );
}
