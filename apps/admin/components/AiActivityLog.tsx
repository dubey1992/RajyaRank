'use client';
import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Alert, BRAND_SERIES, ChartCard } from '@rajyarank/ui';
import {
  AI_ACTIVITY_MAX_DAYS,
  AI_CREDIT_BEFORE_TRACKING,
  AI_CREDIT_FEATURES,
  AI_CREDIT_FEATURE_LABELS,
  AI_CREDIT_ROLE_LABELS,
  AI_CREDIT_USER_ROLES,
  type AiActivityPage,
  type AiActivitySummary,
  type AiCreditUserRole,
} from '@rajyarank/contracts';
import { apiDownload, apiFetch, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';
import { AiPersonSwitch } from './AiCreditLimits';
import { SearchInput } from './SearchInput';

const DAY = 86_400_000;
/** Days in Indian time, like the API. */
const istDay = (daysAgo: number) => new Date(Date.now() + 330 * 60_000 - daysAgo * DAY).toISOString().slice(0, 10);
const shortDay = (day: string) => day.split('-').reverse().slice(0, 2).join('/');
const CONTROL = 'rounded-md border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-orange-500';

function DayTooltip({ active, payload, unit }: { active?: boolean; payload?: { payload: { day: string; credits: number } }[]; unit: string }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-md border border-line bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-extrabold text-navy-900">{point.day.split('-').reverse().join('/')}</div>
      <div>{point.credits.toLocaleString('en-IN')} {unit}</div>
    </div>
  );
}

function Totals({ title, rows }: { title: string; rows: { key: string; label: string; credits: number }[] }) {
  return (
    <div className="rounded-lg border border-line bg-white p-5">
      <h3 className="mb-2 text-sm font-extrabold text-navy-900">{title}</h3>
      {rows.length === 0 ? <p className="text-xs text-muted">—</p> : (
        <dl className="max-h-56 overflow-y-auto text-sm">
          {rows.map((r) => (
            <div key={r.key} className="flex justify-between gap-3 border-t border-line py-1.5">
              <dt>{r.label}</dt>
              <dd className="font-bold tabular-nums">{r.credits.toLocaleString('en-IN')}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Academic Head: who used the institute's AI credits, when and for what
 *  (CL-02). Shows no question or answer; the API never sends one. */
export function AiActivityLog({ locale, canSwitchOff, myId }: { locale: 'hi' | 'en'; canSwitchOff: boolean; myId: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [from, setFrom] = useState(() => istDay(29));
  const [to, setTo] = useState(() => istDay(0));
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [batchId, setBatchId] = useState('');
  const [feature, setFeature] = useState('');
  const [userId, setUserId] = useState('');
  const [page, setPage] = useState(1);
  const [log, setLog] = useState<AiActivityPage | null>(null);
  const [summary, setSummary] = useState<AiActivitySummary | null>(null);
  const [batches, setBatches] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [shownQuery, setShownQuery] = useState('');
  const [downloading, setDownloading] = useState(false);

  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  const datesOk = days >= 1 && days <= AI_ACTIVITY_MAX_DAYS;
  const params = new URLSearchParams({ from, to, locale });
  if (userId) params.set('userId', userId);
  else if (name.length >= 2) params.set('name', name);
  if (role) params.set('role', role);
  if (batchId) params.set('batchId', batchId);
  if (feature) params.set('feature', feature);
  const query = params.toString();
  // Old numbers fade until those for the new filters arrive.
  const waiting = datesOk && !error && shownQuery !== query;

  useEffect(() => {
    if (!datesOk) return;
    let stale = false;
    apiFetch<AiActivitySummary>(`/academic/ai-credits/summary?${query}`)
      .then((s) => {
        if (stale) return;
        setSummary(s);
        setShownQuery(query);
        // Keeps every batch seen so far on offer while one is chosen.
        setBatches((seen) => ({ ...seen, ...Object.fromEntries(s.byBatch.map((b) => [b.batchId, hi ? b.nameHi : b.nameEn])) }));
      })
      .catch((e) => { if (!stale) setError((e as ApiError).message); });
    return () => { stale = true; };
  }, [query, datesOk, hi]);

  useEffect(() => {
    if (!datesOk) return;
    let stale = false;
    apiFetch<AiActivityPage>(`/academic/ai-credits/activity?${query}&page=${page}`)
      .then((p) => { if (!stale) { setLog(p); setError(null); } })
      .catch((e) => { if (!stale) setError((e as ApiError).message); });
    return () => { stale = true; };
  }, [query, page, datesOk]);

  /** Any filter change goes back to the first page. */
  function change<T>(set: (v: T) => void) {
    return (v: T) => { set(v); setPage(1); };
  }
  const choosePerson = change(setUserId);

  async function download() {
    setDownloading(true);
    try {
      await apiDownload(`/academic/ai-credits/activity/export?${query}`, `ai-credits-${from}-to-${to}.csv`);
    } catch (e) {
      setError((e as ApiError).message ?? L('डाउनलोड नहीं हो सका।', 'Could not download.'));
    } finally {
      setDownloading(false);
    }
  }

  const roleName = (r: AiCreditUserRole | null) => (r ? AI_CREDIT_ROLE_LABELS[r][locale] : AI_CREDIT_BEFORE_TRACKING[locale]);
  const noName = L('बिना नाम', 'No name');
  const n = (x: number) => x.toLocaleString('en-IN');
  const pages = log ? Math.max(1, Math.ceil(log.total / log.pageSize)) : 1;
  const person = userId ? summary?.person : null;

  const personButton = (id: string, label: string | null) => (
    <button type="button" className="text-left font-bold text-navy-900 underline decoration-line underline-offset-2 hover:decoration-orange-500" onClick={() => choosePerson(id)}>
      {label ?? noName}
    </button>
  );
  const select = (label: string, all: string, value: string, set: (v: string) => void, options: [string, string][]) => (
    <label className="grid gap-1 text-xs font-bold text-muted">
      {label}
      <select value={value} onChange={(e) => change(set)(e.target.value)} className={CONTROL}>
        <option value="">{all}</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );

  return (
    <div className="grid gap-4">
      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-1.5" role="group" aria-label={L('तारीख़ें', 'Dates')}>
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={from === istDay(d - 1) && to === istDay(0)}
              onClick={() => { setFrom(istDay(d - 1)); setTo(istDay(0)); setPage(1); }}
              className="rounded-md border border-line bg-white px-3 py-2 text-xs font-bold text-navy-900 hover:bg-surface-soft aria-pressed:border-orange-500 aria-pressed:bg-orange-100"
            >
              {L(`${d} दिन`, `${d} days`)}
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-xs font-bold text-muted">
          {L('से तारीख़', 'From date')}
          <input type="date" required value={from} max={to} onChange={(e) => change(setFrom)(e.target.value)} className={CONTROL} />
        </label>
        <label className="grid gap-1 text-xs font-bold text-muted">
          {L('तक तारीख़', 'To date')}
          <input type="date" required value={to} min={from} onChange={(e) => change(setTo)(e.target.value)} className={CONTROL} />
        </label>
        {select(L('भूमिका', 'Role'), L('सभी भूमिकाएँ', 'All roles'), role, setRole, AI_CREDIT_USER_ROLES.map((r) => [r, AI_CREDIT_ROLE_LABELS[r][locale]]))}
        {select(L('बैच', 'Batch'), L('सभी बैच', 'All batches'), batchId, setBatchId, Object.entries(batches))}
        {select(L('काम', 'Feature'), L('सभी काम', 'All features'), feature, setFeature, AI_CREDIT_FEATURES.map((f) => [f, AI_CREDIT_FEATURE_LABELS[f][locale]]))}
        {userId ? null : <SearchInput placeholder={L('नाम से खोजें…', 'Search by name…')} onSearch={change(setName)} />}
        <button
          type="button"
          onClick={() => void download()}
          disabled={downloading || !datesOk || !log?.total}
          className="ml-auto rounded-md border border-line bg-white px-3 py-2 text-xs font-extrabold text-navy-900 hover:bg-surface-soft disabled:opacity-50"
        >
          {downloading ? L('डाउनलोड हो रहा है…', 'Downloading…') : L('CSV डाउनलोड करें', 'Download CSV')}
        </button>
      </div>
      {datesOk ? null : <Alert tone="error">{L('13 महीने तक की सही तारीख़ें चुनें।', 'Choose valid dates, up to 13 months.')}</Alert>}

      {userId ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-line bg-white p-5">
          {person ? (
            <>
              <div>
                <h3 className="text-lg font-extrabold text-navy-900">{person.userName ?? noName}</h3>
                <p className="text-sm text-muted">{roleName(person.role)}</p>
              </div>
              <p className="text-sm">
                <span className="font-bold">{L('दैनिक सीमा: ', 'Daily limit: ')}</span>
                {person.dailyLimit === null
                  ? L('कोई सीमा नहीं', 'No limit')
                  : L(`संस्थान के क्रेडिट से ${person.dailyLimit} सवाल`, `${person.dailyLimit} questions from institute credits`)}
              </p>
              {canSwitchOff && person.userId !== myId ? (
                <AiPersonSwitch key={person.userId} userId={person.userId} name={person.userName ?? noName} off={person.off} locale={locale} onChange={(off) => setSummary((s) => (s?.person ? { ...s, person: { ...s.person, off } } : s))} />
              ) : null}
            </>
          ) : null}
          <button type="button" onClick={() => choosePerson('')} className="ml-auto rounded-md border border-line px-3 py-2 text-xs font-bold text-navy-900 hover:bg-surface-soft">
            {L('सभी लोग दिखाएँ', 'Show everyone')}
          </button>
        </div>
      ) : null}

      <div className={`grid gap-4 transition-opacity ${waiting ? 'opacity-50' : ''}`} aria-busy={waiting}>
      {summary ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            {[[L('उपयोग हुए क्रेडिट', 'Credits used'), summary.creditsUsed], [L('संस्थान में जुड़े क्रेडिट', 'Credits added to the institute'), summary.creditsAdded]].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-line bg-white p-5">
                <p className="text-xs font-bold text-muted">{label}</p>
                <p className="text-2xl font-black text-navy-900">{n(value as number)}</p>
              </div>
            ))}
          </div>

          <ChartCard title={L('प्रतिदिन उपयोग हुए क्रेडिट', 'Credits used per day')} height={220}>
            {summary.creditsUsed === 0 ? <p className="text-xs text-muted">{L('इन तारीख़ों में कोई उपयोग नहीं।', 'No credits used in these dates.')}</p> : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summary.byDay} margin={{ top: 4, right: 8, left: -16, bottom: 0 }} barCategoryGap={2}>
                  <CartesianGrid stroke="#dfe8ee" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={shortDay} minTickGap={24} tick={{ fontSize: 11, fill: '#607286' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#607286' }} axisLine={false} tickLine={false} />
                  <Tooltip content={<DayTooltip unit={L('क्रेडिट', 'credits')} />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
                  <Bar dataKey="credits" fill={BRAND_SERIES.navy} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
            {userId ? null : (
              <div className="rounded-lg border border-line bg-white p-5">
                <h3 className="mb-2 text-sm font-extrabold text-navy-900">{L('सबसे ज़्यादा उपयोग', 'Top 10 people')}</h3>
                {summary.topPeople.length === 0 ? <p className="text-xs text-muted">—</p> : (
                  <ol className="max-h-56 overflow-y-auto text-sm">
                    {summary.topPeople.map((p) => (
                      <li key={p.userId} className="flex justify-between gap-3 border-t border-line py-1.5">
                        <span>{personButton(p.userId, p.userName)} <span className="text-xs text-muted">{roleName(p.role)}</span></span>
                        <span className="font-bold tabular-nums">{n(p.credits)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
            {userId ? null : <Totals title={L('भूमिका के अनुसार', 'By role')} rows={summary.byRole.map((r) => ({ key: r.role ?? 'none', label: roleName(r.role), credits: r.credits }))} />}
            <Totals title={L('काम के अनुसार', 'By feature')} rows={summary.byFeature.map((f) => ({ key: f.feature, label: AI_CREDIT_FEATURE_LABELS[f.feature][locale], credits: f.credits }))} />
            <Totals title={L('बैच के अनुसार', 'By batch')} rows={summary.byBatch.map((b) => ({ key: b.batchId, label: hi ? b.nameHi : b.nameEn, credits: b.credits }))} />
          </div>
        </>
      ) : null}

      {log ? (
        <div className="overflow-x-auto rounded-lg border border-line bg-white">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-soft text-xs text-muted">
              <tr>
                {[L('समय', 'Time'), L('नाम', 'Name'), L('भूमिका', 'Role'), L('बैच', 'Batch'), L('काम', 'Feature'), L('टॉपिक', 'Topic')].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}
                <th className="px-3 py-2 text-right">{L('क्रेडिट', 'Credits')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {log.rows.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-muted">{L('इन फ़िल्टर के लिए कुछ नहीं मिला।', 'Nothing found for these filters.')}</td></tr>
              ) : log.rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-3 py-2 text-muted">{istDateTime(r.createdAt)}</td>
                  <td className="px-3 py-2">{r.userId ? personButton(r.userId, r.userName) : '—'}</td>
                  <td className="px-3 py-2">{roleName(r.role)}</td>
                  <td className="px-3 py-2">{r.batch ? (hi ? r.batch.nameHi : r.batch.nameEn) : '—'}</td>
                  <td className="px-3 py-2">{AI_CREDIT_FEATURE_LABELS[r.feature][locale]}</td>
                  <td className="px-3 py-2">{r.topic ? (hi ? r.topic.nameHi : r.topic.nameEn) : '—'}</td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">{r.credits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {log && pages > 1 ? (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-md border border-line bg-white px-3 py-1.5 font-bold disabled:opacity-50">{L('पिछला', 'Previous')}</button>
          <span>{L(`पृष्ठ ${page} / ${pages}`, `Page ${page} of ${pages}`)}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded-md border border-line bg-white px-3 py-1.5 font-bold disabled:opacity-50">{L('अगला', 'Next')}</button>
        </div>
      ) : null}
      </div>
      <p className="text-xs text-muted">{L('सवाल और जवाब यहाँ कभी नहीं दिखते। जो सवाल विफल हुआ और जिसका क्रेडिट वापस आ गया, वह गिना नहीं जाता।', 'Questions and answers are never shown here. A failed question whose credit came back isn’t counted.')}</p>
    </div>
  );
}
