import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveLocale } from '@/lib/i18n';
import { apiFetchServer } from '@/lib/api';
import { getMe, initialsOf } from '@/lib/student';
import { StudentShell } from '@/components/StudentShell';
import { MarkAllRead } from './mark-all-read';
import { EnablePush } from '@/components/EnablePush';
import type { NotificationView } from '@rajyarank/contracts';
import { SiteCard, EmptyState, formatDate } from '@rajyarank/ui';

export const dynamic = 'force-dynamic';

// RV-07: one stroke-icon set instead of emoji, matching every other
// restyled student page's own local ICON_PATH convention.
const ICON_PATH: Record<string, React.ReactNode> = {
  DOUBT_ANSWER: <><path d="M4 4h16v12H9l-5 4V4Z" /><path d="M8 9h8M8 12h5" /></>,
  CONTENT: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /></>,
  TEST: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h4" /></>,
  PAYMENT: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19M6 15h4" /></>,
  SUPPORT: <><circle cx="12" cy="12" r="9" /><path d="M9.8 9a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.2.9-1.2 1.8M12 17h.01" /></>,
  SECURITY: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  SYSTEM: <><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4" /></>,
  NEW_COURSE: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /></>,
  NEW_CONTENT: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /></>,
  CURRENT_AFFAIRS: <><path d="M4 5h14v14H4z" /><path d="M18 8h2v11a2 2 0 0 1-2 2H6M7 9h4v4H7zM13 9h2M13 12h2M7 16h8" /></>,
};
const DEFAULT_ICON = <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>;
function CategoryIcon({ category }: { category: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden>
      {ICON_PATH[category] ?? DEFAULT_ICON}
    </svg>
  );
}

export default async function NotificationsPage(props: { params: Promise<{ locale: string }> }) {
  const params = await props.params;
  const locale = resolveLocale(params.locale);
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const cookie = (await cookies()).toString();

  const me = await getMe(cookie);
  if (!me) redirect(`/${locale}/login`);
  const items = (await apiFetchServer<NotificationView[]>('/student/notifications', cookie)) ?? [];
  const unread = items.filter((n) => !n.read).length;

  return (
    <StudentShell locale={locale} name={me.displayName ?? L('विद्यार्थी', 'Student')} initials={initialsOf(me.displayName)} target={L('सूचनाएँ', 'Notifications')} notifCount={unread}>
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div>
          <h1 className="font-display text-[26px] font-extrabold tracking-tight text-site-ink md:text-[32px]">{L('सूचनाएँ', 'Notifications')}</h1>
          <p className="mt-1 text-sm text-site-body">{L('कोर्स अपडेट, रिमाइंडर, परिणाम और शिक्षक उत्तर।', 'Course updates, reminders, results and educator responses.')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EnablePush locale={locale} />
          <MarkAllRead locale={locale} />
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState message={L('नई सूचनाएँ यहाँ दिखाई देंगी।', 'New notifications will appear here.')} />
      ) : (
        <SiteCard padded={false} className="max-w-3xl divide-y divide-site-rule">
          {items.map((n) => (
            <div key={n.id} className={`flex items-start gap-3 p-4 ${n.read ? '' : 'bg-site-cream/40'}`}>
              <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-site-mist text-site-saffron-deep"><CategoryIcon category={n.category} /></span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-site-ink">{hi ? n.titleHi : n.titleEn}</h3>
                {(hi ? n.bodyHi : n.bodyEn) ? <p className="mt-0.5 text-xs text-site-body">{hi ? n.bodyHi : n.bodyEn}</p> : null}
              </div>
              <time className="flex-none whitespace-nowrap text-xs text-site-body">{formatDate(n.createdAt)}</time>
            </div>
          ))}
        </SiteCard>
      )}
    </StudentShell>
  );
}
