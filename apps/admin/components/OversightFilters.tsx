'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { NO_INSTITUTE, type OversightInstitute } from '@rajyarank/contracts';
import { queryText } from '@/lib/oversight';
import { ExportCsvButton } from './ExportCsvButton';

interface Choice { value: string; label: string }
export interface FilterSelect { name: string; label: string; groups: { label?: string; choices: Choice[] }[] }

const box = 'min-h-[44px] w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none focus:border-orange-500';

/** Filters kept in the page address, so Back, a reload and a shared link all
 *  show the same list. */
export function OversightFilters({ locale, values, institutes, noInstitute, searchHint, selects, exportPath, exportName }: {
  locale: 'hi' | 'en'; values: Record<string, string>; institutes: OversightInstitute[]; noInstitute: string; searchHint?: string; selects: FilterSelect[]; exportPath: string; exportName: string;
}) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const router = useRouter();
  const pathname = usePathname();
  const [busy, start] = useTransition();
  const all: Choice[] = [{ value: NO_INSTITUTE, label: noInstitute }, ...institutes.map((o) => ({ value: o.id, label: `${o.name} (${o.code})${o.isDemo ? L(' - डेमो', ' - demo') : ''}` }))];
  const labelOf = (id: string | undefined) => all.find((o) => o.value === id)?.label ?? '';

  const [now, setNow] = useState(values);
  const [q, setQ] = useState(values.q ?? '');
  const [org, setOrg] = useState(labelOf(values.org));
  const latest = useRef(values);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Back or Forward changed the address: show what it says.
  const inAddress = queryText(values);
  useEffect(() => {
    if (inAddress === queryText(latest.current)) return;
    latest.current = values;
    setNow(values);
    setQ(values.q ?? '');
    setOrg(labelOf(values.org));
  }, [inAddress]);

  function change(part: Record<string, string>) {
    const next = Object.fromEntries(Object.entries({ ...latest.current, ...part }).filter(([, v]) => v));
    if (queryText(next) === queryText(latest.current)) return;
    latest.current = next;
    setNow(next);
    start(() => router.push(`${pathname}${queryText(next)}`, { scroll: false }));
  }
  function search(text: string, wait: number) {
    setQ(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => change({ q: text.trim() }), wait);
  }
  function institute(text: string) {
    setOrg(text);
    const found = all.find((o) => o.label === text);
    if (found || !text) change({ org: found?.value ?? '' });
  }

  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); if (searchHint) search(q, 0); }} className="mb-4 grid grid-cols-1 items-end gap-3 rounded-lg border border-line bg-white p-4 sm:grid-cols-2 xl:grid-cols-5" aria-busy={busy}>
      {searchHint ? (
        <label className="grid gap-1 text-xs font-bold text-muted sm:col-span-2 xl:col-span-1">{L('खोजें', 'Search')}
          <input type="search" value={q} maxLength={100} placeholder={searchHint} onChange={(e) => search(e.target.value, 350)} className={box} />
        </label>
      ) : null}
      <label className="grid gap-1 text-xs font-bold text-muted">{L('संस्थान', 'Institute')}
        <input type="search" list="oversight-institutes" value={org} placeholder={L('सभी - नाम लिखें', 'All - type a name')} onChange={(e) => institute(e.target.value)} onBlur={() => setOrg(labelOf(latest.current.org))} className={box} />
        <datalist id="oversight-institutes">{all.map((o) => <option key={o.value} value={o.label} />)}</datalist>
      </label>
      {selects.map((s) => (
        <label key={s.name} className="grid gap-1 text-xs font-bold text-muted">{s.label}
          <select value={now[s.name] ?? ''} onChange={(e) => change({ [s.name]: e.target.value })} className={box}>
            <option value="">{L('सभी', 'All')}</option>
            {s.groups.map((g) => {
              const options = g.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>);
              return g.label ? <optgroup key={g.label} label={g.label}>{options}</optgroup> : options;
            })}
          </select>
        </label>
      ))}
      <div className="flex min-h-[44px] flex-wrap items-center gap-3 sm:col-span-2 xl:col-span-5">
        <ExportCsvButton path={`${exportPath}${queryText(now)}`} filename={exportName} label={L('CSV डाउनलोड करें', 'Export CSV')} />
        {Object.keys(now).length ? <button type="button" onClick={() => { if (timer.current) clearTimeout(timer.current); setQ(''); setOrg(''); change(Object.fromEntries(Object.keys(latest.current).map((k) => [k, '']))); }} className="min-h-[36px] text-xs font-bold text-navy-900 underline">{L('फ़िल्टर हटाएँ', 'Clear filters')}</button> : null}
        <span role="status" className="text-xs text-muted">{busy ? L('लोड हो रहा है…', 'Loading…') : ''}</span>
      </div>
    </form>
  );
}
