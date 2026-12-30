import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { ExamNoticeEligibility } from '@/components/ExamNoticeEligibility';
import { SiteCard, EmptyState, formatDate } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

interface ExamNotice {
  id: string;
  noticeNumber: string;
  publishedDate: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string;
  bodyEn: string;
}

export default async function ExamNoticesPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);

  const items = (await apiFetchServer<ExamNotice[]>('/student/exam-notices', cookie)) ?? [];

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('परीक्षा सूचनाएँ', 'Exam Notices')}>
      <div className="mb-6">
        <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('परीक्षा सूचनाएँ', 'Exam Notices')}</h1>
        <p className="mt-1 text-sm text-site-body">{L('आपकी लक्ष्य परीक्षा से संबंधित आधिकारिक अपडेट, समीक्षा के बाद प्रकाशित।', 'Official updates about your target exam, published after academic review.')}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState message={L('अभी कोई सूचना नहीं। लक्ष्य परीक्षा सेट करें या बाद में देखें।', 'No notices yet. Set your target exam, or check back later.')} />
      ) : (
        <ul className="grid gap-4">
          {items.map((n) => (
            <li key={n.id}>
              <SiteCard>
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-site-sky px-2 py-0.5 font-extrabold text-site-sky-ink">{n.noticeNumber}</span>
                  <span className="text-site-body">{formatDate(n.publishedDate)}</span>
                </div>
                <h2 className="text-lg font-bold text-site-ink">{hi ? n.titleHi : n.titleEn}</h2>
                <p className="mt-1 text-sm text-site-body">{hi ? n.bodyHi : n.bodyEn}</p>
                <ExamNoticeEligibility noticeId={n.id} locale={locale} />
              </SiteCard>
            </li>
          ))}
        </ul>
      )}
    </StudentShell>
  );
}
