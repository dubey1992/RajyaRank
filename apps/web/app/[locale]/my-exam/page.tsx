import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { studentMenu, type MyExamView, type TutorStatusView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused, photoGate } from '@/lib/student';
import { MyExam } from '@/components/MyExam';
import { StudentShell } from '@/components/StudentShell';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  return { title: resolveLocale(params.locale) === 'hi' ? 'मेरी परीक्षा' : 'My exam', robots: { index: false } };
}

/** A syllabus and a plan for any exam (OL-09), even one RajyaRank doesn't have. */
export default async function MyExamPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/my-exam`)}`);
  if (isPaused(me, 'any_exam') || isPaused(me, 'my_subjects')) redirect(`/${locale}/study-plan`);
  const [view, tutor] = await Promise.all([apiFetchServer<MyExamView>('/student/my-exam', cookie), apiFetchServer<TutorStatusView>('/agent/tutor-status', cookie)]);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('मेरी परीक्षा', 'My exam')}>
      {view ? (
        <MyExam
          locale={locale}
          initial={view}
          gate={photoGate(me, tutor)}
          drafts={!isPaused(me, 'tutor_syllabus')}
          tests={studentMenu(me).tests}
          changeHref={isPaused(me, 'simple_start') ? `/${locale}/study-plan` : `/${locale}/start?edit=exam`}
        />
      ) : (
        <p className="text-sm text-muted">{L('यह पेज नहीं खुल सका। फिर से खोलें।', 'This page couldn’t be loaded. Reload it.')}</p>
      )}
    </StudentShell>
  );
}
