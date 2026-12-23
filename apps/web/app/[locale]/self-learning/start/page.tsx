import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { getMe } from '@/lib/student';
import SelfLearningStartForm from './start-form';

export const dynamic = 'force-dynamic';

export default async function SelfLearningStartPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const cookie = cookies().toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/start`)}`);

  return <SelfLearningStartForm />;
}
