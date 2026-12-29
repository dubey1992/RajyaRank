import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { PersonalQuizDetail } from '@/components/PersonalQuizDetail';
import type { PersonalQuizDetail as PersonalQuizDetailType } from '@rajyarank/contracts';

export const dynamic = 'force-dynamic';

export default async function MyQuizDetailPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/my-quizzes/${params.id}`)}`);

  const quiz = await apiFetchServer<PersonalQuizDetailType>(`/student/my-quizzes/${params.id}`, cookie);
  if (!quiz) notFound();

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={quiz.title}>
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{quiz.title}</h1>
          {quiz.madeByAi ? <span className="rounded-full bg-[#f1e9ff] px-2.5 py-1 text-[11px] font-black text-[#7c3aed]">{L('RajyaRank AI द्वारा बनाया गया', 'Made by RajyaRank AI')}</span> : null}
        </div>
      </div>
      <PersonalQuizDetail initial={quiz} locale={locale} />
    </StudentShell>
  );
}
