import { cookies } from 'next/headers';
import { resolveLocale } from '@/lib/i18n';
import { getMeOrRedirect } from '@/lib/auth';
import { apiFetchServer } from '@/lib/api';
import { can, isPaused } from '@/lib/permissions';
import { Shell } from '@/components/Shell';
import { AccessDenied } from '@/components/AccessDenied';
import { CourseStudioShell } from '@/components/course-studio/CourseStudioShell';

export const dynamic = 'force-dynamic';

interface Ref { id: string; code: string; nameHi: string; nameEn: string }

export default async function NewCourseStudioPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'नया कोर्स स्टूडियो' : 'New Course Studio';

  if (!can(me, 'course.manage')) {
    return (
      <Shell me={me} locale={locale} title={title}>
        <AccessDenied locale={locale} permission="course.manage" />
      </Shell>
    );
  }

  const cookie = (await cookies()).toString();
  const [states, exams] = await Promise.all([
    apiFetchServer<Ref[]>('/states', cookie),
    apiFetchServer<Ref[]>('/exams?school=1', cookie),
  ]);

  return (
    <Shell me={me} locale={locale} title={title}>
      <CourseStudioShell
        mode="create"
        locale={locale}
        isInstitute={!!me.orgId}
        canChooseAudience={!isPaused(me, 'live_class_audience')}
        states={states ?? []}
        exams={exams ?? []}
        // NEXT_PUBLIC_ deliberately, not WEB_PUBLIC_URL — see the comment in
        // studio/[id]/page.tsx.
        webPublicUrl={process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'}
      />
    </Shell>
  );
}
