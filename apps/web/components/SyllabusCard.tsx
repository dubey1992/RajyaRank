'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Button } from '@rajyarank/ui';
import type { AddMyTopicsResult, SyllabusDraftView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { saveErrorText } from '@/lib/save-error';

const POLL_MS = 3000;
type Topic = SyllabusDraftView['topics'][number] & { index: number };
interface Subject { name: string; topics: Topic[] }

export const cardClass = 'mb-2 mt-2 rounded-2xl border border-line bg-white p-4 text-navy-900';
export const dayText = (date: string, hi: boolean) => new Intl.DateTimeFormat(hi ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date(date));

/** A syllabus the student looks through and saves (OL-12). Nothing is added to
 *  My subjects until they press Save. */
export function SyllabusCard({ locale, draftId, onSaved, onAsk }: { locale: 'hi' | 'en'; draftId: string; onSaved: (added: number) => void; onAsk: (text: string) => void }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [draft, setDraft] = useState<SyllabusDraftView | null>(null);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [names, setNames] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ added: number; skipped: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const waiting = !draft || draft.status === 'BUILDING';
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await apiFetch<SyllabusDraftView>(`/student/syllabus-drafts/${draftId}`);
        if (stopped) return;
        setOffline(false);
        setDraft(next);
        if (next.status !== 'BUILDING') return;
      } catch {
        if (stopped) return;
        setOffline(true);
      }
      timer = setTimeout(() => void load(), POLL_MS);
    };
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [draftId, waiting]);

  const stages = useMemo(() => groupTopics(draft?.topics ?? []), [draft]);

  if (!draft || draft.status === 'BUILDING') {
    return (
      <div className={cardClass} role="status">
        <p className="flex items-center gap-2 text-sm font-bold">
          <span className="h-4 w-4 flex-none animate-spin rounded-full border-2 border-orange-500 border-t-transparent motion-reduce:animate-none" aria-hidden />
          {draft ? L(`${draft.title} का सिलेबस तैयार हो रहा है…`, `Writing the ${draft.title} syllabus…`) : L('सिलेबस खुल रहा है…', 'Opening the syllabus…')}
        </p>
        <p className="mt-1 text-xs text-muted">{offline ? L('इंटरनेट नहीं मिल रहा। जुड़ते ही यह खुद दिख जाएगा।', 'No internet. This will appear once you’re back online.') : L('इसमें एक-दो मिनट लग सकते हैं। तब तक आप और सवाल पूछ सकते हैं।', 'This can take a minute or two. You can keep asking questions.')}</p>
      </div>
    );
  }

  const link = 'inline-flex min-h-[44px] items-center text-sm font-bold text-orange-600 hover:underline';
  const photoLink = <Link href={`/${locale}/my-subjects?add=photo`} className={link}>{L('नोटिस या सिलेबस की फ़ोटो लें', 'Use a photo of the notice instead')}</Link>;

  if (draft.status === 'FAILED') {
    return (
      <div className={cardClass}>
        <p className="text-sm font-bold">
          {draft.failReason === 'unknown'
            ? L(`"${draft.title}" नाम की परीक्षा या कक्षा नहीं मिली।`, `I couldn’t find an exam or class called “${draft.title}”.`)
            : L(`${draft.title} का सिलेबस अभी नहीं बन पाया।`, `The ${draft.title} syllabus couldn’t be written just now.`)}
        </p>
        <p className="mt-1 text-xs text-muted">{draft.failReason === 'unknown' ? L('पूरा नाम लिखकर फिर पूछें, या टॉपिक खुद जोड़ें।', 'Ask again with its full name, or add the topics yourself.') : L('यह आज की गिनती में नहीं जुड़ा।', 'It didn’t count towards today’s limit.')}</p>
        <div className="mt-1 flex flex-wrap gap-x-5">
          {draft.failReason === 'unknown' ? null : <button type="button" onClick={() => onAsk(L(`${draft.title} का सिलेबस दिखाएँ।`, `Show me the syllabus for ${draft.title}.`))} className={link}>{L('फिर कोशिश करें', 'Try again')}</button>}
          <Link href={`/${locale}/my-subjects?add=type`} className={link}>{L('टॉपिक खुद लिखें', 'Type the topics')}</Link>
          {photoLink}
        </div>
      </div>
    );
  }

  const ai = draft.source === 'AI' || draft.source === 'OFFICIAL';
  const kept = draft.topics.flatMap((t, i) => (off.has(i) || t.alreadyAdded ? [] : [{ subject: t.subject, chapter: t.chapter, name: names[i]?.trim() || t.name, minutes: t.minutes }]));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<AddMyTopicsResult>(`/student/syllabus-drafts/${draftId}/save`, { method: 'POST', body: JSON.stringify({ topics: kept }) });
      setResult({ added: res.added, skipped: res.skipped });
      setEditing(false);
      onSaved(res.added);
    } catch (e) {
      setError(saveErrorText(e, hi));
    } finally {
      setSaving(false);
    }
  }

  if (result) {
    return (
      <div className={cardClass}>
        <p className="text-sm font-bold text-success">{L(`${draft.title}: ${result.added} टॉपिक "मेरे विषय" में सेव हो गए।`, `${draft.title}: ${result.added} topic${result.added === 1 ? '' : 's'} saved to My subjects.`)}</p>
        <Link href={`/${locale}/my-subjects`} className={link}>{L('मेरे विषय खोलें', 'Open My subjects')}</Link>
      </div>
    );
  }

  const toggle = (indexes: number[], on: boolean) =>
    setOff((prev) => {
      const next = new Set(prev);
      for (const i of indexes) if (on) next.delete(i); else next.add(i);
      return next;
    });
  const expand = (name: string) => setOpen((prev) => { const next = new Set(prev); if (!next.delete(name)) next.add(name); return next; });
  const chip = 'rounded-full px-2.5 py-1 text-[11px] font-bold';
  const box = 'h-5 w-5 flex-none accent-orange-500';

  return (
    <section aria-label={L(`${draft.title} का सिलेबस`, `${draft.title} syllabus`)} className={cardClass}>
      <h3 className="break-words text-base font-black text-navy-950">{L(`${draft.title} का सिलेबस`, `${draft.title} syllabus`)}</h3>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {ai ? <span className={`${chip} bg-[#FFF4E8] text-[#7A3E00]`}>{L('AI ड्राफ़्ट: आधिकारिक नोटिस से मिलाएँ', 'AI draft: check the official notice')}</span> : null}
        {draft.checkedAt ? <span className={`${chip} bg-teal-100 text-success`}>{L('RajyaRank ने जाँचा', 'Checked by RajyaRank')}</span> : null}
        <span className={`${chip} min-w-0 break-words bg-[#EEF1F7] text-[#28407A]`}>
          {draft.source === 'OFFICIAL' && draft.sourceUrl ? (
            <>
              {L('स्रोत: ', 'Source: ')}
              <a href={draft.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline">{draft.sourceName || L('आधिकारिक पेज', 'official page')}</a>
              {draft.readAt ? L(`, ${dayText(draft.readAt, true)} को पढ़ा`, `, read on ${dayText(draft.readAt, false)}`) : ''}
            </>
          ) : draft.source === 'INSTITUTE' ? (
            L(`${draft.sourceName ?? 'आपके संस्थान'} का सिलेबस`, `${draft.sourceName ?? 'Your institute'}’s syllabus`)
          ) : draft.source === 'RAJYARANK' ? (
            L('RajyaRank का सिलेबस', 'RajyaRank’s syllabus')
          ) : (
            L(`स्रोत: AI की अपनी जानकारी${draft.readAt ? `, ${dayText(draft.readAt, true)}` : ''}`, `Source: the AI’s own knowledge${draft.readAt ? `, ${dayText(draft.readAt, false)}` : ''}`)
          )}
        </span>
      </div>
      <p className="mt-3 text-sm">{L('जो न पढ़ना हो उसका टिक हटाएँ, फिर सेव करें।', 'Untick anything you don’t need, then save it.')}</p>

      {stages.map((stage) => (
        <div key={stage.name} className="mt-3">
          {stage.name ? <h4 className="text-[11px] font-extrabold uppercase tracking-wide text-muted">{stage.name}</h4> : null}
          <ul className="divide-y divide-line">
            {stage.subjects.map((s) => {
              const free = s.topics.filter((t) => !t.alreadyAdded);
              const ticked = free.filter((t) => !off.has(t.index)).length;
              const id = `${stage.name}|${s.name}`;
              const isOpen = open.has(id);
              return (
                <li key={id}>
                  <div className="flex min-h-[44px] items-center gap-3">
                    <input
                      type="checkbox"
                      aria-label={s.name}
                      checked={ticked > 0}
                      disabled={!free.length}
                      ref={(el) => { if (el) el.indeterminate = ticked > 0 && ticked < free.length; }}
                      onChange={() => toggle(free.map((t) => t.index), ticked < free.length)}
                      className={box}
                    />
                    <button type="button" aria-expanded={isOpen} onClick={() => expand(id)} className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left">
                      <span className="min-w-0 break-words text-sm font-bold">{s.name}</span>
                      <span className="flex flex-none items-center gap-1.5 text-xs text-muted">
                        {free.length ? L(`${ticked}/${free.length} टॉपिक`, `${ticked} of ${free.length} topics`) : L('पहले से जुड़े', 'Already added')}
                        <span aria-hidden className={isOpen ? 'rotate-90' : ''}>›</span>
                      </span>
                    </button>
                  </div>
                  {isOpen ? (
                    <ul className="mb-2 ml-8">
                      {s.topics.map((t, i) => (
                        <li key={t.index}>
                          {t.chapter && t.chapter !== s.topics[i - 1]?.chapter ? <p className="mt-2 break-words text-xs font-bold text-muted">{t.chapter}</p> : null}
                          <label className="flex min-h-[40px] items-center gap-3 text-sm">
                            <input type="checkbox" checked={!t.alreadyAdded && !off.has(t.index)} disabled={t.alreadyAdded} onChange={(e) => toggle([t.index], e.target.checked)} aria-label={names[t.index] || t.name} className={box} />
                            {editing && !t.alreadyAdded ? (
                              <input value={names[t.index] ?? t.name} maxLength={200} aria-label={L(`${t.name} का नाम बदलें`, `Rename ${t.name}`)} onChange={(e) => setNames({ ...names, [t.index]: e.target.value })} className="min-w-0 flex-1 rounded-md border border-line px-2 py-1.5 text-sm" />
                            ) : (
                              <span className="min-w-0 break-words">{names[t.index]?.trim() || t.name}{t.alreadyAdded ? <span className="text-xs text-muted"> · {L('पहले से जुड़ा', 'already added')}</span> : null}</span>
                            )}
                          </label>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {ai ? <p className="mt-3 text-xs text-muted">{L('परीक्षा की तारीख, फ़ीस और पात्रता हमेशा आधिकारिक नोटिस में देखें।', 'Always check exam dates, fees and eligibility in the official notice.')}</p> : null}
      {error ? <div className="mt-3"><Alert tone="error">{error}</Alert></div> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={() => {
            const first = stages[0];
            if (!editing && !open.size && first?.subjects[0]) expand(`${first.name}|${first.subjects[0].name}`);
            setEditing(!editing);
          }}
        >
          {editing ? L('हो गया', 'Done') : L('बदलें', 'Edit')}
        </Button>
        <Button type="button" loading={saving} disabled={!kept.length} onClick={() => void save()}>{L('मेरे विषय में सेव करें', 'Save to My subjects')}</Button>
      </div>
      {ai ? photoLink : null}
    </section>
  );
}

/** "Prelims: Reasoning" goes under a "Prelims" heading. */
function groupTopics(topics: SyllabusDraftView['topics']): { name: string; subjects: Subject[] }[] {
  const stages = new Map<string, Map<string, Subject>>();
  topics.forEach((t, index) => {
    const [, stage = '', subject = t.subject] = /^([^:]{2,30}):\s+(.+)$/u.exec(t.subject) ?? [];
    const subjects = stages.get(stage) ?? new Map<string, Subject>();
    stages.set(stage, subjects);
    const entry = subjects.get(subject) ?? { name: subject, topics: [] };
    subjects.set(subject, entry);
    entry.topics.push({ ...t, index });
  });
  return [...stages].map(([name, subjects]) => ({ name, subjects: [...subjects.values()] }));
}
