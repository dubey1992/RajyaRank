'use client';
import { useEffect, useRef, useState } from 'react';
import type { TutorPhotoView } from '@rajyarank/contracts';
import { apiFetch } from '@/lib/api';
import { shrinkPhoto } from '@/lib/photo';
import { canListen, canListenOnDevice, listen, type ListenProblem } from '@/lib/speech';
import { tutorErrorText, type TutorLang } from '@/lib/tutor';

/** A photo waiting to be sent, or sent. `preview` is the copy on this device. */
export interface AskPhoto { id: string; preview: string }

export const deletePhoto = (id: string) => apiFetch(`/agent/photos/${id}`, { method: 'DELETE' });

const CHIP = 'inline-flex min-h-[44px] items-center gap-2 rounded-full border border-line bg-white px-4 text-sm font-bold text-navy-900 hover:border-orange-500 disabled:opacity-50';
const icon = (d: string) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

/** Ask with a photo, or by speaking (OL-04). Spoken words go into the question
 *  box, so they are read and corrected before anything is sent. */
export function TutorAskTools({ locale, lang, photos, voice, photo, onPhoto, onHeard, onError, uploading, onUploading, disabled }: {
  locale: 'hi' | 'en';
  lang: TutorLang;
  photos: boolean;
  voice: boolean;
  photo: AskPhoto | null;
  onPhoto: (p: AskPhoto | null) => void;
  onHeard: (text: string) => void;
  onError: (text: string | null) => void;
  /** The question must wait for its photo, so the page holds Send. */
  uploading: boolean;
  onUploading: (on: boolean) => void;
  disabled: boolean;
}) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(true);
  const [local, setLocal] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const session = useRef<ReturnType<typeof listen> | null>(null);
  const spoken = lang === 'en' ? 'en' : 'hi';

  useEffect(() => {
    if (!voice) return;
    setSupported(canListen());
    void canListenOnDevice(spoken).then(setLocal);
  }, [voice, spoken]);
  useEffect(() => () => session.current?.cancel(), []);

  async function pick(file: File) {
    onError(null);
    onUploading(true);
    try {
      let small: Blob;
      try {
        small = await shrinkPhoto(file);
      } catch {
        return onError(L('यह फ़ोटो नहीं खुल सकी। नई फ़ोटो लें, या JPEG चुनें।', 'This photo couldn’t be opened. Take a new one, or choose a JPEG.'));
      }
      const body = new FormData();
      body.append('photo', small, 'photo.jpg');
      const { id } = await apiFetch<TutorPhotoView>('/agent/photos', { method: 'POST', body });
      onPhoto({ id, preview: URL.createObjectURL(small) });
    } catch (e) {
      const { code } = (e ?? {}) as { code?: string };
      onError(code && code !== 'INTERNAL_ERROR' ? tutorErrorText(e, locale) : L('फ़ोटो नहीं भेजी जा सकी। अपना इंटरनेट जाँचें और फिर कोशिश करें, या सवाल लिखें।', 'The photo couldn’t be sent. Check your internet and try again, or type your question.'));
    } finally {
      onUploading(false);
    }
  }

  const problems: Record<ListenProblem, string> = {
    blocked: L('माइक बंद है। ब्राउज़र की सेटिंग में इस साइट को माइक की अनुमति दें, या सवाल लिखें।', 'The microphone is blocked. Allow it for this site in your browser settings, or type your question.'),
    nothing: L('कुछ सुनाई नहीं दिया। फिर से दबाकर बोलें।', 'Nothing was heard. Press the button and speak again.'),
    failed: L('आवाज़ को लिखा नहीं जा सका। फिर कोशिश करें, या सवाल लिखें।', 'Your voice couldn’t be turned into text. Try again, or type your question.'),
  };

  function speak() {
    if (listening) return session.current?.stop();
    if (!supported) return onError(L('यह ब्राउज़र आवाज़ को लिख नहीं सकता। Chrome में खोलें, या सवाल लिखें।', 'This browser can’t turn speech into text. Open this page in Chrome, or type your question.'));
    onError(null);
    setListening(true);
    session.current = listen(spoken, { text: onHeard, problem: (p) => onError(problems[p]), end: () => setListening(false) });
  }

  function takeOff() {
    if (!photo) return;
    // It was never sent, so nothing needs it. If this fails, it goes in 30 days.
    void deletePhoto(photo.id).catch(() => undefined);
    onPhoto(null);
  }

  return (
    <div className="mb-2">
      <div className="flex flex-wrap items-center gap-2">
        {photos ? (
          <>
            <input ref={picker} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label={L('फ़ोटो चुनें', 'Choose a photo')} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f); }} />
            {photo ? (
              <span className="inline-flex items-center gap-2 rounded-xl border border-line bg-white p-1 pr-2">
                <img src={photo.preview} alt={L('आपकी फ़ोटो', 'Your photo')} className="h-12 w-12 rounded-lg object-cover" />
                <button type="button" disabled={disabled} onClick={takeOff} className="min-h-[44px] px-1 text-sm font-bold text-orange-600 hover:underline disabled:opacity-50">{L('फ़ोटो हटाएँ', 'Remove photo')}</button>
              </span>
            ) : (
              <button type="button" disabled={disabled || uploading} onClick={() => picker.current?.click()} className={CHIP}>
                {icon('M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z')}
                {uploading ? L('फ़ोटो जोड़ रहे हैं…', 'Adding photo…') : L('फ़ोटो', 'Photo')}
              </button>
            )}
          </>
        ) : null}
        {voice ? (
          <button type="button" aria-pressed={listening} disabled={disabled} onClick={speak} className={`${CHIP} ${listening ? 'border-orange-500 bg-orange-50' : ''}`}>
            {icon('M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3')}
            {listening ? L('सुन रहे हैं… रोकें', 'Listening… stop') : L('बोलें', 'Speak')}
          </button>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted">
        {[
          photos ? L('सिर्फ़ सवाल या पन्ने की फ़ोटो लें, चेहरा, नाम या फ़ोन नंबर नहीं। फ़ोटो 30 दिन में हट जाती है।', 'Photograph only the question or page, with no faces, names or phone numbers. Photos are deleted after 30 days.') : '',
          voice && supported && !local ? L('बोलने पर ब्राउज़र आवाज़ अपनी कंपनी (जैसे Google या Apple) को भेज सकता है। RajyaRank आवाज़ नहीं लेता।', 'When you speak, your browser may send the sound to its maker, such as Google or Apple. RajyaRank never gets it.') : '',
        ].filter(Boolean).join(' ')}
      </p>
    </div>
  );
}

/** A photo inside the chat. The student can delete it there. */
export function SentPhoto({ locale, photo, onDeleted }: { locale: 'hi' | 'en'; photo: AskPhoto; onDeleted: () => void }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [failed, setFailed] = useState(false);
  async function remove() {
    setFailed(false);
    try {
      await deletePhoto(photo.id);
      onDeleted();
    } catch {
      setFailed(true);
    }
  }
  return (
    <span className="mb-1 flex flex-col items-end">
      <img src={photo.preview} alt={L('आपकी भेजी फ़ोटो', 'The photo you sent')} className="max-h-48 max-w-full rounded-lg border border-line" />
      <button type="button" onClick={() => void remove()} className="min-h-[44px] px-1 text-xs font-bold text-muted hover:underline">{failed ? L('नहीं हटी। फिर कोशिश करें', 'Not deleted. Try again') : L('फ़ोटो हटाएँ', 'Delete photo')}</button>
    </span>
  );
}

/** Every photo the student has sent in the last 30 days, also from chats they
 *  have closed. */
export function MyTutorPhotos({ locale, onDeleted }: { locale: 'hi' | 'en'; onDeleted: (id: string) => void }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const [rows, setRows] = useState<TutorPhotoView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    apiFetch<TutorPhotoView[]>('/agent/photos').then(setRows).catch(() => setFailed(true));
  };
  async function remove(id: string) {
    setFailed(false);
    try {
      await deletePhoto(id);
      setRows((r) => r?.filter((x) => x.id !== id) ?? null);
      onDeleted(id);
    } catch {
      setFailed(true);
    }
  }
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long' });
  return (
    <details className="mt-3 text-sm" onToggle={(e) => { if (e.currentTarget.open) load(); }}>
      <summary className="flex min-h-[44px] cursor-pointer items-center font-bold text-navy-900">{L('मेरी भेजी फ़ोटो', 'Photos I sent')}</summary>
      {failed ? <p role="alert" className="mb-2 text-red-700">{L('यह नहीं हो सका। थोड़ी देर बाद फिर कोशिश करें।', 'That didn’t work. Try again in a moment.')}</p> : null}
      {rows && !rows.length ? <p className="text-muted">{L('कोई फ़ोटो नहीं रखी है।', 'No photos are kept.')}</p> : null}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(rows ?? []).map((r) => (
          <li key={r.id} className="rounded-xl border border-line p-2">
            <img src={r.url} alt={L(`${day(r.createdAt)} की फ़ोटो`, `Photo from ${day(r.createdAt)}`)} className="h-24 w-full rounded-lg bg-surface-soft object-cover text-xs" />
            <button type="button" onClick={() => void remove(r.id)} aria-label={L(`${day(r.createdAt)} की फ़ोटो हटाएँ`, `Delete the photo from ${day(r.createdAt)}`)} className="min-h-[44px] w-full text-xs font-bold text-orange-600 hover:underline">{L('हटाएँ', 'Delete')}</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
