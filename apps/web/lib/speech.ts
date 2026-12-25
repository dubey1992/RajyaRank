/** The part of the Web Speech API we use. TypeScript has no types for it. */
interface Recognition {
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionClass = new () => Recognition;

function recognitionClass(): RecognitionClass | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const canListen = () => typeof window !== 'undefined' && !!recognitionClass();

export type ListenProblem = 'blocked' | 'nothing' | 'failed';

/** Listens for one phrase. The browser turns it into text itself, and may use
 *  its maker's servers to do so. Nothing goes to RajyaRank. */
export function listen(locale: 'hi' | 'en', on: { text: (t: string) => void; problem: (p: ListenProblem) => void; end: () => void }): { stop: () => void; cancel: () => void } {
  const recognition = new (recognitionClass()!)();
  recognition.lang = locale === 'hi' ? 'hi-IN' : 'en-IN';
  let heard = false;
  let told = false;
  let cancelled = false;
  const problem = (p: ListenProblem) => {
    if (!told && !cancelled) on.problem(p);
    told = true;
  };
  recognition.onresult = (e) => {
    const text = e.results[0]?.[0]?.transcript.trim();
    if (text && !cancelled) {
      heard = true;
      on.text(text);
    }
  };
  recognition.onerror = ({ error }) => problem(error === 'not-allowed' || error === 'service-not-allowed' || error === 'audio-capture' ? 'blocked' : error === 'no-speech' ? 'nothing' : 'failed');
  recognition.onend = () => {
    if (!heard) problem('nothing');
    if (!cancelled) on.end();
  };
  recognition.start();
  return {
    stop: () => recognition.stop(),
    cancel: () => {
      cancelled = true;
      recognition.abort();
    },
  };
}
