'use client';
import { useRef, useState } from 'react';
import { Alert, Button, Field } from '@rajyarank/ui';
import type { AddMyTopics, SyllabusPhotoView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { shrinkPhoto } from '@/lib/photo';
import { tutorErrorText } from '@/lib/tutor';
import { saveErrorText } from '@/lib/save-error';
import { AskBirthDate } from './AskBirthDate';
import { ParentConsentGate } from './ParentConsentGate';
import type { PhotoGate } from './MySubjects';

interface Row { id: number; name: string; keep: boolean; alreadyAdded: boolean; hasLesson: boolean }
interface Group { id: number; subject: string; chapter: string; rows: Row[] }

/** Suggestions under the subject and chapter they were found in, so a wrong
 *  heading is corrected once and not on every row. */
function toGroups({ suggestions }: SyllabusPhotoView): Group[] {
  const groups = new Map<string, Group>();
  suggestions.forEach((s, id) => {
    const key = `${s.subject ?? ''}|${s.chapter ?? ''}`;
    const group = groups.get(key) ?? { id, subject: s.subject ?? '', chapter: s.chapter ?? '', rows: [] };
    groups.set(key, group);
    group.rows.push({ id, name: s.name, keep: !s.alreadyAdded, alreadyAdded: s.alreadyAdded, hasLesson: !!s.match?.lessonId });
  });
  return [...groups.values()];
}

/** A photo of a syllabus becomes a list to tick. Nothing is saved until the
 *  student presses the save button. */
export function PhotoTopics({ locale, gate, onSave, onDone, onType }: { locale: 'hi' | 'en'; gate: PhotoGate; onSave: (input: AddMyTopics) => Promise<void>; onDone: () => void; onType: () => void }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const box = 'mb-4 rounded-2xl border border-line bg-white p-4';
  const typeInstead = <button type="button" onClick={onType} className="mt-3 min-h-[44px] w-full text-sm font-bold text-orange-600 hover:underline">{L('इसके बजाय टॉपिक लिखें', 'Type the topics instead')}</button>;

  if (gate) {
    return (
      <div className={box}>
        {gate === 'off' ? <Alert>{L('फ़ोटो RajyaRank AI ट्यूटर पढ़ता है, और वह अभी उपलब्ध नहीं है। आप टॉपिक लिखकर जोड़ सकते हैं।', 'RajyaRank AI Tutor reads the photo, and it isn’t available right now. You can type the topics.')}</Alert> : gate === 'age' ? <AskBirthDate locale={locale} /> : <ParentConsentGate locale={locale} />}
        {typeInstead}
      </div>
    );
  }

  async function read(file: File) {
    setBusy(true);
    setError(null);
    setGroups(null);
    let photo: Blob;
    try {
      photo = await shrinkPhoto(file);
    } catch {
      setBusy(false);
      return setError(L('यह फ़ोटो नहीं खुल सकी। नई फ़ोटो लें, या JPEG चुनें।', 'This photo couldn’t be opened. Take a new one, or choose a JPEG.'));
    }
    try {
      const body = new FormData();
      body.append('photo', photo, 'photo.jpg');
      const found = await apiFetch<SyllabusPhotoView>('/student/my-subjects/read-photo', { method: 'POST', body });
      if (found.suggestions.length) setGroups(toGroups(found));
      else setError(L('इस फ़ोटो में कोई टॉपिक नहीं मिला। पूरा पेज साफ़ दिखे ऐसी फ़ोटो लें, या टॉपिक लिखें।', 'No topics were found in this photo. Take one that shows the whole page clearly, or type the topics.'));
    } catch (e) {
      setError(tutorErrorText(e, locale));
    } finally {
      setBusy(false);
    }
  }

  const kept = (groups ?? []).flatMap((g) => g.rows.filter((r) => r.keep && r.name.trim()).map((r) => ({ subject: g.subject.trim() || null, chapter: g.chapter.trim() || null, name: r.name.trim() })));
  const change = (id: number, patch: Partial<Omit<Group, 'rows'>>) => setGroups((all) => all!.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const changeRow = (id: number, patch: Partial<Row>) => setGroups((all) => all!.map((g) => ({ ...g, rows: g.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) })));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onSave({ source: 'PHOTO', topics: kept });
      onDone();
    } catch (e) {
      setError(saveErrorText(e, hi));
      setBusy(false);
    }
  }

  return (
    <div className={box}>
      <input ref={picker} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label={L('फ़ोटो चुनें', 'Choose a photo')} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
      {groups ? (
        <>
          <h2 className="text-lg font-black text-navy-950">{L('सही टॉपिक चुनें', 'Check the topics')}</h2>
          <p className="mb-4 text-sm text-muted">{L('जो नहीं चाहिए उसका निशान हटाएँ और नाम ठीक करें। अभी कुछ सेव नहीं हुआ है।', 'Untick what you don’t want and correct any name. Nothing is saved yet.')}</p>
          {groups.map((g) => (
            <fieldset key={g.id} className="mb-4 rounded-xl bg-surface-soft p-3">
              <legend className="sr-only">{[g.subject, g.chapter].filter(Boolean).join(', ') || L('बिना विषय के', 'No subject')}</legend>
              <div className="grid gap-x-3 sm:grid-cols-2">
                <Field label={L('विषय', 'Subject')} name={`subject-${g.id}`} maxLength={100} value={g.subject} onChange={(e) => change(g.id, { subject: e.target.value })} />
                <Field label={L('अध्याय', 'Chapter')} name={`chapter-${g.id}`} maxLength={100} value={g.chapter} onChange={(e) => change(g.id, { chapter: e.target.value })} />
              </div>
              <ul className="grid gap-2">
                {g.rows.map((r) => (
                  <li key={r.id}>
                    <div className="flex items-center gap-2">
                      <label className="flex h-11 w-11 shrink-0 items-center justify-center">
                        <input type="checkbox" checked={r.keep} onChange={(e) => changeRow(r.id, { keep: e.target.checked })} aria-label={L(`${r.name} रखें`, `Keep ${r.name}`)} className="h-5 w-5 accent-orange-500" />
                      </label>
                      <input value={r.name} maxLength={200} disabled={!r.keep} onChange={(e) => changeRow(r.id, { name: e.target.value })} aria-label={L('टॉपिक का नाम', 'Topic name')} className="min-h-[44px] w-full min-w-0 rounded-md border border-line bg-white px-3 text-sm outline-none focus:border-orange-500 disabled:bg-transparent disabled:text-muted" />
                    </div>
                    {r.alreadyAdded || r.hasLesson ? <p className="ml-[52px] mt-0.5 text-xs text-muted">{r.alreadyAdded ? L('पहले से आपकी सूची में है', 'Already in your list') : L('RajyaRank पर इसका पाठ है', 'RajyaRank has a lesson for this')}</p> : null}
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
          {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
          <Button type="button" loading={busy} disabled={!kept.length} onClick={() => void save()} className="w-full">{L(`${kept.length} टॉपिक सेव करें`, `Save ${kept.length} topic${kept.length === 1 ? '' : 's'}`)}</Button>
          <button type="button" disabled={busy} onClick={onDone} className="mt-2 min-h-[44px] w-full text-sm font-bold text-muted hover:underline">{L('कुछ सेव न करें', 'Save nothing')}</button>
        </>
      ) : (
        <>
          <p className="mb-3 text-sm text-ink">{L('सिलेबस, किताब की विषय-सूची या होमवर्क की साफ़ फ़ोटो लें। चेहरा, नाम या फ़ोन नंबर न आने दें।', 'Take a clear photo of a syllabus, a book’s contents page or homework. Keep faces, names and phone numbers out of it.')}</p>
          {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
          <Button type="button" disabled={busy} onClick={() => picker.current?.click()} className="w-full">{busy ? L('पढ़ रहे हैं… एक मिनट तक लग सकता है', 'Reading… this can take up to a minute') : error ? L('दूसरी फ़ोटो लें', 'Try another photo') : L('फ़ोटो लें या चुनें', 'Take or choose a photo')}</Button>
          <p className="mt-2 text-xs text-muted" aria-live="polite">{L('RajyaRank AI ट्यूटर फ़ोटो पढ़ता है, और यह आज का एक सवाल गिना जाता है। RajyaRank फ़ोटो नहीं रखता।', 'RajyaRank AI Tutor reads the photo, and it counts as one of today’s questions. RajyaRank doesn’t keep the photo.')}</p>
          {typeInstead}
        </>
      )}
    </div>
  );
}
