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
  TUTOR_RESTING: { hi: 'ट्यूटर सुबह 6 बजे तक आराम कर रहा है।', en: 'The tutor is resting until 6 AM.' },
};

/** The API explains its other refusals. Anything else (no connection, a server
 *  fault) gets plain words instead of the browser's error text. */
export function tutorErrorText(e: unknown, locale: 'hi' | 'en'): string {
  const { code, message } = (e ?? {}) as { code?: string; message?: string };
  const own = code ? TUTOR_ERRORS[code] : undefined;
  if (own) return own[locale];
  if (code && code !== 'INTERNAL_ERROR' && message) return message;
  return locale === 'hi' ? 'ट्यूटर से जवाब नहीं मिला। अपना इंटरनेट जाँचें और एक मिनट बाद फिर कोशिश करें।' : 'The tutor didn’t reply. Check your internet and try again in a minute.';
}
