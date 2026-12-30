'use client';
import { useState } from 'react';
import { Alert } from '@rajyarank/ui';
import type { SyllabusLibraryView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

/** Syllabuses the tutor read on official pages and keeps for other students (OL-12). */
export function SyllabusLibraryPanel({ initial, locale }: { initial: SyllabusLibraryView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const day = (d: string) => new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(d));

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ tone: 'success', text: await work() });
    } catch (e) {
      setMessage({ tone: 'error', text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  }
  const check = (row: SyllabusLibraryView) =>
    run(async () => {
      const saved = await apiFetch<SyllabusLibraryView>(`/admin/syllabus-library/${row.id}`, { method: 'PATCH', body: JSON.stringify({ checked: !row.checkedAt }) });
      setRows((all) => all.map((r) => (r.id === saved.id ? saved : r)));
      return saved.checkedAt ? L(`${saved.title} जाँचा हुआ है।`, `${saved.title} is marked as checked.`) : L(`${saved.title} से जाँच का निशान हटा।`, `${saved.title} is no longer marked as checked.`);
    });
  function remove(row: SyllabusLibraryView) {
    if (!window.confirm(L(`${row.title} हटाएँ? अगला विद्यार्थी पूछेगा तो नया बनेगा।`, `Remove ${row.title}? A new one is written when a student next asks.`))) return;
    void run(async () => {
      await apiFetch(`/admin/syllabus-library/${row.id}`, { method: 'DELETE' });
      setRows((all) => all.filter((r) => r.id !== row.id));
      return L(`${row.title} हटाया गया।`, `${row.title} removed.`);
    });
  }

  const action = 'min-h-[36px] px-2 text-xs font-bold hover:underline disabled:opacity-50';
  return (
    <section aria-labelledby="syllabus-library" className="mt-8 max-w-4xl rounded-lg border border-line bg-white p-5">
      <h2 id="syllabus-library" className="text-base font-extrabold text-navy-900">{L('ट्यूटर के बनाए सिलेबस', 'Syllabuses written by the tutor')}</h2>
      <p className="mt-1 text-sm text-muted">
        {L(
          'ये आधिकारिक पेज पढ़कर बने हैं (90 दिन तक दिखते हैं) या, कोई पेज न मिलने पर, AI के अपने ज्ञान से लिखे गए हैं ("AI से लिखा", 30 दिन तक)। दूसरे विद्यार्थियों को भी दिखते हैं। मिलाकर जाँचा हुआ निशान लगाएँ, या गलत हो तो हटाएँ। विद्यार्थी आपकी जाँच का इंतज़ार नहीं करते।',
          'Each was either read from an official page (shown for 90 days) or, when no page was found, written from the AI’s own knowledge ("AI-written", shown for 30 days). Both are shown to other students. Compare and mark one checked, or remove it if it is wrong. Students don’t wait for your check.',
        )}
      </p>
      {message ? <div className="mt-3"><Alert tone={message.tone}>{message.text}</Alert></div> : null}
      {rows.length === 0 ? <p className="mt-4 text-sm text-muted">{L('अभी कोई नहीं है।', 'None yet.')}</p> : (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {rows.map((r) => (
            <li key={r.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-bold text-navy-900">
                    {r.title} <span className="text-xs font-normal text-muted">({r.locale === 'hi' ? L('हिंदी', 'Hindi') : L('अंग्रेज़ी', 'English')})</span>
                    {r.source === 'AI' ? <span className="ml-2 text-xs font-bold text-[#7A3E00]">{L('AI से लिखा', 'AI-written')}</span> : null}
                    {r.checkedAt ? <span className="ml-2 text-xs font-bold text-teal-700">{L('जाँचा हुआ', 'Checked')}</span> : null}
                  </p>
                  <p className="break-words text-xs text-muted">
                    {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">{r.sourceTitle}</a> : L('कोई आधिकारिक पेज नहीं — AI के अपने ज्ञान से', 'No official page — from the AI’s own knowledge')} · {L(`${day(r.builtAt)} को पढ़ा`, `read ${day(r.builtAt)}`)}
                  </p>
                </div>
                <button type="button" disabled={busy} aria-label={r.checkedAt ? L(`${r.title} से निशान हटाएँ`, `Unmark ${r.title}`) : L(`${r.title} जाँचा हुआ`, `Mark ${r.title} as checked`)} onClick={() => void check(r)} className={`${action} text-orange-600`}>{r.checkedAt ? L('निशान हटाएँ', 'Unmark') : L('जाँचा हुआ', 'Mark checked')}</button>
                <button type="button" disabled={busy} aria-label={L(`${r.title} हटाएँ`, `Remove ${r.title}`)} onClick={() => remove(r)} className={`${action} text-danger`}>{L('हटाएँ', 'Remove')}</button>
              </div>
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer font-bold text-navy-900">{L(`${r.topics.length} टॉपिक देखें`, `See ${r.topics.length} topics`)}</summary>
                <ul className="mt-1 max-h-[320px] list-disc overflow-y-auto pl-5">
                  {r.topics.map((t, i) => <li key={i}>{[t.subject, t.chapter, t.name].filter(Boolean).join(' › ')}</li>)}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
