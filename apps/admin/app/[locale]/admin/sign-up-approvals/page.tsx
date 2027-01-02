import { cookies } from 'next/headers';
import Link from 'next/link';
import { SIGN_UP_APPROVALS_PAGE, SIGN_UP_APPROVAL_HOWS, SIGN_UP_APPROVAL_STATUSES, type SignUpApprovalLink, type SignUpApprovalsPage } from '@rajyarank/contracts';
import { AccessDenied } from '@/components/AccessDenied';
import { DidNotOpen, Pager } from '@/components/OversightParts';
import { PhoneNotifications } from '@/components/PhoneNotifications';
import { Shell } from '@/components/Shell';
import { SignUpApprovalFilters } from '@/components/SignUpApprovalFilters';
import { SignUpApprovalRows } from '@/components/SignUpApprovalRows';
import { apiFetchServer } from '@/lib/api';
import { getMeOrRedirect } from '@/lib/auth';
import { resolveLocale } from '@/lib/i18n';
import { queryText } from '@/lib/oversight';
import { HOW_LABEL } from '@/lib/sign-up-approvals';

export const dynamic = 'force-dynamic';

const TABS = { WAITING: { hi: 'इंतज़ार में', en: 'Waiting' }, APPROVED: { hi: 'मंज़ूर', en: 'Approved' }, REJECTED: { hi: 'अस्वीकृत', en: 'Rejected' } };
const EMPTY = {
  WAITING: { hi: 'अभी कोई छात्र इंतज़ार में नहीं है।', en: 'No students are waiting right now.' },
  APPROVED: { hi: 'अभी कोई छात्र मंज़ूर नहीं हुआ है।', en: 'No students have been approved yet.' },
  REJECTED: { hi: 'आपने किसी छात्र को अस्वीकार नहीं किया है।', en: 'You haven’t rejected any students.' },
};

export default async function SignUpApprovalsPageView(props: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = resolveLocale((await props.params).locale);
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const me = await getMeOrRedirect(locale);
  const title = L('नए साइन अप', 'New sign-ups');
  // The API checks this again.
  if (!me.roleKeys.includes('SUPER_ADMIN')) return <Shell me={me} locale={locale} title={title}><AccessDenied locale={locale} /></Shell>;

  const search = await props.searchParams;
  const text = (key: string) => (typeof search[key] === 'string' ? (search[key] as string).trim().slice(0, 120) : '');
  const status = SIGN_UP_APPROVAL_STATUSES.find((s) => s.toLowerCase() === text('tab')) ?? 'WAITING';
  const approved = status === 'APPROVED';
  const how = approved ? (SIGN_UP_APPROVAL_HOWS.find((h) => h === text('how')) ?? '') : '';
  const link = approved && !how ? text('link').slice(0, 64) : '';
  const q = text('q');
  const page = Math.min(Math.max(1, Math.floor(Number(text('page'))) || 1), 20_000);
  const cookie = (await cookies()).toString();
  const [list, links] = await Promise.all([
    apiFetchServer<SignUpApprovalsPage>(`/admin/sign-up-approvals${queryText({ status, how, link, q, skip: String((page - 1) * SIGN_UP_APPROVALS_PAGE) })}`, cookie),
    approved ? apiFetchServer<SignUpApprovalLink[]>('/admin/sign-up-approvals/links', cookie) : null,
  ]);
  const path = `/${locale}/admin/sign-up-approvals`;
  const counts = { WAITING: me.signUps?.waiting, APPROVED: undefined, REJECTED: me.signUps?.rejected };
  const values = { tab: status === 'WAITING' ? '' : status.toLowerCase(), how, link, q };

  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="max-w-3xl">
        {me.signUps && !me.signUps.switchedOn ? (
          <div className="mb-4 rounded-lg border border-line bg-white p-4 text-sm text-ink">
            <p>{L('मंज़ूरी अभी बंद है, इसलिए नए छात्र साइन अप करते ही शुरू कर सकते हैं।', 'Approval is off, so new students can start as soon as they sign up.')}</p>
            <Link href={`/${locale}/admin/feature-switches`} className="mt-1 inline-flex min-h-[44px] items-center font-bold text-navy-900 underline">{L('फ़ीचर स्विच खोलें', 'Open Feature Switches')}</Link>
          </div>
        ) : null}
        <PhoneNotifications locale={locale} />
        <nav aria-label={title} className="mb-4 grid grid-cols-3 gap-1 rounded-lg border border-line bg-white p-1">
          {SIGN_UP_APPROVAL_STATUSES.map((s) => (
            <Link
              key={s} href={`${path}${queryText({ tab: s === 'WAITING' ? '' : s.toLowerCase() })}`} aria-current={s === status ? 'page' : undefined}
              className={`flex min-h-[44px] items-center justify-center gap-1 rounded-md px-1 text-center text-sm font-extrabold ${s === status ? 'bg-navy-900 text-white' : 'text-navy-900 hover:bg-surface-soft'}`}
            >
              {TABS[s][locale]}{counts[s] ? <span>({counts[s]})</span> : null}
            </Link>
          ))}
        </nav>
        <SignUpApprovalFilters key={`${status}|${q}`} locale={locale} values={values} links={approved ? (links ?? []) : null} />
        {!list ? <DidNotOpen locale={locale} /> : (
          <>
            <SignUpApprovalRows
              key={status} rows={list.rows} now={new Date().toISOString()} locale={locale}
              empty={q || how || link || page > 1 ? L('इस खोज में कोई छात्र नहीं मिला।', 'No students match this search.') : EMPTY[status][locale]}
            />
            {how || link ? <p className="mt-3 text-sm text-muted">{L(`${HOW_LABEL[how || 'INSTITUTE_LINK'].hi}: ${list.total} छात्र`, `${HOW_LABEL[how || 'INSTITUTE_LINK'].en}: ${list.total} ${list.total === 1 ? 'student' : 'students'}`)}</p> : null}
            <Pager path={path} values={values} page={page} count={list.total} locale={locale} size={SIGN_UP_APPROVALS_PAGE} />
          </>
        )}
      </div>
    </Shell>
  );
}
