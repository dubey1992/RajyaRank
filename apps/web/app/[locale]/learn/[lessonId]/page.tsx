import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect, notFound } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { PlanPaused } from '@/components/PlanPaused';
import { LessonPlayer } from './player';

export const dynamic = 'force-dynamic';

interface LessonDetail {
  lessonId: string;
  lessonType: string;
  freePreview: boolean;
  title: { hi?: string; en?: string };
  summary: { hi?: string; en?: string };
  accessible: boolean;
  /** It opens with a plan, and the student's has ended. */
  planEnded?: boolean;
  progress: { status: string; percentComplete: number; videoPositionSeconds: number } | null;
  bookmarked: boolean;
}

export default async function LearnPage(props: { params: Promise<{ locale: string; lessonId: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  // `me` already proved the session is valid — a failed lesson fetch here is
  // never an auth problem (it's a 404/403/500 from a stale, deleted, or
  // inaccessible lesson id), so it must not send an already-logged-in student
  // back to the login screen. That previously made a broken lesson link look
  // exactly like a forced logout.
  const lesson = await apiFetchServer<LessonDetail>(`/student/lessons/${params.lessonId}`, cookie);
  if (!lesson) notFound();

  const title = (hi ? lesson.title.hi : lesson.title.en) ?? lesson.title.en ?? lesson.title.hi ?? '';
  const summary = (hi ? lesson.summary?.hi : lesson.summary?.en) ?? '';

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('पाठ', 'Lesson')} planNotice={!lesson.planEnded}>
      {/* Breadcrumb */}
      <nav className="mb-3 flex flex-wrap items-center gap-2 text-xs text-site-body">
        <Link href={`/${locale}/dashboard`} className="font-bold text-site-saffron-deep">{L('डैशबोर्ड', 'Dashboard')}</Link>
        <span>›</span>
        <Link href={`/${locale}/my-courses`} className="font-bold text-site-saffron-deep">{L('मेरे कोर्स', 'My Courses')}</Link>
        <span>›</span>
        <span className="truncate">{title}</span>
      </nav>

      <div className="mb-4 flex flex-col justify-between gap-3 md:flex-row md:items-start">
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-site-ink">{title}</h1>
        {lesson.freePreview ? (
          <span className="inline-flex self-start rounded-full bg-site-mint px-2.5 py-1 text-xs font-black text-site-mint-ink">{L('मुफ़्त प्रीव्यू', 'FREE PREVIEW')}</span>
        ) : null}
      </div>

      {lesson.planEnded ? <PlanPaused locale={locale} heading="h2" wasPaid={me.planAccess?.state === 'ENDED'} /> : <LessonPlayer
        lessonId={lesson.lessonId}
        lessonType={lesson.lessonType}
        accessible={lesson.accessible}
        locale={locale}
        title={title}
        summary={summary}
        initialProgress={lesson.progress?.percentComplete ?? 0}
        initialVideoPositionSeconds={lesson.progress?.videoPositionSeconds ?? 0}
        initialBookmarked={lesson.bookmarked}
      />}
    </StudentShell>
  );
}
