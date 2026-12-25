import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { StudentStartView } from '@rajyarank/contracts';
import { apiFetchServer } from '@/lib/api';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { FeaturePaused } from '@/components/FeaturePaused';
import SelfLearningStartForm from './start-form';

export const dynamic = 'force-dynamic';

export default async function SelfLearningStartPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ test?: string }> }) {
  const params = await props.params;
  const searchParams = await props.searchParams;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/start`)}`);

  // With the simple start on (OL-02), only the placement test is left here.
  let test: { targetExamId: string; dateOfBirth: string } | undefined;
  if (!isPaused(me, 'simple_start') && !isPaused(me, 'self_learning')) {
    const saved = searchParams.test === '1' ? await apiFetchServer<StudentStartView>('/student/start', cookie) : null;
    if (!saved?.placementExamId || !saved.dateOfBirth) redirect(`/${locale}/start?for=school`);
    test = { targetExamId: saved.placementExamId, dateOfBirth: saved.dateOfBirth };
  }

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सेल्फ़-लर्निंग', 'Self-learning')} hasInstitute={Boolean(me.orgId)}>
      {isPaused(me, 'self_learning') ? <FeaturePaused locale={locale} title={L('सेल्फ़-लर्निंग', 'Self-learning')} backHref={`/${locale}/dashboard`} backLabel={L('डैशबोर्ड पर जाएँ', 'Go to dashboard')} /> : <SelfLearningStartForm test={test} />}
    </StudentShell>
  );
}
