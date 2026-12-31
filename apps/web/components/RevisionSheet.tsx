'use client';
import { useEffect, useState } from 'react';
import { Alert, Button } from '@rajyarank/ui';
import type { RevisionSheetView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { tutorErrorText } from '@/lib/tutor';
import { TutorReply } from './TutorReply';

type Tab = 'notes' | 'flashcards' | 'onePage';

/** AU-07 — notes, flashcards and a one-page revision sheet for a topic
 *  already learned (TopicSession.check.passed), made once and kept for
 *  revision from then on. Shown on the topic's own "Topic done" screen. */
export function RevisionSheet({ sessionId, locale }: { sessionId: string; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [sheet, setSheet] = useState<RevisionSheetView | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>('notes');
  const [flipped, setFlipped] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSheet(undefined);
    apiFetch<RevisionSheetView | null>(`/student/topic-sessions/${sessionId}/revision-sheet?locale=${locale}`)
      .then(setSheet)
      .catch(() => setSheet(null));
  }, [sessionId, locale]);

  async function make() {
    setBusy(true);
    setError(null);
    try {
      setSheet(await apiFetch<RevisionSheetView>(`/student/topic-sessions/${sessionId}/revision-sheet?locale=${locale}`, { method: 'POST' }));
    } catch (e) {
      setError(tutorErrorText(e, locale));
    } finally {
      setBusy(false);
    }
  }

  if (sheet === undefined) return null;

  if (!sheet) {
    return (
      <div className="mt-4 rounded-2xl border border-site-rule bg-site-mist p-4">
        <p className="mb-2 text-sm font-bold text-site-ink">{L('नोट्स, फ़्लैशकार्ड और रिवीज़न शीट बनाएँ', 'Make notes, flashcards and a revision sheet')}</p>
        {error ? <div className="mb-2"><Alert tone="error">{error}</Alert></div> : null}
        <Button type="button" variant="outline" loading={busy} className="min-h-[44px]" onClick={() => void make()}>
          {L('रिवीज़न शीट बनाएँ', 'Make a revision sheet')}
        </Button>
      </div>
    );
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'notes', label: L('नोट्स', 'Notes') },
    { key: 'flashcards', label: L('फ़्लैशकार्ड', 'Flashcards') },
    { key: 'onePage', label: L('एक-पेज शीट', 'One-page sheet') },
  ];

  return (
    <div data-testid="revision-sheet" className="mt-4 rounded-2xl border border-site-rule bg-white p-4">
      <p className="mb-3 text-sm font-black text-site-ink">{L('रिवीज़न के लिए', 'For revision')}</p>
      <div role="tablist" aria-label={L('रिवीज़न शीट', 'Revision sheet')} className="mb-3 flex gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`min-h-[40px] flex-1 rounded-full px-2 text-xs font-extrabold ${tab === t.key ? 'bg-site-ink text-white' : 'bg-site-mist text-site-body hover:bg-site-rule'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'notes' ? <div className="tutor-text [&>div]:max-w-none [&>div]:bg-transparent [&>div]:p-0 [&>div]:text-[15px]"><TutorReply text={sheet.notes} /></div> : null}

      {tab === 'onePage' ? <div className="tutor-text [&>div]:max-w-none [&>div]:bg-transparent [&>div]:p-0 [&>div]:text-[15px]"><TutorReply text={sheet.onePage} /></div> : null}

      {tab === 'flashcards' ? (
        <ol className="grid gap-3 sm:grid-cols-2">
          {sheet.flashcards.map((c, i) => {
            const open = flipped.has(i);
            return (
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={open}
                  onClick={() => setFlipped((s) => { const next = new Set(s); if (next.has(i)) next.delete(i); else next.add(i); return next; })}
                  className="min-h-[96px] w-full rounded-xl border border-site-rule bg-site-mist p-3 text-left hover:bg-site-rule"
                >
                  <span className="mb-1 block text-[10px] font-black uppercase tracking-wide text-site-body">{open ? L('उत्तर', 'Answer') : L('सवाल — देखने के लिए दबाएँ', 'Question — tap to see the answer')}</span>
                  <span className="block break-words font-bold text-site-ink">{open ? c.back : c.front}</span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
