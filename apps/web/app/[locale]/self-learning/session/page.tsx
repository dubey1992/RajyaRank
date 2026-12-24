import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { Breadcrumbs } from '@/components/Breadcrumbs';
import SelfLearningSessionClient from './session-client';

export const dynamic = 'force-dynamic';

export default async function SelfLearningSessionPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = cookies().toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/session`)}`);

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सेशन', 'Session')} hasInstitute={Boolean(me.orgId)}>
      <Breadcrumbs
        items={[
          { label: L('डैशबोर्ड', 'Dashboard'), href: `/${locale}/dashboard` },
          { label: L('सेल्फ़-लर्निंग', 'Self-learning'), href: `/${locale}/self-learning/start` },
          { label: L('सेशन', 'Session') },
        ]}
      />
      <SelfLearningSessionClient />
    </StudentShell>
  );
}
