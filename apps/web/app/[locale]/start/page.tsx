import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import type { StudentStartView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { StartClient, type StartStep } from './StartClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const params = await props.params;
  return { title: resolveLocale(params.locale) === 'hi' ? 'शुरू करें' : 'Get started', robots: { index: false } };
}

/** The first screen after sign-up (OL-02). `?for=school` opens the class, or
 *  what to do next once a class is saved. `?edit=school|exam` changes an answer. */
export default async function StartPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ for?: string; edit?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const cookie = (await cookies()).toString();
  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/start`)}`);
  if (isPaused(me, 'simple_start')) redirect(`/${locale}/dashboard`);
  const saved = await apiFetchServer<StudentStartView>('/student/start', cookie);
  if (!saved) notFound();

  const edit = searchParams.edit === 'school' || searchParams.edit === 'exam' ? searchParams.edit : null;
  const first: StartStep = edit ?? (searchParams.for === 'school' ? (saved.classLevel ? 'next' : 'school') : 'choose');
  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('शुरू करें', 'Get started')}>
      <StartClient
        key={first}
        locale={locale}
        first={first}
        initial={saved}
        placementOpen={!isPaused(me, 'self_learning')}
        tutorOpen={!isPaused(me, 'student_tutor')}
        mySubjects={!isPaused(me, 'my_subjects')}
        anyExam={!isPaused(me, 'any_exam') && !isPaused(me, 'my_subjects')}
        hasInstitute={Boolean(me.orgId)}
      />
    </StudentShell>
  );
}
