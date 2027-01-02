'use client';
import { useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SIGN_UP_APPROVAL_HOWS, type SignUpApprovalLink } from '@rajyarank/contracts';
import type { Locale } from '@/lib/i18n';
import { queryText } from '@/lib/oversight';
import { HOW_LABEL } from '@/lib/sign-up-approvals';

const box = 'min-h-[44px] w-full rounded-md border border-line bg-white px-3 text-base text-ink outline-none focus:border-orange-500';

/** Kept in the page's address, so Back and a reload show the same list.
 *  `links` is null outside the Approved tab. */
export function SignUpApprovalFilters({ locale, values, links }: { locale: Locale; values: Record<'tab' | 'how' | 'link' | 'q', string>; links: SignUpApprovalLink[] | null }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(values.q);
  const [busy, start] = useTransition();
  const show = (part: Partial<typeof values>) => start(() => router.push(`${pathname}${queryText({ ...values, q: q.trim(), ...part })}`, { scroll: false }));

  return (
    <form role="search" aria-busy={busy} className="mb-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); show({}); }}>
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1 text-sm font-bold text-navy-900">
          {L('नाम, ईमेल या मोबाइल', 'Name, email or mobile')}
          <input type="search" enterKeyHint="search" maxLength={120} value={q} onChange={(e) => setQ(e.target.value)} className={`${box} mt-1 font-normal`} />
        </label>
        <button type="submit" className="min-h-[44px] flex-none rounded-md bg-navy-900 px-4 text-sm font-extrabold text-white">{L('खोजें', 'Search')}</button>
      </div>
      {links ? (
        <label className="text-sm font-bold text-navy-900">
          {L('कैसे मंज़ूर हुए', 'How they were approved')}
          <select
            value={values.link ? `link:${values.link}` : values.how} className={`${box} mt-1 font-normal`}
            onChange={(e) => { const v = e.target.value; show(v.startsWith('link:') ? { how: '', link: v.slice(5) } : { how: v, link: '' }); }}
          >
            <option value="">{L('सभी', 'All')}</option>
            {SIGN_UP_APPROVAL_HOWS.map((h) => <option key={h} value={h}>{HOW_LABEL[h][locale]}</option>)}
            {links.length ? (
              <optgroup label={L('किस संस्थान के लिंक से', 'By institute link')}>
                {links.map((l) => <option key={l.instituteId} value={`link:${l.instituteId}`}>{L(`${l.name}: ${l.total} छात्र, पिछले 7 दिन में ${l.lastSevenDays}`, `${l.name}: ${l.total} ${l.total === 1 ? 'student' : 'students'}, ${l.lastSevenDays} in the last 7 days`)}</option>)}
              </optgroup>
            ) : null}
          </select>
        </label>
      ) : null}
    </form>
  );
}
