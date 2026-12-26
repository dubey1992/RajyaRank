import { cookies } from 'next/headers';
import type { PlanExamChoice, PlanStudentsOverview, PlanStudentsPage, StudentSubscriptionPlanView } from '@rajyarank/contracts';
import { AccessDenied } from '@/components/AccessDenied';
import { Shell } from '@/components/Shell';
import { StudentPlansBoard } from '@/components/StudentPlansBoard';
import { apiFetchServer } from '@/lib/api';
import { getMeOrRedirect } from '@/lib/auth';
import { resolveLocale } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export default async function StudentPlansPage(props: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await props.params).locale);
  const hi = locale === 'hi';
  const me = await getMeOrRedirect(locale);
  const title = hi ? 'छात्र प्लान' : 'Student Plans';
  // Super Admin only, as on Independent Students. The API checks it too.
  if (!me.roleKeys.includes('SUPER_ADMIN')) {
    return <Shell me={me} locale={locale} title={title}><AccessDenied locale={locale} /></Shell>;
  }
  const cookie = (await cookies()).toString();
  const [overview, page, plans, exams] = await Promise.all([
    apiFetchServer<PlanStudentsOverview>('/admin/plan-students/overview', cookie),
    apiFetchServer<PlanStudentsPage>('/admin/plan-students', cookie),
    apiFetchServer<StudentSubscriptionPlanView[]>('/admin/student-plans/settings', cookie),
    apiFetchServer<PlanExamChoice[]>('/admin/plan-students/exams', cookie),
  ]);
  return (
    <Shell me={me} locale={locale} title={title}>
      <p className="mb-4 max-w-2xl text-sm text-muted">{hi ? 'बिना संस्थान वाले छात्रों के मुफ़्त दिन, प्लान, नवीनीकरण और भुगतान।' : 'Free days, plans, renewals and payments of students without an institute.'}</p>
      {overview && page ? (
        <StudentPlansBoard overview={overview} initial={page} plans={plans ?? []} exams={exams ?? []} locale={locale} />
      ) : (
        <p role="alert" className="rounded-lg border border-line bg-white p-6 text-sm text-ink">{hi ? 'यह पेज अभी नहीं खुला। कुछ मिनट बाद पेज को फिर से लोड करें।' : 'This page didn’t open. Reload it in a few minutes.'}</p>
      )}
    </Shell>
  );
}
