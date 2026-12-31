import { cookies } from 'next/headers';
import type { CourseChangeView } from '@rajyarank/contracts';
import { AccessDenied } from '@/components/AccessDenied';
import { CourseSuggestions } from '@/components/CourseSuggestions';
import { Shell } from '@/components/Shell';
import { apiFetchServer } from '@/lib/api';
import { getMeOrRedirect } from '@/lib/auth';
import { resolveLocale } from '@/lib/i18n';
import { can, isPaused } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

export default async function CourseSuggestionsPage(props: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await props.params).locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('कोर्स के सुझाव', 'Course Suggestions');
  if (!can(me, 'course.manage') || me.orgId) return <Shell me={me} locale={locale} title={title}><AccessDenied locale={locale} permission="course.manage" /></Shell>;

  const off = isPaused(me, 'shared_course_changes');
  const rows = off ? null : await apiFetchServer<CourseChangeView[]>('/admin/course-suggestions', (await cookies()).toString());
  return (
    <Shell me={me} locale={locale} title={title}>
      {rows ? (
        <>
          <p className="mb-4 max-w-3xl text-sm text-muted">{L('RajyaRank के अपने कोर्स के लिए संस्थानों के सुझाव। जब तक आप मंज़ूर नहीं करते, कोर्स में कुछ नहीं बदलता।', 'Institutes’ suggestions for RajyaRank’s own courses. Nothing on a course changes until you approve it.')}</p>
          <CourseSuggestions initial={rows} locale={locale} />
        </>
      ) : (
        <p role="alert" className="max-w-2xl rounded-lg border border-line bg-white p-6 text-sm text-ink">
          {off ? L('यह पेज अभी बंद है। इसे खोलने के लिए Super Admin से "साझा कोर्स में बदलाव के सुझाव" स्विच चालू करने को कहें।', 'This page is off. To open it, ask a Super Admin to turn on the “Suggest changes to shared courses” switch.')
            : L('यह सूची अभी नहीं खुली। कुछ मिनट बाद फिर कोशिश करें।', 'This list didn’t open. Please try again in a few minutes.')}
        </p>
      )}
    </Shell>
  );
}
