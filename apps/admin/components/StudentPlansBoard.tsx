'use client';
import { useRef, useState } from 'react';
import Link from 'next/link';
import { Alert, StatTile, formatDate } from '@rajyarank/ui';
import { PLAN_STUDENT_STATUS, TUTOR_INR_PER_USD, type PlanExamChoice, type PlanStudentRow, type PlanStudentsOverview, type PlanStudentsPage, type PlanStudentsQuery, type StudentSubscriptionPlanView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { PLAN_STATUS, inr, paidByText } from '@/lib/plan-words';
import { ExportCsvButton } from './ExportCsvButton';
import { SearchInput } from './SearchInput';
import { StudentPlanPanel } from './StudentPlanPanel';

type Show = PlanStudentsQuery['show'];

export function StudentPlansBoard({ overview, initial, plans, exams, locale }: { overview: PlanStudentsOverview; initial: PlanStudentsPage; plans: StudentSubscriptionPlanView[]; exams: PlanExamChoice[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [numbers, setNumbers] = useState(overview);
  const [page, setPage] = useState(initial);
  const [filter, setFilter] = useState<{ q: string; show?: Show; plan: string }>({ q: '', plan: '' });
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const panel = useRef<HTMLDivElement>(null);

  const queryOf = (f: typeof filter, skip = 0) => {
    const params = new URLSearchParams();
    if (f.q) params.set('q', f.q);
    if (f.show) params.set('show', f.show);
    if (f.plan) params.set('plan', f.plan);
    if (skip) params.set('skip', String(skip));
    const text = params.toString();
    return text ? `?${text}` : '';
  };

  async function load(next: typeof filter, skip = 0) {
    // Typing fast sends several requests; only the last answer counts.
    const mine = ++latest.current;
    setBusy(true);
    setError(null);
    try {
      const got = await apiFetch<PlanStudentsPage>(`/admin/plan-students${queryOf(next, skip)}`);
      if (mine !== latest.current) return;
      setPage((p) => ({ total: got.total, rows: skip ? [...p.rows, ...got.rows.filter((r) => !p.rows.some((x) => x.userId === r.userId))] : got.rows }));
    } catch (e) {
      if (mine === latest.current) setError((e as ApiError).message ?? L('लोड नहीं हो सका। फिर कोशिश करें।', 'Could not load. Try again.'));
    } finally {
      if (mine === latest.current) setBusy(false);
    }
  }
  const change = (part: Partial<typeof filter>) => {
    const next = { ...filter, ...part };
    setFilter(next);
    void load(next);
  };

  function open(row: PlanStudentRow) {
    setSelected(row.userId);
    // On a phone the panel is below the table.
    requestAnimationFrame(() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  /** After an action: the numbers and this student's row, not the whole list. */
  function changed(row: PlanStudentRow) {
    setPage((p) => ({ ...p, rows: p.rows.map((r) => (r.userId === row.userId ? row : r)) }));
    void apiFetch<PlanStudentsOverview>('/admin/plan-students/overview').then(setNumbers).catch(() => {});
  }

  const n = numbers;
  const rate = n.freeToPaid.of ? Math.round((n.freeToPaid.paid / n.freeToPaid.of) * 100) : 0;
  const tiles: { label: string; value: string; hint: string }[] = [
    { label: L('मुफ़्त दिनों पर', 'On free days'), value: n.onFreeDays.toLocaleString('en-IN'), hint: L('छात्र', 'students') },
    { label: L('चालू पेड प्लान', 'Paid plans active'), value: n.paidActive.toLocaleString('en-IN'), hint: L('पुराने Plus और Pro सहित', 'older Plus and Pro included') },
    { label: L('मुफ़्त से पेड', 'Free to paid'), value: `${rate}%`, hint: L(`${n.freeToPaid.of} में से ${n.freeToPaid.paid} ने प्लान लिया`, `${n.freeToPaid.paid} of ${n.freeToPaid.of} bought a plan`) },
    { label: L('7 दिन में नवीनीकरण', 'Renewals due, 7 days'), value: String(n.renewalsDue.total), hint: L(`${n.renewalsDue.autopay} ऑटोपे पर`, `${n.renewalsDue.autopay} on autopay`) },
    { label: L('3 अतिरिक्त दिनों में', 'In the 3 extra days'), value: String(n.inGrace), hint: L('उसके बाद रुक जाएगा', 'pause after that') },
    { label: L('इस महीने भुगतान', 'Paid this month'), value: inr(n.paidThisMonth.netMinor), hint: L(`${inr(n.paidThisMonth.refundedMinor)} धनवापसी घटाकर`, `after refunds of ${inr(n.paidThisMonth.refundedMinor)}`) },
  ];
  const { failedToday, costAbovePrice, refundsWaiting } = n.alerts;
  const chips: { value: Show; label: string }[] = [
    { value: undefined, label: L('सभी', 'All') },
    ...PLAN_STUDENT_STATUS.map((s) => ({ value: s as Show, label: PLAN_STATUS[s][locale] })),
    { value: 'AUTOPAY', label: L('ऑटोपे चालू', 'Autopay on') },
    { value: 'COST_ABOVE', label: L('लागत प्लान से ज़्यादा', 'Cost above plan') },
  ];
  const alertCard = 'rounded-lg px-4 py-2.5 text-sm';

  return (
    <div className="grid grid-cols-1 gap-5">
      {n.switchedOn ? null : (
        <Alert tone="info">{L('"One student plan" स्विच अभी बंद है। मुफ़्त दिन नहीं गिने जा रहे, कोई छात्र रोका नहीं जाता और रिमाइंडर नहीं जाते।', 'The “One student plan” switch is off. Free days are not counted, nobody is paused and no reminders go out.')}</Alert>
      )}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        {tiles.map((t) => <StatTile key={t.label} label={t.label} value={<>{t.value}<span className="block text-xs font-normal text-muted">{t.hint}</span></>} />)}
      </div>

      {failedToday || costAbovePrice || refundsWaiting ? (
        <ul aria-label={L('ध्यान दें', 'Needs attention')} className="flex flex-wrap gap-2.5">
          {failedToday ? <li className={`${alertCard} bg-orange-100 text-danger`}><b>{L(`आज ${failedToday} भुगतान विफल`, `${failedToday} ${failedToday === 1 ? 'payment' : 'payments'} failed today`)}</b></li> : null}
          {costAbovePrice ? (
            <li><button type="button" onClick={() => change({ show: 'COST_ABOVE' })} className={`${alertCard} bg-amber-100 text-left text-amber-900 underline-offset-2 hover:underline`}><b>{L(`${costAbovePrice} छात्रों का ट्यूटर खर्च इस महीने उनके प्लान की कीमत से ज़्यादा है`, `${costAbovePrice} ${costAbovePrice === 1 ? 'student costs' : 'students cost'} more in tutor use this month than their plan`)}</b></button></li>
          ) : null}
          {refundsWaiting ? <li><Link href={`/${locale}/admin/refunds`} className={`${alertCard} block bg-navy-100 text-navy-900 underline-offset-2 hover:underline`}><b>{L(`${refundsWaiting} धनवापसी बाकी`, `${refundsWaiting} ${refundsWaiting === 1 ? 'refund' : 'refunds'} waiting`)}</b></Link></li> : null}
        </ul>
      ) : null}

      <div className={`grid grid-cols-1 items-start gap-5 ${selected ? 'xl:grid-cols-[minmax(0,1fr)_380px]' : ''}`}>
        <section className="min-w-0 rounded-lg border border-line bg-white p-4">
          <div role="group" aria-label={L('स्थिति', 'Status')} className="mb-3 flex flex-wrap gap-2">
            {chips.map((c) => (
              <button key={c.label} type="button" aria-pressed={filter.show === c.value} onClick={() => change({ show: c.value })} className={`min-h-[36px] rounded-full border px-3 text-xs font-bold ${filter.show === c.value ? 'border-navy-900 bg-navy-900 text-white' : 'border-line bg-white text-ink hover:bg-surface-soft'}`}>{c.label}</button>
            ))}
          </div>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <div className="w-full max-w-xs"><SearchInput placeholder={L('नाम, मोबाइल या ईमेल…', 'Name, mobile or email…')} onSearch={(q) => change({ q })} /></div>
            <select aria-label={L('प्लान', 'Plan')} value={filter.plan} onChange={(e) => change({ plan: e.target.value })} className="min-h-[38px] rounded-md border border-line bg-white px-2 text-sm">
              <option value="">{L('सभी प्लान', 'All plans')}</option>
              {plans.filter((p) => p.code !== 'FREE').map((p) => <option key={p.code} value={p.code}>{hi ? p.nameHi : p.nameEn}</option>)}
              <option value="PRO">{L('पुराने Plus और Pro', 'Older Plus and Pro')}</option>
            </select>
            <div className="ml-auto"><ExportCsvButton path={`/admin/plan-students/export${queryOf(filter)}`} filename="student-plans.csv" label={L('CSV डाउनलोड करें', 'Export CSV')} /></div>
          </div>
          {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
          <p role="status" className="mb-2 text-xs text-muted">{busy ? L('लोड हो रहा है…', 'Loading…') : L(`${page.total} छात्र`, `${page.total} ${page.total === 1 ? 'student' : 'students'}`)}</p>
          {page.rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase text-muted">
                  <tr>{[L('छात्र', 'Student'), L('प्लान', 'Plan'), L('स्थिति', 'Status'), L('कब तक', 'Ends'), L('भुगतान', 'Paid by'), L('ट्यूटर, 7 दिन', 'Tutor, 7 days')].map((h) => <th key={h} scope="col" className="px-2 py-2">{h}</th>)}<th className="sticky right-0 bg-white px-2 py-2"><span className="sr-only">{L('खोलें', 'Open')}</span></th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {page.rows.map((r) => (
                    <tr key={r.userId} className={selected === r.userId ? 'bg-surface-soft' : 'bg-white'}>
                      <td className="max-w-[220px] px-2 py-2.5"><div className="truncate font-bold text-ink">{r.name || L('नाम नहीं दिया', 'No name yet')}</div><div className="truncate text-xs text-muted">{r.phone ?? r.email ?? '—'}</div></td>
                      <td className="px-2 py-2.5">{r.plan ? (hi ? r.plan.nameHi : r.plan.nameEn) : L('मुफ़्त', 'Free')}{r.family ? <span className="block max-w-[180px] truncate text-xs text-muted" title={r.family.names.join(', ')}>{L(`${r.family.children} ${r.family.children === 1 ? 'बच्चा' : 'बच्चे'}`, `${r.family.children} ${r.family.children === 1 ? 'child' : 'children'}`)}{r.family.names.length ? L(`, साथ में ${r.family.names.join(', ')}`, `, with ${r.family.names.join(', ')}`) : ''}</span> : null}</td>
                      <td className="px-2 py-2.5"><span className={`whitespace-nowrap rounded-full px-2 py-1 text-xs font-extrabold ${PLAN_STATUS[r.status].tone}`}>{PLAN_STATUS[r.status][locale]}</span></td>
                      <td className="whitespace-nowrap px-2 py-2.5">{r.endsAt ? formatDate(r.endsAt) : '—'}</td>
                      <td className="px-2 py-2.5">{paidByText(r, hi)}{r.autopay ? <span className="block text-xs text-muted">{L('ऑटोपे चालू', 'Autopay on')}</span> : null}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums">{r.tutor.questions ? `${r.tutor.questions} · ${inr(r.tutor.costMinor)}` : '0'}</td>
                      <td className="sticky right-0 bg-inherit px-2 py-2.5"><button type="button" onClick={() => open(r)} aria-label={L(`${r.name ?? 'छात्र'} को देखें`, `View ${r.name ?? 'student'}`)} className="min-h-[36px] rounded-full border border-navy-900 px-3 text-xs font-bold text-navy-900 hover:bg-surface-soft">{L('देखें', 'View')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="py-6 text-sm text-muted">{L('इस फ़िल्टर में कोई छात्र नहीं है।', 'No students match this filter.')}</p>
          )}
          {page.rows.length < page.total ? <div className="mt-3 text-center"><button type="button" disabled={busy} onClick={() => void load(filter, page.rows.length)} className="min-h-[36px] rounded-md border border-line px-4 text-xs font-bold text-navy-900 hover:bg-surface-soft disabled:opacity-50">{L('और छात्र दिखाएँ', 'Show more students')}</button></div> : null}
          <p className="mt-3 text-xs text-muted">{L(`चैट निजी रहती है: यहाँ सिर्फ़ सवालों की गिनती और खर्च दिखता है। खर्च $1 = ₹${TUTOR_INR_PER_USD} मानकर दिखाया गया है।`, `Chats stay private: only the number of questions and their cost is shown. Cost is shown at $1 = ₹${TUTOR_INR_PER_USD}.`)} {L('परिवार प्लान एक ही पंक्ति में दिखता है, सभी बच्चों के सवाल और खर्च जोड़कर।', 'A Family plan is one row, with all its children’s questions and cost added up.')}</p>
        </section>
        {selected ? <div ref={panel} className="min-w-0 scroll-mt-24"><StudentPlanPanel key={selected} userId={selected} plans={plans} exams={exams} locale={locale} switchedOn={n.switchedOn} familyOn={n.familyOn} onOpen={setSelected} onChanged={changed} onClose={() => setSelected(null)} /></div> : null}
      </div>
    </div>
  );
}
