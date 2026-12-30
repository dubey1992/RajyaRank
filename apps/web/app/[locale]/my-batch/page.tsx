import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { studentMenu, type BatchView } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { MyBatchView } from '@/components/MyBatchView';

export const dynamic = 'force-dynamic';

export default async function MyBatchPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  if (!studentMenu(me).myBatch) redirect(`/${locale}/dashboard`);
  const batches = (await apiFetchServer<BatchView[]>('/student/batches/mine', cookie)) ?? [];

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('मेरा बैच', 'My Batch')}>
      <div className="mb-6">
        <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('मेरा बैच', 'My Batch')}</h1>
        <p className="mt-1 text-sm text-site-body">{L('अपने बैच, जॉइन कोड और उपस्थिति की जानकारी यहाँ देखें।', 'See your batch, join code, and attendance here.')}</p>
      </div>
      <MyBatchView initialBatches={batches} locale={locale} />
    </StudentShell>
  );
}
