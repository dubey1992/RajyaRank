'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@rajyarank/ui';
import type { CustomTopicView, PersonalQuizView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';

const inputCls = 'mb-3 w-full rounded-md border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-500';

export function MyQuizzesList({
  initial,
  topics,
  initialTopicId,
  locale,
  aiTestsOn = false,
}: {
  initial: PersonalQuizView[];
  topics: CustomTopicView[];
  initialTopicId: string | null;
  locale: 'hi' | 'en';
  /** AU-01 — shows the "Make a test" entry point when the switch is on. */
  aiTestsOn?: boolean;
}) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const router = useRouter();
  // No local mutation needed — a successful create() navigates straight to
  // the new quiz's own page instead of updating this list in place.
  const quizzes = initial;
  const [creating, setCreating] = useState(!!initialTopicId || initial.length === 0);
  const [title, setTitle] = useState('');
  const [topicId, setTopicId] = useState(initialTopicId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setError(null);
    if (!title.trim()) return setError(L('कृपया शीर्षक दर्ज करें।', 'Please enter a title.'));
    setBusy(true);
    try {
      const created = await apiFetch<PersonalQuizView>('/student/my-quizzes', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim(), customTopicId: topicId || undefined }),
      });
      // Straight into the new quiz's editor to start adding questions —
      // staying on the list would leave the student to click their own
      // just-created card, an extra step a live walkthrough caught as
      // genuinely awkward.
      router.push(`/${locale}/my-quizzes/${created.id}`);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  const topicById = new Map(topics.map((t) => [t.id, t]));

  return (
    <div className="grid gap-4">
      {aiTestsOn ? (
        <Link href={`/${locale}/my-quizzes/make`} className="flex items-center justify-between gap-3 rounded-[15px] border border-dashed border-orange-300 bg-orange-50 p-4 hover:bg-orange-100">
          <div>
            <div className="text-[14px] font-black text-navy-950">{L('AI से टेस्ट बनाएँ', 'Make a test with AI')}</div>
            <div className="mt-0.5 text-[11px] text-muted">{L('अपने टॉपिक से एक टाइम्ड टेस्ट, तुरंत', 'A timed test from your own topics, right away')}</div>
          </div>
          <span className="shrink-0 text-[11px] font-black text-orange-600">{L('शुरू करें', 'Start')} →</span>
        </Link>
      ) : null}
      <div className="rounded-[15px] border border-line bg-white p-4">
        {creating ? (
          <div>
            <h2 className="mb-3 text-sm font-black text-navy-950">{L('नया प्रैक्टिस टेस्ट बनाएँ', 'Create a practice test')}</h2>
            <input className={inputCls} placeholder={L('शीर्षक, जैसे: राजनीति शास्त्र मूल बातें', 'Title, e.g. Polity Basics')} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
            {topics.length ? (
              <select className={inputCls} value={topicId} onChange={(e) => setTopicId(e.target.value)}>
                <option value="">{L('किसी विषय से जोड़ें (वैकल्पिक)', 'Link to a topic (optional)')}</option>
                {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            ) : null}
            {error ? <p className="mb-2 text-xs font-bold text-danger">{error}</p> : null}
            <div className="flex gap-2">
              <Button type="button" loading={busy} onClick={() => void create()}>{L('बनाएँ', 'Create')}</Button>
              {quizzes.length ? (
                <button type="button" onClick={() => setCreating(false)} className="rounded-md px-3 py-2 text-xs font-bold text-muted hover:bg-surface-soft">
                  {L('रद्द करें', 'Cancel')}
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setCreating(true)} className="rounded-md bg-orange-500 px-3 py-2 text-xs font-bold text-white hover:bg-orange-600">
            + {L('नया प्रैक्टिस टेस्ट', 'New practice test')}
          </button>
        )}
      </div>

      {quizzes.length === 0 && !creating ? (
        <div className="rounded-xl border border-line bg-white p-6 text-center">
          <p className="text-sm font-bold text-ink">
            {L('अभी तक कोई प्रैक्टिस टेस्ट नहीं', 'No practice tests yet')}
          </p>
          <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-muted">
            {L(
              'अपना MCQ टेस्ट बनाएँ — एक-एक करके सवाल टाइप करें, या एक साथ कई सवालों का ब्लॉक पेस्ट/अपलोड करें, वे अपने आप पार्स हो जाएँगे। जब चाहें टेस्ट दें और तुरंत स्कोर व व्याख्या पाएँ — किसी विषय से जोड़ने पर गलत जवाब पर रिवीज़न अपने आप शेड्यूल हो जाता है।',
              "Build your own MCQ test: type questions one at a time, or paste/upload a block of many at once and they'll be parsed automatically. Take it whenever you're ready for an instant score with explanations — link it to a topic and a wrong answer will auto-schedule a revision session for you.",
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-2.5">
          {quizzes.map((q) => {
            const topic = q.customTopicId ? topicById.get(q.customTopicId) : null;
            return (
              <Link key={q.id} href={`/${locale}/my-quizzes/${q.id}`} className="flex items-center justify-between gap-3 rounded-[15px] border border-line bg-white p-4 hover:bg-surface-soft">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {q.madeByAi ? <span className="rounded-full bg-[#f1e9ff] px-2 py-0.5 text-[9px] font-black text-[#7c3aed]">{L('RajyaRank AI द्वारा बनाया गया', 'Made by RajyaRank AI')}</span> : null}
                    {topic ? <span className="rounded-full bg-surface-soft px-2 py-0.5 text-[9px] font-black text-muted">{topic.name}</span> : null}
                    {q.bestScore !== null ? (
                      <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[9px] font-black text-teal-600">{Math.round(q.bestScore)}% {L('सर्वश्रेष्ठ', 'best')}</span>
                    ) : null}
                  </div>
                  <div className="mt-1 truncate text-[14px] font-extrabold text-ink">{q.title}</div>
                  <div className="mt-0.5 text-[10.5px] text-muted">{q.questionCount} {L('सवाल', 'questions')}{q.durationMinutes ? ` · ${q.durationMinutes} ${L('मिनट', 'min')}` : ''}</div>
                </div>
                <span className="shrink-0 text-[11px] font-black text-orange-600">{L('खोलें', 'Open')} →</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
