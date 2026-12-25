'use client';
import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Alert, Button, Field } from '@rajyarank/ui';
import { studyLabel, type AddMyTopics, type AddMyTopicsResult, type MySubjectsView, type MyTopicView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { AddTopics } from './AddTopics';
import { PhotoTopics } from './PhotoTopics';
import { topicHref } from '@/lib/topic-session';

/** Why the photo can't be used yet. Typing and speaking always work. */
export type PhotoGate = 'off' | 'age' | 'consent' | null;
type Mode = 'type' | 'say' | 'photo';

/** The API explains its refusals. No connection or a server fault gets our own words. */
export function saveErrorText(e: unknown, hi: boolean): string {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  if (code && code !== 'INTERNAL_ERROR' && code !== 'VALIDATION_FAILED' && message) return message;
  return hi ? 'सेव नहीं हुआ। अपना इंटरनेट जाँचें और फिर कोशिश करें।' : 'That wasn’t saved. Check your internet and try again.';
}

const ICONS: Record<Mode, ReactNode> = {
  type: <path d="M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4" />,
  say: <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" />,
  photo: <path d="M4 8h3l2-3h6l2 3h3v11H4V8Zm8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
};

export function MySubjects({ locale, initial, gate, voice, first, sessions }: { locale: 'hi' | 'en'; initial: MySubjectsView; gate: PhotoGate; voice: boolean; first: Mode | null; /** Topics open in a session (OL-05). */ sessions: boolean }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [topics, setTopics] = useState(initial.topics);
  const [mode, setMode] = useState<Mode | null>(first);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const subjects = useMemo(() => groupTopics(topics), [topics]);
  const subjectNames = subjects.flatMap((s) => s.name ?? []);
  const study = studyLabel(initial, hi);

  /** Throws when it wasn't saved, so the form keeps what was typed. */
  async function save(input: AddMyTopics) {
    const res = await apiFetch<AddMyTopicsResult>('/student/my-subjects/topics', { method: 'POST', body: JSON.stringify(input) });
    setTopics(res.topics);
    setError(null);
    const added = L(`${res.added} टॉपिक जुड़ गए।`, `${res.added} topic${res.added === 1 ? '' : 's'} added.`);
    const skipped = res.skipped ? ` ${L(`${res.skipped} पहले से थे।`, `${res.skipped} already in your list.`)}` : '';
    setNotice(added + skipped);
  }

  async function reload() {
    setTopics((await apiFetch<MySubjectsView>('/student/my-subjects')).topics);
  }

  async function remove(topic: MyTopicView) {
    if (!window.confirm(L(`"${topic.name}" हटाएँ?`, `Remove “${topic.name}”?`))) return;
    setNotice(null);
    try {
      await apiFetch(`/student/study-plan/custom-topics/${topic.id}`, { method: 'DELETE' });
      setTopics((all) => all.filter((t) => t.id !== topic.id));
      setError(null);
    } catch (e) {
      setError(saveErrorText(e, hi));
    }
  }

  const modes: [Mode, string, string][] = [
    ['type', L('लिखें', 'Type'), L('एक या पूरी सूची', 'One, or a whole list')],
    ...(voice ? [['say', L('बोलें', 'Say'), L('बोलकर जोड़ें', 'Speak a topic')] as [Mode, string, string]] : []),
    ['photo', L('फ़ोटो', 'Photo'), L('सिलेबस या होमवर्क', 'Syllabus or homework')],
  ];

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-[26px] font-black tracking-tight text-navy-950 md:text-[34px]">{L('मेरे विषय', 'My subjects')}</h1>
      <p className="mb-4 mt-1 text-sm text-muted">
        {study ? <strong className="text-navy-900">{study}. </strong> : null}
        {L('जो पढ़ना है वह जोड़ें। आपका स्टडी प्लान इसी से बनेगा।', 'Add what you need to learn. Your study plan is made from it.')}
      </p>

      <div role="group" aria-label={L('टॉपिक जोड़ें', 'Add topics')} className={`mb-4 grid gap-2 sm:gap-3 ${modes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {modes.map(([key, name, hint]) => (
          <button
            key={key}
            type="button"
            aria-expanded={mode === key}
            onClick={() => { setNotice(null); setMode(mode === key ? null : key); }}
            className={`flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-3 text-center ${mode === key ? 'border-orange-500 bg-orange-50' : 'border-line bg-white hover:border-orange-500'}`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6 text-orange-600" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[key]}</svg>
            <span className="text-sm font-extrabold text-navy-950">{name}</span>
            <span className="text-[11px] leading-tight text-muted">{hint}</span>
          </button>
        ))}
      </div>

      {notice ? <div className="mb-4"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}

      {mode === 'type' || mode === 'say' ? <AddTopics key={mode} locale={locale} voice={mode === 'say'} subjects={subjectNames} onSave={save} onType={() => setMode('type')} /> : null}
      {mode === 'photo' ? <PhotoTopics locale={locale} gate={gate} onSave={save} onDone={() => setMode(null)} onType={() => setMode('type')} /> : null}

      {topics.length === 0 ? (
        mode ? null : <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">{L('अभी कोई टॉपिक नहीं है। ऊपर से जोड़ना शुरू करें।', 'No topics yet. Start by adding some above.')}</p>
      ) : (
        <>
          {subjects.map((s) => (
            <section key={s.key} className="mb-4 rounded-2xl border border-line bg-white p-4">
              <h2 className="flex items-baseline justify-between gap-3 text-lg font-black text-navy-950">
                <span className="min-w-0 break-words">{s.name ?? L('बिना विषय के', 'No subject yet')}</span>
                <span className="shrink-0 text-xs font-bold text-muted">{L(`${s.done}/${s.total} पूरे`, `${s.done} of ${s.total} done`)}</span>
              </h2>
              {s.chapters.map((c) => (
                <div key={c.key} className="mt-3">
                  {c.name ? <h3 className="mb-1 break-words text-xs font-extrabold uppercase tracking-wide text-muted">{c.name}</h3> : null}
                  <ul className="divide-y divide-line">
                    {c.topics.map((t) => <TopicRow key={t.id} sessions={sessions} locale={locale} topic={t} onRemove={() => void remove(t)} onSaved={reload} />)}
                  </ul>
                </div>
              ))}
            </section>
          ))}
          <Link href={`/${locale}/study-plan`} className="flex min-h-[46px] items-center justify-center rounded-md border border-line bg-white px-4 text-sm font-extrabold text-navy-900 hover:bg-surface-soft">
            {L('आज का स्टडी प्लान देखें', 'See today’s study plan')}
          </Link>
        </>
      )}
    </div>
  );
}

function TopicRow({ sessions, locale, topic, onRemove, onSaved }: { sessions: boolean; locale: 'hi' | 'en'; topic: MyTopicView; onRemove: () => void; onSaved: () => Promise<void> }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: topic.name, subject: topic.subject ?? '', chapter: topic.chapter ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!draft.name.trim()) return setError(L('टॉपिक का नाम लिखें।', 'Enter a topic name.'));
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/student/study-plan/custom-topics/${topic.id}`, { method: 'PATCH', body: JSON.stringify({ name: draft.name, subject: draft.subject, moduleName: draft.chapter }) });
      await onSaved();
      setEditing(false);
    } catch (e) {
      setError(saveErrorText(e, hi));
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    const field = (key: keyof typeof draft, label: string, max: number) => (
      <Field label={label} name={`${topic.id}-${key}`} maxLength={max} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    );
    return (
      <li className="py-3">
        <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          {field('name', L('टॉपिक', 'Topic'), 200)}
          {field('chapter', L('अध्याय', 'Chapter'), 100)}
          {field('subject', L('विषय', 'Subject'), 100)}
          {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>{L('सेव करें', 'Save')}</Button>
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>{L('रद्द करें', 'Cancel')}</Button>
          </div>
        </form>
      </li>
    );
  }

  const link = 'inline-flex min-h-[44px] items-center text-xs font-bold hover:underline';
  return (
    <li className="py-2">
      <p className="break-words text-[15px] font-bold text-ink">
        {topic.done ? <span className="mr-2 rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-extrabold text-success">{L('पूरा', 'Done')}</span> : null}
        {sessions ? <Link href={topicHref(locale, { customTopicId: topic.id })} className="hover:underline">{topic.name}</Link> : topic.name}
      </p>
      <div className="flex flex-wrap items-center gap-x-4">
        {sessions ? <Link href={topicHref(locale, { customTopicId: topic.id })} aria-label={L(`${topic.name} सीखें`, `Learn ${topic.name}`)} className="inline-flex min-h-[44px] items-center rounded-md text-sm font-extrabold text-orange-700 hover:underline">{topic.done ? L('दोहराएँ', 'Revise') : L('सीखें', 'Learn')} →</Link> : null}
        {topic.match?.lessonId ? <Link href={`/${locale}/learn/${topic.match.lessonId}`} className={`${link} text-orange-600`}>{L('RajyaRank का पाठ', 'RajyaRank lesson')}</Link> : null}
        <Link href={`/${locale}/my-quizzes?topic=${topic.id}`} className={`${link} text-navy-900`}>{L('अभ्यास टेस्ट', 'Practice test')}</Link>
        <button type="button" aria-label={L(`${topic.name} बदलें`, `Edit ${topic.name}`)} onClick={() => { setDraft({ name: topic.name, subject: topic.subject ?? '', chapter: topic.chapter ?? '' }); setEditing(true); }} className={`${link} text-muted`}>{L('बदलें', 'Edit')}</button>
        <button type="button" aria-label={L(`${topic.name} हटाएँ`, `Remove ${topic.name}`)} onClick={onRemove} className={`${link} text-muted`}>{L('हटाएँ', 'Remove')}</button>
      </div>
    </li>
  );
}

interface Chapter { key: string; name: string | null; topics: MyTopicView[] }
interface Subject { key: string; name: string | null; chapters: Chapter[]; total: number; done: number }

const sameName = (s: string | null) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Subjects and chapters in the order they were first added. Topics with no
 *  subject come last. */
function groupTopics(topics: MyTopicView[]): Subject[] {
  const subjects = new Map<string, Subject>();
  for (const t of topics) {
    const sKey = sameName(t.subject);
    const subject = subjects.get(sKey) ?? { key: sKey, name: t.subject, chapters: [], total: 0, done: 0 };
    subjects.set(sKey, subject);
    const cKey = sameName(t.chapter);
    let chapter = subject.chapters.find((c) => c.key === cKey);
    if (!chapter) subject.chapters.push((chapter = { key: cKey, name: t.chapter, topics: [] }));
    chapter.topics.push(t);
    subject.total += 1;
    if (t.done) subject.done += 1;
  }
  return [...subjects.values()].sort((a, b) => Number(!a.key) - Number(!b.key));
}
