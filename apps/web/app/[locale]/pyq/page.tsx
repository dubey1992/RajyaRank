import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { StudentPyqPaperListItem } from '@rajyarank/contracts';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import Link from 'next/link';
import { StudentShell } from '@/components/StudentShell';
import { PyqDownloadButton } from '@/components/PyqDownloadButton';
import { SiteCard, EmptyState } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

export default async function PyqPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  const papers = (await apiFetchServer<StudentPyqPaperListItem[]>('/student/pyq-papers', cookie)) ?? [];

  return (
    <StudentShell
      locale={locale}
      name={me.displayName ?? L('विद्यार्थी', 'Student')}
      initials={initialsOf(me.displayName)}
      target={L('पिछले वर्ष के प्रश्न', 'Previous Year Questions')}
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('पिछले वर्ष के प्रश्न', 'Previous Year Questions')}</h1>
          <p className="mt-1 text-sm text-site-body">{L('असली परीक्षा पेपर देखें और डाउनलोड करें।', 'View and download real past exam papers.')}</p>
        </div>
        <Link href={`/${locale}/my-papers`} className="flex min-h-[44px] items-center rounded-xl border border-site-rule bg-white px-3 py-2 text-xs font-bold text-site-ink hover:bg-site-mist">
          {L('अपना पेपर अपलोड करें →', 'Upload your own paper →')}
        </Link>
      </div>

      {papers.length === 0 ? (
        <EmptyState
          message={L('जैसे ही नए पिछले वर्ष के पेपर प्रकाशित होंगे, वे यहाँ दिखेंगे।', 'New previous-year papers will appear here once published.')}
          action={<Link href={`/${locale}/my-papers`} className="inline-flex min-h-[44px] items-center text-sm font-extrabold text-site-sky-ink">{L('अपना पेपर अपलोड करें', 'Upload your own paper')}</Link>}
        />
      ) : (
        <div className="grid gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
          {papers.map((p) => (
            <SiteCard key={p.id} className="p-[18px]">
              <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-site-lilac text-xl text-site-sky-ink">🕘</span>
              <h3 className="mt-3.5 text-[15px] font-bold text-site-ink">{hi ? p.titleHi : p.titleEn}</h3>
              <p className="mt-1 text-xs text-site-body">{hi ? p.examNameHi : p.examNameEn} · {p.year}</p>
              <div className="mt-3.5">
                <PyqDownloadButton id={p.id} locale={locale} />
              </div>
            </SiteCard>
          ))}
        </div>
      )}
    </StudentShell>
  );
}
