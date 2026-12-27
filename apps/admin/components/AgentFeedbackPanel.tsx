'use client';
import { useState } from 'react';
import { Alert, Button } from '@rajyarank/ui';
import type { AgentFeedbackReviewView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { istDateTime } from '@/lib/format-date';

/** The weekly "This looks wrong" review list (OL-13 part 6). No student or
 *  chat identity in it — only the flagged reply's own text. */
export function AgentFeedbackPanel({ initial, locale }: { initial: AgentFeedbackReviewView[]; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [reports, setReports] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function reload(open: boolean) {
    setOnlyOpen(open);
    setMessage(null);
    try {
      setReports(await apiFetch<AgentFeedbackReviewView[]>(`/admin/agent-feedback${open ? '?status=OPEN' : ''}`));
    } catch (e) {
      setMessage({ tone: 'error', text: (e as ApiError).message });
    }
  }

  function review(report: AgentFeedbackReviewView, addedToTestSet: boolean) {
    setBusy(report.id);
    setMessage(null);
    apiFetch<AgentFeedbackReviewView>(`/admin/agent-feedback/${report.id}/review`, { method: 'POST', body: JSON.stringify({ addedToTestSet }) })
      .then((saved) => {
        setReports((all) => (onlyOpen ? all.filter((r) => r.id !== saved.id) : all.map((r) => (r.id === saved.id ? saved : r))));
        setMessage({ tone: 'success', text: addedToTestSet ? L('समीक्षा हो गई और टेस्ट सेट में जोड़ा गया।', 'Reviewed and added to the test set.') : L('समीक्षा हो गई।', 'Reviewed.') });
      })
      .catch((e) => setMessage({ tone: 'error', text: (e as ApiError).message }))
      .finally(() => setBusy(null));
  }

  return (
    <section aria-labelledby="agent-feedback" className="mt-8 max-w-4xl rounded-lg border border-line bg-white p-5">
      <h2 id="agent-feedback" className="text-base font-extrabold text-navy-900">{L('"यह ग़लत लगा" की समीक्षा', '"This looks wrong" review')}</h2>
      <p className="mt-1 text-sm text-muted">
        {L(
          'छात्रों के दिए गए रिपोर्ट, हर हफ़्ते समीक्षा के लिए। किसी छात्र की पहचान या बाकी बातचीत यहाँ नहीं दिखती — सिर्फ़ जिस जवाब पर रिपोर्ट हुई, वह जवाब।',
          'What students have reported, for a weekly look. No student identity or the rest of the chat — just the reply that was flagged.',
        )}
      </p>
      <div className="mt-3 flex gap-2" role="group" aria-label={L('दिखाएँ', 'Show')}>
        <button type="button" onClick={() => void reload(true)} aria-pressed={onlyOpen} className={`rounded-full border px-3 py-1 text-xs font-semibold ${onlyOpen ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line bg-white text-muted'}`}>{L('खुले', 'Open')}</button>
        <button type="button" onClick={() => void reload(false)} aria-pressed={!onlyOpen} className={`rounded-full border px-3 py-1 text-xs font-semibold ${!onlyOpen ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line bg-white text-muted'}`}>{L('सभी', 'All')}</button>
      </div>
      {message ? <div className="mt-3"><Alert tone={message.tone}>{message.text}</Alert></div> : null}
      {reports.length === 0 ? (
        <p className="mt-4 text-sm text-muted">{L('कोई रिपोर्ट नहीं है।', 'No reports.')}</p>
      ) : (
        <ul className="mt-4 max-h-[480px] divide-y divide-line overflow-y-auto border-y border-line">
          {reports.map((r) => (
            <li key={r.id} className="py-3 text-sm">
              <p className="whitespace-pre-wrap text-navy-900">{r.messageText}</p>
              {r.comment ? <p className="mt-1 text-xs text-muted">{L('छात्र की टिप्पणी: ', 'Student’s comment: ')}{r.comment}</p> : null}
              <p className="mt-1 text-[11px] text-muted">
                {istDateTime(r.createdAt)}
                {r.status === 'REVIEWED' ? ` · ${L('समीक्षा हो चुकी है', 'Already reviewed')}${r.addedToTestSet ? ` · ${L('टेस्ट सेट में', 'In the test set')}` : ''}` : ''}
              </p>
              {r.status === 'OPEN' ? (
                <div className="mt-2 flex gap-2">
                  <Button type="button" variant="outline" loading={busy === r.id} disabled={busy !== null} onClick={() => review(r, false)} className="min-h-[32px] px-3 text-xs">{L('समीक्षा हो गई', 'Mark reviewed')}</Button>
                  <Button type="button" variant="outline" loading={busy === r.id} disabled={busy !== null} onClick={() => review(r, true)} className="min-h-[32px] px-3 text-xs">{L('समीक्षा हो गई + टेस्ट सेट में जोड़ें', 'Mark reviewed + add to test set')}</Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
