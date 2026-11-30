'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert } from '@rajyarank/ui';
import { apiFetch, apiDownload, type ApiError } from '@/lib/api';
import { SearchInput } from './SearchInput';
import type { AttemptRecordsPage, TestTypeValue } from '@rajyarank/contracts';
import { TEST_TYPES } from '@rajyarank/contracts';

const TYPE_LABEL: Record<TestTypeValue, { hi: string; en: string }> = {
  DAILY_QUIZ: { hi: 'दैनिक क्विज़', en: 'Daily Quiz' },
  CHAPTER: { hi: 'अध्याय टेस्ट', en: 'Chapter Test' },
  TOPIC: { hi: 'टॉपिक टेस्ट', en: 'Topic Test' },
  SUBJECT: { hi: 'विषय टेस्ट', en: 'Subject Test' },
  SECTIONAL: { hi: 'सेक्शनल टेस्ट', en: 'Sectional Test' },
  PREVIOUS_YEAR: { hi: 'पिछले वर्ष का पेपर', en: 'Previous Year Paper' },
  FULL_MOCK: { hi: 'मॉक टेस्ट', en: 'Mock Test' },
  CUSTOM: { hi: 'कस्टम टेस्ट', en: 'Custom Test' },
};

const PAGE_SIZE = 25;

export function TestRecordsManager({ locale, initialStudentId }: { locale: 'hi' | 'en'; initialStudentId?: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);

  const [q, setQ] = useState('');
  const [testType, setTestType] = useState<TestTypeValue | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [studentId] = useState(initialStudentId ?? '');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AttemptRecordsPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  function buildQuery(forExport = false): string {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (testType) params.set('testType', testType);
    if (from) params.set('from', new Date(from).toISOString());
    if (to) params.set('to', new Date(`${to}T23:59:59`).toISOString());
    if (studentId) params.set('studentId', studentId);
    if (!forExport) {
      params.set('page', String(page));
      params.set('pageSize', String(PAGE_SIZE));
    }
    return params.toString();
  }

  // buildQuery is intentionally left out of the deps — it's a plain closure
  // over the same state values already listed below, not independent state;
  // including it would just re-run this identically on every render.
  useEffect(() => {
    let cancelled = false;
    apiFetch<AttemptRecordsPage>(`/admin/analytics/attempt-records?${buildQuery()}`)
      .then((res) => { if (!cancelled) { setData(res); setError(null); } })
      .catch((e) => { if (!cancelled) setError((e as ApiError).message ?? L('रिकॉर्ड लोड नहीं हो सके।', 'Could not load records.')); });
    return () => { cancelled = true; };
  }, [q, testType, from, to, studentId, page]);

  // Any filter change resets to page 1 — otherwise a narrower filter can
  // leave the user stranded on a page number past the new, smaller total.
  useEffect(() => { setPage(1); }, [q, testType, from, to, studentId]);

  async function exportCsv() {
    setExporting(true);
    try {
      await apiDownload(`/admin/analytics/attempt-records/export?${buildQuery(true)}`, 'test-records.csv');
    } catch (e) {
      setError((e as ApiError).message ?? L('एक्सपोर्ट विफल रहा।', 'Export failed.'));
    } finally {
      setExporting(false);
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="grid gap-4">
      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="flex flex-wrap items-end gap-3">
        <SearchInput placeholder={L('छात्र का नाम खोजें…', 'Search student name…')} onSearch={setQ} />
        <label className="grid gap-1 text-xs font-bold text-muted">
          {L('टेस्ट प्रकार', 'Test type')}
          <select
            value={testType}
            onChange={(e) => setTestType(e.target.value as TestTypeValue | '')}
            className="rounded-md border border-line px-3 py-2 text-sm text-ink outline-none focus:border-orange-500"
          >
            <option value="">{L('सभी प्रकार', 'All types')}</option>
            {TEST_TYPES.map((t) => (
              <option key={t} value={t}>{hi ? TYPE_LABEL[t].hi : TYPE_LABEL[t].en}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs font-bold text-muted">
          {L('से तारीख़', 'From date')}
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-line px-3 py-2 text-sm text-ink outline-none focus:border-orange-500" />
        </label>
        <label className="grid gap-1 text-xs font-bold text-muted">
          {L('तक तारीख़', 'To date')}
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-line px-3 py-2 text-sm text-ink outline-none focus:border-orange-500" />
        </label>
        <button
          type="button"
          onClick={() => void exportCsv()}
          disabled={exporting || !data || data.total === 0}
          className="ml-auto rounded-md border border-line px-3 py-2 text-xs font-extrabold text-navy-900 hover:bg-surface-soft disabled:opacity-50"
        >
          {exporting ? L('एक्सपोर्ट हो रहा है…', 'Exporting…') : L('CSV डाउनलोड करें', 'Download CSV')}
        </button>
      </div>

      {data && data.total > 0 ? (
        <p className="text-xs text-muted">{L(`कुल ${data.total} रिकॉर्ड`, `${data.total} record${data.total === 1 ? '' : 's'} total`)}</p>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-surface-soft text-xs uppercase text-muted">
            <tr>
              <th className="px-3 py-2">{L('छात्र', 'Student')}</th>
              <th className="px-3 py-2">{L('टेस्ट', 'Test')}</th>
              <th className="px-3 py-2">{L('प्रकार', 'Type')}</th>
              <th className="px-3 py-2">{L('स्कोर', 'Score')}</th>
              <th className="px-3 py-2">{L('पास/फ़ेल', 'Pass/Fail')}</th>
              <th className="px-3 py-2">{L('सबमिट किया गया', 'Submitted')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data?.items.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-6 text-center text-xs text-muted">{L('कोई रिकॉर्ड नहीं मिला।', 'No records found.')}</td></tr>
            ) : (
              data?.items.map((r) => (
                <tr key={r.attemptId}>
                  <td className="px-3 py-2 font-bold text-ink">
                    <Link href={`/${locale}/admin/reports/student/${r.studentId}`} className="hover:underline">{r.studentName}</Link>
                  </td>
                  <td className="px-3 py-2 text-ink">
                    <Link href={`/${locale}/admin/reports/test-records/${r.testVersionId}`} className="hover:underline">{r.testTitleEn}</Link>
                  </td>
                  <td className="px-3 py-2 text-muted">{hi ? TYPE_LABEL[r.testType].hi : TYPE_LABEL[r.testType].en}</td>
                  <td className="px-3 py-2 font-extrabold text-navy-900">{r.scorePercent === null ? '—' : `${r.scorePercent}%`} <span className="font-normal text-muted">({r.score}/{r.maxScore})</span></td>
                  <td className="px-3 py-2">
                    {r.passed === null ? (
                      <span className="text-muted">—</span>
                    ) : r.passed ? (
                      <span className="rounded-full bg-teal-100 px-2 py-0.5 text-xs font-extrabold text-success">{L('पास', 'Pass')}</span>
                    ) : (
                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-extrabold text-danger">{L('फ़ेल', 'Fail')}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted">{r.submittedAt ? new Date(r.submittedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > 0 ? (
        <div className="flex items-center justify-center gap-3 text-xs font-bold text-muted">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-md border border-line px-3 py-1.5 hover:bg-surface-soft disabled:opacity-40">
            {L('पिछला', 'Previous')}
          </button>
          <span>{L(`पृष्ठ ${page} / ${totalPages}`, `Page ${page} of ${totalPages}`)}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="rounded-md border border-line px-3 py-1.5 hover:bg-surface-soft disabled:opacity-40">
            {L('अगला', 'Next')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
