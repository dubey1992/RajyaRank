import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe } from '@/lib/student';
import type { StudentSubscriptionPlanView, MyStudentSubscriptionView } from '@rajyarank/contracts';
import SelfLearningPlansClient from './plans-client';

export const dynamic = 'force-dynamic';

export default async function SelfLearningPlansPage({ params }: { params: { locale: string } }) {
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = cookies().toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/self-learning/plans`)}`);

  const [plans, mine] = await Promise.all([
    apiFetchServer<StudentSubscriptionPlanView[]>('/self-learning/plans', cookie),
    apiFetchServer<MyStudentSubscriptionView | null>('/self-learning/plans/mine', cookie),
  ]);

  return (
    <main id="main" className="mx-auto max-w-md px-4 py-8">
      <div className="mb-6 text-center">
        <h1 className="text-xl font-bold text-navy-950">{L('सेल्फ-लर्निंग प्लान', 'Self-learning plans')}</h1>
        <p className="mt-1 text-sm text-muted">
          {L('हर प्लान में पाठ खुले रहते हैं — फ़र्क़ सिर्फ़ रोज़ाना AI ट्यूटर से पूछे जा सकने वाले सवालों की संख्या में है।', 'Lessons stay open on every plan — the only difference is how many questions you can ask the AI tutor each day.')}
        </p>
      </div>
      <SelfLearningPlansClient plans={plans ?? []} initialMine={mine ?? null} locale={locale} />
    </main>
  );
}
