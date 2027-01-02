import type { ReactNode } from 'react';
import Link from 'next/link';
import type { MeResponse, OversightInstitute } from '@rajyarank/contracts';
import { OVERSIGHT_PAGE } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { queryText } from '@/lib/oversight';
import { isPaused } from '@/lib/permissions';
import { AccessDenied } from './AccessDenied';
import { Shell } from './Shell';

const chip = 'inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-extrabold';
export function Chip({ label, locale }: { label: { hi: string; en: string; tone: string }; locale: Locale }) {
  return <span className={`${chip} ${label.tone}`}>{label[locale]}</span>;
}

export function Institute({ of, none, locale }: { of: OversightInstitute | null; none: string; locale: Locale }) {
  if (!of) return <span className="text-muted">{none}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="break-words">{of.name}</span>
      {of.isDemo ? <Chip locale={locale} label={{ hi: 'डेमो', en: 'Demo', tone: 'bg-navy-100 text-navy-900' }} /> : null}
      {of.suspended ? <Chip locale={locale} label={{ hi: 'संस्थान निलंबित', en: 'Institute suspended', tone: 'bg-orange-100 text-danger' }} /> : null}
    </span>
  );
}

/** Refuses other roles, and says so while the switch is off. The API checks
 *  both again. Null means the page may load its data. */
export function oversightClosed(me: MeResponse, locale: Locale, title: string): ReactNode {
  const hi = locale === 'hi';
  if (!me.roleKeys.includes('SUPER_ADMIN')) return <Shell me={me} locale={locale} title={title}><AccessDenied locale={locale} /></Shell>;
  if (!isPaused(me, 'super_admin_oversight')) return null;
  return (
    <Shell me={me} locale={locale} title={title}>
      <div className="max-w-2xl rounded-lg border border-line bg-white p-6 text-sm text-ink">
        <p>{hi ? 'यह पेज अभी बंद है। इसे खोलने के लिए "सभी छात्र और सभी टेस्ट" स्विच चालू करें।' : 'This page is off. To open it, turn on the “All students and all tests” switch.'}</p>
        <Link href={`/${locale}/admin/feature-switches`} className="mt-3 inline-block font-bold text-navy-900 underline">{hi ? 'फ़ीचर स्विच खोलें' : 'Open Feature Switches'}</Link>
      </div>
    </Shell>
  );
}

export function DidNotOpen({ locale }: { locale: Locale }) {
  return <p role="alert" className="rounded-lg border border-line bg-white p-6 text-sm text-ink">{locale === 'hi' ? 'यह सूची अभी नहीं खुली। फ़िल्टर हटाकर या कुछ मिनट बाद फिर कोशिश करें।' : 'This list didn’t open. Clear the filters, or try again in a few minutes.'}</p>;
}

/** Wide tables scroll inside their own box, never the whole page. */
export function Table({ heads, minWidth, children }: { heads: string[]; minWidth: string; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-white">
      <table className={`w-full text-left text-sm ${minWidth}`}>
        <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted"><tr>{heads.map((h) => <th key={h} scope="col" className="px-3 py-2">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-6"><h2 className="mb-2 text-base font-black text-navy-900">{title}</h2>{children}</section>;
}
export const Nothing = ({ children }: { children: ReactNode }) => <p className="rounded-lg border border-line bg-white p-4 text-sm text-muted">{children}</p>;

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-line bg-white p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {items.map(([name, value]) => <div key={name} className="min-w-0"><dt className="text-xs font-bold text-muted">{name}</dt><dd className="break-words text-ink">{value || '—'}</dd></div>)}
    </dl>
  );
}

export function Pager({ path, values, page, count, locale, size = OVERSIGHT_PAGE }: { path: string; values: Record<string, string>; page: number; count: number; locale: Locale; size?: number }) {
  const hi = locale === 'hi';
  const last = Math.max(1, Math.ceil(count / size));
  if (last === 1 && page === 1) return null;
  const to = (n: number) => `${path}${queryText({ ...values, page: n > 1 ? String(n) : '' })}`;
  const link = 'inline-flex min-h-[44px] items-center rounded-md border border-line bg-white px-4 text-xs font-bold text-navy-900 hover:bg-surface-soft';
  return (
    <nav aria-label={hi ? 'पेज' : 'Pages'} className="mt-3 flex flex-wrap items-center justify-center gap-3 text-sm">
      {page > 1 ? <Link prefetch={false} href={to(Math.min(page - 1, last))} className={link}>{hi ? 'पिछला' : 'Previous'}</Link> : null}
      <span className="text-muted">{hi ? `पेज ${page}, कुल ${last}` : `Page ${page} of ${last}`}</span>
      {page < last ? <Link prefetch={false} href={to(page + 1)} className={link}>{hi ? 'अगला' : 'Next'}</Link> : null}
    </nav>
  );
}
