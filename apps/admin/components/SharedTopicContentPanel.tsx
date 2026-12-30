'use client';
import { useState } from 'react';
import { Alert } from '@rajyarank/ui';
import type { SharedTopicLessonView, SharedTopicQuestionSetView, SharedTopicRef } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

/** Learn/Examples content and checked Practice/Check question sets a topic
 *  session reuses across students (OL shared-content reuse). */
export function SharedTopicContentPanel({ initialLessons, initialQuestionSets, locale }: { initialLessons: SharedTopicLessonView[]; initialQuestionSets: SharedTopicQuestionSetView[]; locale: 'hi' | 'en' }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [lessons, setLessons] = useState(initialLessons);
  const [sets, setSets] = useState(initialQuestionSets);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const day = (d: string) => new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(d));
  // The topic's own name in the viewer's language, falling back to the raw
  // id only if the topic itself couldn't be looked up.
  const topicName = (topic: SharedTopicRef | null, topicId: string) => (topic ? (hi ? topic.nameHi : topic.nameEn) : topicId);
  // Subject + class level (school-track only), folded into the same
  // parenthetical the row already shows its locale/level details in.
  const topicMeta = (topic: SharedTopicRef | null): string[] => {
    if (!topic) return [];
    const subject = hi ? topic.subjectHi : topic.subjectEn;
    return [subject, topic.classLevel != null ? L(`कक्षा ${topic.classLevel}`, `Class ${topic.classLevel}`) : null].filter((x): x is string => !!x);
  };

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
  function removeLesson(row: SharedTopicLessonView) {
    if (!window.confirm(L('यह साझा पाठ हटाएँ? अगला विद्यार्थी पूछेगा तो नया बनेगा।', 'Remove this shared lesson? A new one is written when a student next asks.'))) return;
    void run(async () => {
      await apiFetch(`/admin/shared-topic-content/lessons/${row.id}`, { method: 'DELETE' });
      setLessons((all) => all.filter((r) => r.id !== row.id));
      return L('साझा पाठ हटाया गया।', 'Shared lesson removed.');
    });
  }
  function removeSet(row: SharedTopicQuestionSetView) {
    if (!window.confirm(L('यह साझा सवाल सेट हटाएँ? अगला विद्यार्थी पूछेगा तो नया बनेगा।', 'Remove this shared question set? A new one is written when a student next asks.'))) return;
    void run(async () => {
      await apiFetch(`/admin/shared-topic-content/question-sets/${row.id}`, { method: 'DELETE' });
      setSets((all) => all.filter((r) => r.id !== row.id));
      return L('साझा सवाल सेट हटाया गया।', 'Shared question set removed.');
    });
  }

  const action = 'min-h-[36px] px-2 text-xs font-bold hover:underline disabled:opacity-50 text-danger';
  return (
    <section aria-labelledby="shared-topic-content" className="mt-8 max-w-4xl rounded-lg border border-line bg-white p-5">
      <h2 id="shared-topic-content" className="text-base font-extrabold text-navy-900">{L('साझा टॉपिक सेशन कंटेंट', 'Shared topic-session content')}</h2>
      <p className="mt-1 text-sm text-muted">
        {L(
          'ये किसी आधिकारिक टॉपिक के लिए लिखे और जाँचे गए हैं, और उसी पाठ पर पहुँचने वाले दूसरे विद्यार्थियों को भी 180 दिन तक दिखते हैं। गलत हो तो हटाएँ — विद्यार्थी आपकी जाँच का इंतज़ार नहीं करते।',
          'Each was written and checked for an official topic, and is shown for 180 days to other students who reach the same lesson. Remove one if it is wrong — students don’t wait for your check.',
        )}
      </p>
      {message ? <div className="mt-3"><Alert tone={message.tone}>{message.text}</Alert></div> : null}

      <h3 className="mt-5 text-sm font-extrabold text-navy-900">{L('सीखें और उदाहरण', 'Learn and Examples')}</h3>
      {lessons.length === 0 ? <p className="mt-2 text-sm text-muted">{L('अभी कोई नहीं है।', 'None yet.')}</p> : (
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {lessons.map((r) => (
            <li key={r.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-bold text-navy-900">
                    {topicName(r.topic, r.topicId)} <span className="text-xs font-normal text-muted">({[...topicMeta(r.topic), r.locale === 'hi' ? L('हिंदी', 'Hindi') : L('अंग्रेज़ी', 'English'), r.ageMode, r.level || L('—', '—')].join(', ')})</span>
                  </p>
                  <p className="text-xs text-muted">{L(`${r.timesUsed} बार इस्तेमाल · ${day(r.createdAt)} को बना`, `used ${r.timesUsed} times \u00b7 made ${day(r.createdAt)}`)}</p>
                </div>
                <button type="button" disabled={busy} aria-label={L('हटाएँ', 'Remove')} onClick={() => removeLesson(r)} className={action}>{L('हटाएँ', 'Remove')}</button>
              </div>
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer font-bold text-navy-900">{L('कंटेंट देखें', 'See content')}</summary>
                <p className="mt-1 whitespace-pre-wrap">{r.content.explanation}</p>
              </details>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-5 text-sm font-extrabold text-navy-900">{L('अभ्यास और जाँच के सवाल', 'Practice and Check questions')}</h3>
      {sets.length === 0 ? <p className="mt-2 text-sm text-muted">{L('अभी कोई नहीं है।', 'None yet.')}</p> : (
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {sets.map((r) => (
            <li key={r.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-bold text-navy-900">
                    {topicName(r.topic, r.topicId)} <span className="text-xs font-normal text-muted">({[...topicMeta(r.topic), r.kind === 'practice' ? L('अभ्यास', 'Practice') : L('जाँच', 'Check'), r.locale === 'hi' ? L('हिंदी', 'Hindi') : L('अंग्रेज़ी', 'English')].join(', ')})</span>
                  </p>
                  <p className="text-xs text-muted">{L(`${r.timesUsed} बार इस्तेमाल · ${day(r.createdAt)} को बना · ${r.questions.length} सवाल`, `used ${r.timesUsed} times \u00b7 made ${day(r.createdAt)} \u00b7 ${r.questions.length} questions`)}</p>
                </div>
                <button type="button" disabled={busy} aria-label={L('हटाएँ', 'Remove')} onClick={() => removeSet(r)} className={action}>{L('हटाएँ', 'Remove')}</button>
              </div>
              <details className="mt-1 text-xs">
                <summary className="cursor-pointer font-bold text-navy-900">{L('सवाल देखें', 'See questions')}</summary>
                <ul className="mt-1 list-disc pl-5">
                  {r.questions.map((q) => <li key={q.id}>{q.text}</li>)}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
