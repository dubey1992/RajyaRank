import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf, isPaused } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { FeaturePaused } from '@/components/FeaturePaused';
import SelfLearningStartForm from './start-form';

export const dynamic = 'force-dynamic';

export default async function SelfLearningStartPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = cookies().toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/start`)}`);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सेल्फ़-लर्निंग', 'Self-learning')} hasInstitute={Boolean(me.orgId)}>
      {isPaused(me, 'self_learning') ? <FeaturePaused locale={locale} title={L('सेल्फ़-लर्निंग', 'Self-learning')} backHref={`/${locale}/dashboard`} backLabel={L('डैशबोर्ड पर जाएँ', 'Go to dashboard')} /> : <SelfLearningStartForm />}
    </StudentShell>
  );
}
