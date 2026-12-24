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

/** The API accepts 2000 characters; leave room for the longest steer above. */
export const TUTOR_MESSAGE_MAX = 1900;
