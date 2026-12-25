import { SPEECH_HINTS, fixBrandName, speechPieces } from '@rajyarank/contracts';

/** The part of the Web Speech API we use. TypeScript has no types for it. */
interface Recognition {
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
  /** Newer browsers only: turn speech into text without sending the sound out. */
  processLocally?: boolean;
  phrases?: unknown[];
}
type RecognitionClass = (new () => Recognition) & { available?: (o: { langs: string[]; processLocally: boolean }) => Promise<string> };

function recognitionClass(): RecognitionClass | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const canListen = () => typeof window !== 'undefined' && !!recognitionClass();

const TAG = { hi: 'hi-IN', en: 'en-IN' };
const onDevice = new Set<string>();

/** Finds out, before the student presses the button, whether this browser can
 *  do the work itself. Then the sound never leaves the device. */
export async function canListenOnDevice(locale: 'hi' | 'en'): Promise<boolean> {
  try {
    if ((await recognitionClass()?.available?.({ langs: [TAG[locale]], processLocally: true })) === 'available') onDevice.add(TAG[locale]);
  } catch {
    // an older browser
  }
  return onDevice.has(TAG[locale]);
}

export type ListenProblem = 'blocked' | 'nothing' | 'failed';

/** Listens for one phrase. The browser turns it into text itself, and may use
 *  its maker's servers to do so unless canListenOnDevice() said otherwise.
 *  Nothing goes to RajyaRank. */
export function listen(locale: 'hi' | 'en', on: { text: (t: string) => void; problem: (p: ListenProblem) => void; end: () => void }): { stop: () => void; cancel: () => void } {
  const recognition = new (recognitionClass()!)();
  recognition.lang = TAG[locale];
  if (onDevice.has(recognition.lang)) {
    recognition.processLocally = true;
    // Only the on-device service takes names to listen for.
    const Phrase = (window as unknown as { SpeechRecognitionPhrase?: new (phrase: string, boost: number) => unknown }).SpeechRecognitionPhrase;
    try {
      if (Phrase && 'phrases' in recognition) recognition.phrases = SPEECH_HINTS.map((p) => new Phrase(p, 5));
    } catch {
      // fixBrandName still corrects the name afterwards
    }
  }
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
      on.text(fixBrandName(text));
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

export const canReadAloud = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** The device's own voice for a language, never one that runs on a company's
 *  servers: a reply can hold what a child told the tutor. */
async function ownVoice(language: 'hi' | 'en'): Promise<SpeechSynthesisVoice | undefined> {
  const synth = window.speechSynthesis;
  // The list of voices can take a moment the first time.
  if (!synth.getVoices().length) {
    await new Promise<void>((done) => {
      synth.addEventListener('voiceschanged', () => done(), { once: true });
      setTimeout(done, 1500);
    });
  }
  const tag = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase();
  const own = synth.getVoices().filter((v) => v.localService && tag(v).startsWith(language));
  return own.find((v) => tag(v) === `${language}-in`) ?? own[0];
}

let reading = 0;

/** Reads a reply out, stopping any other. Resolves when it ends or is stopped,
 *  with the language that has no voice on this device, if that is why. */
export async function readAloud(markdown: string): Promise<{ missing?: 'hi' | 'en' }> {
  stopReading();
  const mine = reading;
  const { language, pieces } = speechPieces(markdown);
  const voice = await ownVoice(language);
  if (mine !== reading) return {};
  if (!voice) return { missing: language };
  for (const piece of pieces) {
    await new Promise<void>((next) => {
      const say = new SpeechSynthesisUtterance(piece);
      say.voice = voice;
      say.lang = voice.lang;
      say.rate = 0.95;
      say.onend = say.onerror = () => next();
      window.speechSynthesis.speak(say);
    });
    if (mine !== reading) break;
  }
  return {};
}

export function stopReading() {
  reading += 1;
  if (canReadAloud()) window.speechSynthesis.cancel();
}
