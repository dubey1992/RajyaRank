import Link from 'next/link';
import { SiteCard } from '@rajyarank/ui';

/** "2026-12-26T00:00:00Z" → "26 Dec" / "26 दिसंबर" — the short day+month the
 *  Learn board's Updates list uses, distinct from the app's usual dd/mm/yyyy. */
function dayMonth(iso: string, locale: 'hi' | 'en'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short' }).format(d);
}

export interface LearnUpdatesData {
  affairs: { dateFor: string; count: number } | null;
  notice: { id: string; titleHi: string; titleEn: string; sourceHost: string | null; checkedAt: string | null } | null;
}

/** RV-04's "My subjects" Updates card: today's current affairs + the latest
 *  exam notice for the student's own target exam, matching the Subjects
 *  board (`checkedAt` is the real date a staff checker published the
 *  notice — see student.service.ts#examNotices, not a fabricated field).
 *  Shared by the full /my-subjects page and the phone /learn tab. */
export function LearnUpdates({ locale, data }: { locale: 'hi' | 'en'; data: LearnUpdatesData }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  if (!data.affairs && !data.notice) return null;

  const rowCx = 'flex min-h-[52px] items-center justify-between gap-3 border-t border-site-rule py-2 first:border-t-0 first:pt-0';
  return (
    <SiteCard className={hi ? 'flex flex-col' : 'flex flex-col font-body'}>
      <h2 className="mb-1 text-[13px] font-bold uppercase tracking-wide text-site-body">{L('अपडेट', 'Updates')}</h2>
      {data.affairs ? (
        <Link href={`/${locale}/current-affairs`} className={rowCx}>
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold text-site-ink">{L('करंट अफेयर्स, ', 'Current affairs, ')}{dayMonth(data.affairs.dateFor, locale)}</span>
            <span className="block text-[13px] text-site-body">
              {L(`${data.affairs.count} छोटे लेख · हिंदी और अंग्रेज़ी`, `${data.affairs.count} short read${data.affairs.count === 1 ? '' : 's'} · Hindi and English`)}
            </span>
          </span>
          <span className="shrink-0 text-[14px] font-semibold text-site-sky-ink">{L('पढ़ें', 'Read')}</span>
        </Link>
      ) : null}
      {data.notice ? (
        <Link href={`/${locale}/exam-notices`} className={rowCx}>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold text-site-ink">{hi ? data.notice.titleHi : data.notice.titleEn}</span>
            <span className="block truncate text-[13px] text-site-body">
              {data.notice.sourceHost ? L(`स्रोत: ${data.notice.sourceHost}`, `From ${data.notice.sourceHost}`) : null}
              {data.notice.sourceHost && data.notice.checkedAt ? ' · ' : ''}
              {data.notice.checkedAt ? L(`जाँचा ${dayMonth(data.notice.checkedAt, locale)}`, `checked ${dayMonth(data.notice.checkedAt, locale)}`) : null}
            </span>
          </span>
          <span className="shrink-0 text-[14px] font-semibold text-site-sky-ink">{L('खोलें', 'Open')}</span>
        </Link>
      ) : null}
    </SiteCard>
  );
}
