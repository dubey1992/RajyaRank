'use client';
import { useEffect, useId, useState } from 'react';
import { Alert, Button } from '@rajyarank/ui';
import { COURSE_CHANGE_FIELDS, type CourseChangeField, type CourseChangeView } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { CHANGE_FIELD_LABEL, CHANGE_STATUS_LABEL } from '@/lib/course-changes';

type Course = { id: string } & Record<CourseChangeField, string | null>;

/** Shown to institute staff above a shared course: what they can do here, and,
 *  when the switch is on, a form to suggest a change to RajyaRank. */
export function SuggestCourseChange({ course, canSuggest, locale }: { course: Course; canSuggest: boolean; locale: 'hi' | 'en' }) {
  const L = (h: string, e: string) => (locale === 'hi' ? h : e);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<Partial<Record<CourseChangeField, string>>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [mine, setMine] = useState<CourseChangeView[]>([]);

  useEffect(() => {
    if (!canSuggest) return;
    apiFetch<CourseChangeView[]>(`/admin/course-suggestions?courseId=${course.id}`).then(setMine).catch(() => setMine([]));
  }, [canSuggest, course.id]);

  const changes = Object.fromEntries(COURSE_CHANGE_FIELDS.filter((f) => text[f]?.trim() && text[f]!.trim() !== (course[f] ?? '')).map((f) => [f, text[f]!.trim()]));
  const ready = Object.keys(changes).length > 0 || note.trim().length > 0;

  async function send() {
    setBusy(true); setError(null);
    try {
      const saved = await apiFetch<CourseChangeView>(`/admin/courses/${course.id}/suggestions`, { method: 'POST', body: JSON.stringify({ changes, note: note.trim() }) });
      setMine((rows) => [saved, ...rows]);
      setText({}); setNote(''); setOpen(false); setSent(true);
    } catch (e) {
      const err = e as ApiError;
      setError(
        err?.code === 'CONFLICT' ? L('आपके संस्थान के कई सुझाव पहले से जवाब के इंतज़ार में हैं, या कोर्स में यही टेक्स्ट पहले से है।', 'Your institute already has several suggestions waiting, or the course already says this.')
        : err?.code === 'VALIDATION_FAILED' ? L('शीर्षक 2 से 200 अक्षर का रखें और बाकी टेक्स्ट छोटा करें।', 'Keep titles between 2 and 200 characters, and make the other text shorter.')
        : L('सुझाव नहीं भेजा जा सका। फिर कोशिश करें।', 'The suggestion couldn’t be sent. Please try again.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={L('RajyaRank का कोर्स', 'RajyaRank course')} className="rounded-lg border border-line bg-white p-4 text-sm text-ink">
      <p className="font-black text-navy-900">{L('यह RajyaRank का कोर्स है', 'This is a RajyaRank course')}</p>
      <p className="mt-1">
        {L('यह सभी संस्थानों के साथ साझा है, इसलिए इसे सिर्फ़ RajyaRank टीम बदल सकती है। आप इस पर बैच और लाइव क्लास चला सकते हैं और समीक्षा के लिए पाठ भेज सकते हैं।', 'It is shared with every institute, so only the RajyaRank team can change it. You can run batches and live classes on it, and send lessons for review.')}
      </p>
      {sent ? <div className="mt-3"><Alert tone="success">{L('सुझाव भेज दिया गया। जवाब आने पर आपको सूचना मिलेगी।', 'Suggestion sent. You’ll get a notification when it’s answered.')}</Alert></div> : null}

      {canSuggest && !open ? <Button variant="outline" onClick={() => { setOpen(true); setSent(false); }} className="mt-3 text-sm">{L('बदलाव सुझाएँ', 'Suggest a change')}</Button> : null}
      {canSuggest && open ? (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="mt-3 grid gap-3 border-t border-line pt-3">
          <p className="text-muted">{L('जो टेक्स्ट बदलना है सिर्फ़ वही बदलें, या नीचे संदेश लिखें।', 'Edit only the text you want changed, or write a message below.')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {COURSE_CHANGE_FIELDS.map((f) => (
              <label key={f} htmlFor={`${id}-${f}`} className="block">
                <span className="mb-1 block font-extrabold">{CHANGE_FIELD_LABEL[f][locale]}</span>
                <textarea id={`${id}-${f}`} rows={f.startsWith('title') ? 1 : 3} value={text[f] ?? course[f] ?? ''} onChange={(e) => setText({ ...text, [f]: e.target.value })} className="w-full rounded-md border border-line px-3 py-2" />
              </label>
            ))}
          </div>
          <label htmlFor={`${id}-note`} className="block">
            <span className="mb-1 block font-extrabold">{L('RajyaRank टीम के लिए संदेश (वैकल्पिक)', 'Message to the RajyaRank team (optional)')}</span>
            <textarea id={`${id}-note`} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={L('जैसे: प्रतिशत पर एक अध्याय जोड़ें।', 'For example: please add a chapter on percentages.')} className="w-full rounded-md border border-line px-3 py-2" />
          </label>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} disabled={!ready} className="text-sm">{L('सुझाव भेजें', 'Send suggestion')}</Button>
            <Button type="button" variant="outline" onClick={() => { setOpen(false); setText({}); setError(null); }} className="text-sm">{L('रद्द करें', 'Cancel')}</Button>
          </div>
        </form>
      ) : null}

      {mine.length ? (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="font-extrabold text-navy-900">{L('आपके संस्थान के सुझाव', 'Your institute’s suggestions')}</h3>
          <ul className="mt-2 grid gap-2">
            {mine.map((s) => (
              <li key={s.id} className="rounded-md border border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${CHANGE_STATUS_LABEL[s.status].tone}`}>{CHANGE_STATUS_LABEL[s.status][locale]}</span>
                  <span className="text-xs text-muted">{s.requestedByName} · {new Date(s.createdAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>
                </div>
                <p className="mt-1 break-words">{[...COURSE_CHANGE_FIELDS.filter((f) => s.changes[f] !== undefined).map((f) => `${CHANGE_FIELD_LABEL[f][locale]}: ${s.changes[f]}`), s.note].filter(Boolean).join(' · ')}</p>
                {s.reply ? <p className="mt-1 break-words text-muted">{L('RajyaRank का जवाब: ', 'RajyaRank’s reply: ')}{s.reply}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
