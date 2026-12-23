'use client';
import { useState } from 'react';
import type { EligibilityCheckResult, EligibilityVerdict } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

function Pill({ verdict, hi }: { verdict: EligibilityVerdict; hi: boolean }) {
  const styles: Record<EligibilityVerdict, string> = {
    MATCH: 'bg-teal-100 text-success',
    MISMATCH: 'bg-red-50 text-danger',
    UNKNOWN: 'bg-surface-soft text-muted',
    NOT_APPLICABLE: 'bg-surface-soft text-muted',
  };
  const labels: Record<EligibilityVerdict, [string, string]> = {
    MATCH: ['मेल खाता है', 'Matches'],
    MISMATCH: ['मेल नहीं खाता', "Doesn't match"],
    UNKNOWN: ['पता नहीं', "Can't tell"],
    NOT_APPLICABLE: ['कोई प्रतिबंध नहीं', 'Not restricted'],
  };
  const [h, e] = labels[verdict];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${styles[verdict]}`}>{hi ? h : e}</span>;
}

export function ExamNoticeEligibility({ noticeId, locale }: { noticeId: string; locale: string }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [result, setResult] = useState<EligibilityCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setChecking(true);
    setError(null);
    try {
      const res = await apiFetch<EligibilityCheckResult>(`/student/exam-notices/${noticeId}/eligibility`);
      setResult(res);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setChecking(false);
    }
  }

  if (!result) {
    return (
      <div className="mt-3">
        <button type="button" onClick={() => void check()} disabled={checking} className="rounded-md border border-orange-500 px-3 py-1.5 text-xs font-extrabold text-orange-600 hover:bg-orange-50 disabled:opacity-50">
          {checking ? L('जाँच हो रही है…', 'Checking…') : L('क्या मैं पात्र हूँ?', 'Am I eligible?')}
        </button>
        {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
      </div>
    );
  }

  const overallCopy: Record<EligibilityCheckResult['overall'], [string, string]> = {
    ELIGIBLE: ['आप पात्र दिख रहे हैं', 'You look eligible'],
    NOT_ELIGIBLE: ['आप पात्र नहीं लगते', "You don't look eligible"],
    UNKNOWN: ['हम निश्चित रूप से नहीं बता सकते', "We can't tell for sure"],
  };
  const [oh, oe] = overallCopy[result.overall];

  return (
    <div className="mt-3 rounded-md border border-line bg-surface-soft p-3">
      <p className="mb-2 text-sm font-extrabold text-navy-900">{hi ? oh : oe}</p>
      <div className="grid gap-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">{L('आयु', 'Age')}{result.age.minAge != null || result.age.maxAge != null ? ` (${result.age.minAge ?? '…'}–${result.age.maxAge ?? '…'})` : ''}</span>
          <Pill verdict={result.age.verdict} hi={hi} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">{L('योग्यता', 'Qualification')}</span>
          <Pill verdict={result.qualification.verdict} hi={hi} />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted">{L('श्रेणी', 'Category')}</span>
          <Pill verdict={result.category.verdict} hi={hi} />
        </div>
      </div>
      {result.overall === 'UNKNOWN' ? (
        <p className="mt-2 text-xs text-muted">
          {L('अपनी प्रोफ़ाइल में योग्यता/श्रेणी/जन्मतिथि भरें ताकि हम सटीक बता सकें।', 'Fill in your qualification/category/date of birth in your profile for an exact answer.')}
        </p>
      ) : null}
      <p className="mt-2 text-[11px] text-muted">{L('यह एक नियम-आधारित जाँच है, अंतिम सूचना हमेशा आधिकारिक दस्तावेज़ में देखें।', 'This is a rule-based check — always confirm against the official notice.')}</p>
    </div>
  );
}
