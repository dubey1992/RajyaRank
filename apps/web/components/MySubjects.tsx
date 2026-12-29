'use client';
import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Alert, Button, Field, SiteCard } from '@rajyarank/ui';
import { studyLabel, type AddMyTopics, type AddMyTopicsResult, type MySubjectsView, type MyTopicView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { saveErrorText } from '@/lib/save-error';
import { AddTopics } from './AddTopics';
import { PhotoTopics } from './PhotoTopics';
import { topicHref } from '@/lib/topic-session';
import { SubjectSummaryCard } from './SubjectSummaryCard';
import { LearnUpdates, type LearnUpdatesData } from './LearnUpdates';

/** Why the photo can't be used yet. Typing and speaking always work. */
export type PhotoGate = 'off' | 'age' | 'consent' | null;
type Mode = 'type' | 'say' | 'photo';

const ICONS: Record<Mode, ReactNode> = {
  type: <path d="M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4" />,
  say: <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" />,
  photo: <path d="M4 8h3l2-3h6l2 3h3v11H4V8Zm8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
};

export function MySubjects({ locale, initial, gate, voice, first, sessions, updates }: { locale: 'hi' | 'en'; initial: MySubjectsView; gate: PhotoGate; voice: boolean; first: Mode | null; /** Topics open in a session (OL-05). */ sessions: boolean; updates: LearnUpdatesData }) {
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
      <h1 className={`text-[27px] font-extrabold tracking-tight text-site-ink md:text-[34px] ${hi ? '' : 'font-display'}`}>{L('मेरे विषय', 'My subjects')}</h1>
      <p className={`mb-4 mt-1 text-sm text-site-body ${hi ? '' : 'font-body'}`}>
        {study ? <strong className="text-site-ink">{study}. </strong> : null}
        {L('जो पढ़ना है वह जोड़ें। आपका स्टडी प्लान इसी से बनेगा।', 'Add what you need to learn. Your study plan is made from it.')}
      </p>

      <div role="group" aria-label={L('टॉपिक जोड़ें', 'Add topics')} className={`mb-4 grid gap-2 sm:gap-3 ${modes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} ${hi ? '' : 'font-body'}`}>
        {modes.map(([key, name, hint]) => (
          <button
            key={key}
            type="button"
            aria-expanded={mode === key}
            onClick={() => { setNotice(null); setMode(mode === key ? null : key); }}
            className={`flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-3 text-center ${mode === key ? 'border-site-saffron bg-site-cream' : 'border-site-rule bg-white hover:border-site-saffron'}`}
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6 text-site-saffron-deep" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[key]}</svg>
            <span className="text-sm font-extrabold text-site-ink">{name}</span>
            <span className="text-[12px] leading-tight text-site-body">{hint}</span>
          </button>
        ))}
      </div>

      {notice ? <div className="mb-4"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? <div className="mb-4"><Alert tone="error">{error}</Alert></div> : null}

      {mode === 'type' || mode === 'say' ? <AddTopics key={mode} locale={locale} voice={mode === 'say'} subjects={subjectNames} onSave={save} onType={() => setMode('type')} /> : null}
      {mode === 'photo' ? <PhotoTopics locale={locale} gate={gate} onSave={save} onDone={() => setMode(null)} onType={() => setMode('type')} /> : null}

      {topics.length === 0 ? (
        <>
          {mode ? null : <p className={`rounded-[20px] border border-dashed border-site-rule p-6 text-center text-sm text-site-body ${hi ? '' : 'font-body'}`}>{L('अभी कोई टॉपिक नहीं है। ऊपर से जोड़ना शुरू करें।', 'No topics yet. Start by adding some above.')}</p>}
          <div className="mt-4">
            <LearnUpdates locale={locale} data={updates} />
          </div>
        </>
      ) : (
        <>
          {subjects.map((s) => (
            <SiteCard key={s.key} className="mb-4">
              <SubjectSummaryCard s={s} locale={locale} />
              {s.chapters.map((c) => (
                <div key={c.key} className="mt-3">
                  {c.name ? <h3 className={`mb-1 break-words text-[13px] font-bold uppercase tracking-wide text-site-body ${hi ? '' : 'font-body'}`}>{c.name}</h3> : null}
                  <ul className="divide-y divide-site-rule">
                    {c.topics.map((t) => <TopicRow key={t.id} sessions={sessions} locale={locale} topic={t} onRemove={() => void remove(t)} onSaved={reload} />)}
                  </ul>
                </div>
              ))}
            </SiteCard>
          ))}
          <div className="mb-4">
            <LearnUpdates locale={locale} data={updates} />
          </div>
          <Link href={`/${locale}/study-plan`} className={`flex min-h-[46px] items-center justify-center rounded-xl border border-site-rule bg-white px-4 text-sm font-bold text-site-ink hover:bg-site-mist ${hi ? '' : 'font-body'}`}>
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

  const link = `inline-flex min-h-[44px] items-center text-[13px] font-bold hover:underline ${hi ? '' : 'font-body'}`;
  return (
    <li className="py-2">
      <p className={`break-words text-[15px] font-semibold text-site-ink ${hi ? '' : 'font-body'}`}>
        {topic.done ? <span className="mr-2 rounded-full bg-site-mint px-2 py-0.5 text-[12px] font-bold text-site-mint-ink">{L('पूरा', 'Done')}</span> : null}
        {sessions ? <Link href={topicHref(locale, { customTopicId: topic.id })} className="hover:underline">{topic.name}</Link> : topic.name}
      </p>
      <div className="flex flex-wrap items-center gap-x-4">
        {sessions ? <Link href={topicHref(locale, { customTopicId: topic.id })} aria-label={L(`${topic.name} सीखें`, `Learn ${topic.name}`)} className={`inline-flex min-h-[44px] items-center rounded-md text-sm font-bold text-site-saffron-deep hover:underline ${hi ? '' : 'font-body'}`}>{topic.done ? L('दोहराएँ', 'Revise') : L('सीखें', 'Learn')} →</Link> : null}
        {topic.match?.lessonId ? <Link href={`/${locale}/learn/${topic.match.lessonId}`} className={`${link} text-site-saffron-deep`}>{L('RajyaRank का पाठ', 'RajyaRank lesson')}</Link> : null}
        <Link href={`/${locale}/my-quizzes?topic=${topic.id}`} className={`${link} text-site-ink`}>{L('अभ्यास टेस्ट', 'Practice test')}</Link>
        <button type="button" aria-label={L(`${topic.name} बदलें`, `Edit ${topic.name}`)} onClick={() => { setDraft({ name: topic.name, subject: topic.subject ?? '', chapter: topic.chapter ?? '' }); setEditing(true); }} className={`${link} text-site-body`}>{L('बदलें', 'Edit')}</button>
        <button type="button" aria-label={L(`${topic.name} हटाएँ`, `Remove ${topic.name}`)} onClick={onRemove} className={`${link} text-site-body`}>{L('हटाएँ', 'Remove')}</button>
      </div>
    </li>
  );
}

export interface Chapter { key: string; name: string | null; topics: MyTopicView[] }
/** `next` is the first not-done topic in the order it was added — null once
 *  every topic in the subject is done. */
export interface Subject { key: string; name: string | null; chapters: Chapter[]; total: number; done: number; next: MyTopicView | null }

const sameName = (s: string | null) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Subjects and chapters in the order they were first added. Topics with no
 *  subject come last. Exported so the compact /learn phone tab (RV-04) can
 *  build the same subject summary cards from the same grouping. */
export function groupTopics(topics: MyTopicView[]): Subject[] {
  const subjects = new Map<string, Subject>();
  for (const t of topics) {
    const sKey = sameName(t.subject);
    const subject = subjects.get(sKey) ?? { key: sKey, name: t.subject, chapters: [], total: 0, done: 0, next: null };
    subjects.set(sKey, subject);
    const cKey = sameName(t.chapter);
    let chapter = subject.chapters.find((c) => c.key === cKey);
    if (!chapter) subject.chapters.push((chapter = { key: cKey, name: t.chapter, topics: [] }));
    chapter.topics.push(t);
    subject.total += 1;
    if (t.done) subject.done += 1;
    else if (!subject.next) subject.next = t;
  }
  return [...subjects.values()].sort((a, b) => Number(!a.key) - Number(!b.key));
}
