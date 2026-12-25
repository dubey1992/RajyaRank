import { L, escapeHtml, renderEmailLayout, type EmailLocale } from '../notifications/email-templates/layout';

export type ReminderKind = 'FREE_3' | 'FREE_1' | 'FREE_0' | 'PLAN_7' | 'PLAN_3' | 'PLAN_1' | 'GRACE' | 'PAUSED';

const IST_MS = 5.5 * 3_600_000;
const istDay = (d: Date) => Math.floor((d.getTime() + IST_MS) / 86_400_000);
/** Calendar days in India: 1 is tomorrow, 0 is today. */
export const daysUntil = (end: Date, now = new Date()) => istDay(end) - istDay(now);

/** Free days: 3 days before, 1 day before and on the day. */
export function freeReminder(days: number): ReminderKind | null {
  return days > 3 ? null : days > 1 ? 'FREE_3' : days === 1 ? 'FREE_1' : 'FREE_0';
}
/** A paid plan that won't renew by itself: 7, 3 and 1 days before. A late run
 *  sends the nearest one, never all of them. */
export function planReminder(days: number): ReminderKind | null {
  return days > 7 ? null : days > 3 ? 'PLAN_7' : days > 1 ? 'PLAN_3' : 'PLAN_1';
}

const MONTHS = {
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
export function istDate(d: Date, locale: EmailLocale): string {
  const at = new Date(d.getTime() + IST_MS);
  return `${at.getUTCDate()} ${MONTHS[locale][at.getUTCMonth()]}`;
}

interface Facts {
  kind: ReminderKind;
  /** The end of the free days or of the plan. */
  endsAt: Date;
  /** When the 3 extra days end. */
  graceEndsAt?: Date;
  days: number;
  plan?: { nameHi: string; nameEn: string };
  /** Lessons, tests and the tutor will wait. Not so for an institute's student
   *  or someone with free days or Pro/Plus left. */
  pauses: boolean;
  isMinor: boolean;
}

/** The words of a reminder, the same in the app and in the email. */
export function reminderText(f: Facts, locale: EmailLocale): { title: string; body: string } {
  const t = (hi: string, en: string) => L(locale, hi, en);
  const plan = f.plan ? t(f.plan.nameHi, f.plan.nameEn) : '';
  const on = istDate(f.endsAt, locale);
  const when = f.days <= 0 ? t('आज', 'today') : f.days === 1 ? t('कल', 'tomorrow') : t(`${on} को`, `on ${on}`);
  const parent = f.isMinor ? t(' भुगतान आपके अभिभावक करेंगे।', ' Your parent can pay for you.') : '';
  const safe = t(' आपका स्टडी प्लान और पुराना काम सुरक्षित रहेगा।', ' Your study plan and earlier work stay safe.');
  if (f.kind.startsWith('FREE')) {
    const over = f.endsAt <= new Date();
    return {
      title: over ? t('आपके मुफ़्त दिन पूरे हो गए', 'Your free days have ended') : t(`आपके मुफ़्त दिन ${when} पूरे होंगे`, `Your free days end ${when}`),
      body: (over ? t('पाठ, टेस्ट और RajyaRank AI ट्यूटर रुक गए हैं। आगे पढ़ने के लिए प्लान चुनें।', 'Lessons, tests and RajyaRank AI Tutor are paused. Choose a plan to carry on.') : t('उसके बाद पाठ, टेस्ट और RajyaRank AI ट्यूटर रुक जाएँगे, जब तक आप प्लान न चुनें। अभी प्लान लेने पर बचे हुए मुफ़्त दिन कम नहीं होंगे।', 'After that, lessons, tests and RajyaRank AI Tutor pause until you choose a plan. If you choose one now, you keep the free days you have left.')) + parent + safe,
    };
  }
  if (f.kind === 'PAUSED') return { title: t(`आपका ${plan} प्लान रुक गया है`, `Your ${plan} plan is paused`), body: t('पाठ, टेस्ट और RajyaRank AI ट्यूटर रुक गए हैं। आगे पढ़ने के लिए प्लान फिर से लें।', 'Lessons, tests and RajyaRank AI Tutor are paused. Renew your plan to carry on.') + parent + safe };
  const grace = f.graceEndsAt ? istDate(f.graceEndsAt, locale) : '';
  if (f.kind === 'GRACE') return { title: t(`आपका ${plan} प्लान खत्म हो गया`, `Your ${plan} plan has ended`), body: t(`यह ${grace} तक खुला रहेगा। जारी रखने के लिए उससे पहले भुगतान करें।`, `It stays open until ${grace}. Pay before then to keep going.`) + parent };
  return {
    title: t(`आपका ${plan} प्लान ${when} खत्म होगा`, `Your ${plan} plan ends ${when}`),
    body: t('यह अपने आप नहीं बढ़ेगा और कोई पैसा नहीं कटेगा। जारी रखना हो तो फिर से भुगतान करें। नया समय मौजूदा समय के बाद जुड़ेगा।', 'It won’t renew by itself and nothing will be charged. To keep going, pay again. The new time is added after what you have left.')
      + (f.pauses ? t(' भुगतान न होने पर पाठ, टेस्ट और ट्यूटर 3 दिन बाद रुक जाएँगे।', ' Otherwise lessons, tests and the tutor pause 3 days after it ends.') : '') + parent,
  };
}

export function reminderEmail(f: Facts, locale: EmailLocale, webUrl: string): { subject: string; html: string } {
  const { title, body } = reminderText(f, locale);
  return {
    subject: `RajyaRank: ${title}`,
    html: renderEmailLayout({ locale, heading: title, preheader: body, bodyHtml: `<p style="margin:0;">${escapeHtml(body)}</p>`, cta: { label: L(locale, 'प्लान देखें', 'See plans'), href: `${webUrl}/${locale}/self-learning/plans` } }),
  };
}
