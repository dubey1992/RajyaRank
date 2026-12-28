'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Field } from '@rajyarank/ui';
import { MAX_TOPICS_PER_SAVE, type AddMyTopics } from '@rajyarank/contracts';
import { canListen, listen, type ListenProblem } from '@/lib/speech';
import { saveErrorText } from '@/lib/save-error';

/** Type topics, or say them. Spoken words land in the same box, so they can be
 *  checked and corrected before anything is saved. */
export function AddTopics({ locale, voice, subjects, onSave, onType }: { locale: 'hi' | 'en'; voice: boolean; subjects: string[]; onSave: (input: AddMyTopics) => Promise<void>; onType: () => void }) {
  const hi = locale === 'hi';
  const L = (h: string, e: string) => (hi ? h : e);
  const [subject, setSubject] = useState('');
  const [chapter, setChapter] = useState('');
  const [text, setText] = useState('');
  const [spoken, setSpoken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [supported, setSupported] = useState(true);
  const [language, setLanguage] = useState(locale);
  const [listening, setListening] = useState(false);
  const session = useRef<ReturnType<typeof listen> | null>(null);
  useEffect(() => {
    setSupported(canListen());
    return () => session.current?.cancel();
  }, []);

  const problems: Record<ListenProblem, string> = {
    blocked: L('माइक बंद है। ब्राउज़र की सेटिंग में इस साइट को माइक की अनुमति दें, या टॉपिक लिखें।', 'The microphone is blocked. Allow it for this site in your browser settings, or type the topic.'),
    nothing: L('कुछ सुनाई नहीं दिया। फिर से दबाकर बोलें।', 'Nothing was heard. Press the button and speak again.'),
    failed: L('आवाज़ को लिखा नहीं जा सका। फिर कोशिश करें, या टॉपिक लिखें।', 'Your voice couldn’t be turned into text. Try again, or type the topic.'),
  };

  function speak() {
    if (listening) return session.current?.stop();
    setError(null);
    setListening(true);
    session.current = listen(language, {
      text: (heard) => {
        setText((t) => (t.trim() ? `${t.trimEnd()}\n${heard}` : heard));
        setSpoken(true);
      },
      problem: (p) => setError(problems[p]),
      end: () => setListening(false),
    });
  }

  async function submit() {
    const names = text.split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);
    if (!names.length) return setError(L('कम से कम एक टॉपिक लिखें।', 'Enter at least one topic.'));
    if (names.length > MAX_TOPICS_PER_SAVE) return setError(L(`एक बार में ${MAX_TOPICS_PER_SAVE} टॉपिक तक जोड़ें।`, `Add up to ${MAX_TOPICS_PER_SAVE} topics at a time.`));
    const long = names.find((n) => n.length > 200);
    if (long) return setError(L(`यह टॉपिक बहुत लंबा है: "${long.slice(0, 40)}…"। हर लाइन में एक टॉपिक लिखें।`, `This topic is too long: “${long.slice(0, 40)}…”. Put one topic on each line.`));
    setBusy(true);
    setError(null);
    try {
      await onSave({ source: spoken ? 'VOICE' : 'TYPED', topics: names.map((name) => ({ subject: subject.trim() || null, chapter: chapter.trim() || null, name })) });
      setText('');
      setSpoken(false);
    } catch (e) {
      setError(saveErrorText(e, hi));
    } finally {
      setBusy(false);
    }
  }

  if (voice && !supported) {
    return (
      <div className="mb-4 rounded-2xl border border-line bg-white p-4">
        <p className="mb-3 text-sm text-ink">{L('यह ब्राउज़र आवाज़ को लिख नहीं सकता। Chrome में खोलें, या टॉपिक लिखें।', 'This browser can’t turn speech into text. Open this page in Chrome, or type the topics.')}</p>
        <Button type="button" onClick={onType}>{L('टॉपिक लिखें', 'Type the topics')}</Button>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} className="mb-4 rounded-2xl border border-line bg-white p-4">
      {voice ? (
        <div className="mb-4">
          <div className="mb-3 flex gap-2" role="group" aria-label={L('बोलने की भाषा', 'Language you will speak')}>
            {(['hi', 'en'] as const).map((l) => (
              <button key={l} type="button" disabled={listening} aria-pressed={language === l} onClick={() => setLanguage(l)} className={`min-h-[44px] rounded-full border px-4 text-sm font-bold ${language === l ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-line text-muted'}`}>
                {l === 'hi' ? 'हिंदी' : 'English'}
              </button>
            ))}
          </div>
          <Button type="button" variant="secondary" aria-pressed={listening} onClick={speak} className="w-full">
            {listening ? L('सुन रहे हैं… रोकने के लिए दबाएँ', 'Listening… press to stop') : L('दबाकर एक टॉपिक बोलें', 'Press and say one topic')}
          </Button>
          <p className="mt-2 text-xs text-muted">{L('आपका ब्राउज़र आवाज़ को लिखने के लिए अपनी कंपनी (जैसे Google या Apple) को भेज सकता है। RajyaRank आपकी आवाज़ नहीं लेता।', 'Your browser may send the sound to its maker, such as Google or Apple, to turn it into text. RajyaRank never gets the sound.')}</p>
        </div>
      ) : null}
      <Field label={L('विषय (चाहें तो)', 'Subject (optional)')} name="subject" list="my-subject-names" maxLength={100} placeholder={L('जैसे: गणित', 'e.g. Maths')} value={subject} onChange={(e) => setSubject(e.target.value)} />
      <datalist id="my-subject-names">{subjects.map((s) => <option key={s} value={s} />)}</datalist>
      <Field label={L('अध्याय (चाहें तो)', 'Chapter (optional)')} name="chapter" maxLength={100} value={chapter} onChange={(e) => setChapter(e.target.value)} />
      <label htmlFor="topics" className="mb-1 block text-sm font-extrabold text-ink">{L('टॉपिक, हर लाइन में एक', 'Topics, one on each line')}</label>
      <textarea id="topics" rows={voice ? 3 : 5} value={text} onChange={(e) => setText(e.target.value)} placeholder={voice ? undefined : L('भिन्न\nदशमलव\nप्रतिशत', 'Fractions\nDecimals\nPercentages')} className="mb-3 w-full rounded-md border border-line bg-white px-3 py-3 outline-none focus:border-orange-500" />
      {error ? <div className="mb-3"><Alert tone="error">{error}</Alert></div> : null}
      <Button type="submit" loading={busy} disabled={listening} className="w-full">{L('जोड़ें', 'Add')}</Button>
    </form>
  );
}
