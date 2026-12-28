import type { TutorStatusView } from '@rajyarank/contracts';

export type TutorLang = 'hi' | 'hinglish' | 'en';

export const TUTOR_LANGS: { key: TutorLang; label: string }[] = [
  { key: 'hi', label: 'हिंदी' },
  { key: 'hinglish', label: 'Hinglish' },
  { key: 'en', label: 'English' },
];

/** Added to the message sent to the tutor (never shown to the student) so it
 *  replies in the chosen language. Hindi is the tutor's default. */
const LANG_STEER: Record<TutorLang, string> = {
  hi: '',
  hinglish: '\n\n(Please reply in Hinglish — Hindi written in Roman letters.)',
  en: '\n\n(Please reply in English.)',
};

export const steerMessage = (message: string, lang: TutorLang) => `${message}${LANG_STEER[lang]}`;
/** What the student typed. The app adds the same words, so one rule fits both. */
export const withoutSteer = (sent: string) => Object.values(LANG_STEER).reduce((text, steer) => (steer && text.endsWith(steer) ? text.slice(0, -steer.length) : text), sent);

/** Sent when a photo has no words with it. */
export const photoQuestion = (locale: 'hi' | 'en') => (locale === 'hi' ? 'इस फ़ोटो में मेरी मदद करें।' : 'Help me with this photo.');

/** What the tutor page offers besides typing (OL-04). Each has its switch. */
export interface AskWays { photos: boolean; voice: boolean; readAloud: boolean }

/** The API accepts 2000 characters; leave room for the longest steer above. */
export const TUTOR_MESSAGE_MAX = 1900;

/** The API words these in the account's language, which may not be the page's. */
const TUTOR_ERRORS: Record<string, { hi: string; en: string }> = {
  TUTOR_BUSY: { hi: 'ट्यूटर अभी व्यस्त है। एक मिनट बाद फिर कोशिश करें।', en: 'The tutor is busy. Try again in a minute.' },
  TUTOR_OFF: { hi: 'ट्यूटर अभी उपलब्ध नहीं है।', en: 'The tutor isn’t available right now.' },
  PLAN_ENDED: { hi: 'आपके मुफ़्त दिन या प्लान खत्म हो गया है। आगे पूछने के लिए मेन्यू में प्लान चुनें।', en: 'Your free days or plan have ended. Choose a plan from the menu to carry on.' },
  TUTOR_LIMIT: { hi: 'आज के सवाल पूरे हो गए। नए सवाल भारत के समय से सुबह 5:30 बजे मिलेंगे।', en: 'You’ve used today’s questions. New ones come at 5:30 AM, India time.' },
  TUTOR_RESTING: { hi: 'ट्यूटर सुबह 6 बजे तक आराम कर रहा है।', en: 'The tutor is resting until 6 AM.' },
};

/** Today's questions are used, the institute's too (OL-07). Always false while
 *  the switch is off. */
export const limitReached = (s: TutorStatusView | null): s is TutorStatusView => !!s?.limits && s.remainingToday === 0 && !s.limits.instituteLeft;

/** "5:30 AM", or "सुबह 5:30 बजे". Written out here so that the server and every
 *  browser give the same words. */
export function clockTime(iso: string, locale: 'hi' | 'en', timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', timeZone }).formatToParts(new Date(iso));
  const [h, m] = ['hour', 'minute'].map((t) => Number(parts.find((p) => p.type === t)!.value)) as [number, number];
  const time = `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
  if (locale === 'en') return `${time} ${h < 12 ? 'AM' : 'PM'}`;
  return `${h < 4 || h >= 20 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : 'शाम'} ${time} बजे`;
}

/** The API explains its other refusals. Anything else (no connection, a server
 *  fault) gets plain words instead of the browser's error text. */
export function tutorErrorText(e: unknown, locale: 'hi' | 'en'): string {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  const own = code ? TUTOR_ERRORS[code] : undefined;
  if (own) return own[locale];
  if (code && code !== 'INTERNAL_ERROR' && message) return message;
  return locale === 'hi' ? 'ट्यूटर से जवाब नहीं मिला। अपना इंटरनेट जाँचें और एक मिनट बाद फिर कोशिश करें।' : 'The tutor didn’t reply. Check your internet and try again in a minute.';
}

// ── A failed tutor question, kept on the device until it can be resent ──────
// Scoped to the signed-in student's own id, never one fixed key: a shared
// family phone must never let a second student see, or send, the first
// student's unsent question (FX-02).
const DRAFT_PREFIX = 'rr-tutor-pending-draft';
const DRAFT_MAX_AGE_MS = 24 * 60 * 60_000;
const draftKey = (userId: string) => `${DRAFT_PREFIX}:${userId}`;

export function saveDraft(userId: string, text: string) {
  try { window.localStorage.setItem(draftKey(userId), JSON.stringify({ text, savedAt: Date.now() })); } catch { /* private mode, or blocked — best-effort only */ }
}

/** Null once the draft is more than a day old (and drops it), as well as when
 *  there isn't one. */
export function readDraft(userId: string): string | null {
  try {
    const raw = window.localStorage.getItem(draftKey(userId));
    if (!raw) return null;
    const { text, savedAt } = JSON.parse(raw) as { text?: string; savedAt?: number };
    if (!text || !savedAt || Date.now() - savedAt > DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(draftKey(userId));
      return null;
    }
    return text;
  } catch {
    return null;
  }
}

export function clearDraft(userId: string) {
  try { window.localStorage.removeItem(draftKey(userId)); } catch { /* best-effort only */ }
}

/** Every draft left on this device, for whichever student last left one —
 *  wiped on sign-out, so the next person to sign in on this device starts
 *  clean (FX-02). */
export function clearAllTutorDrafts() {
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(DRAFT_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch { /* best-effort only */ }
}
