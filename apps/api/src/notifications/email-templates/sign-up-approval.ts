import { L, escapeHtml, renderEmailLayout, type EmailLocale } from './layout';

const p = (text: string, last = false) => `<p style="margin:0${last ? '' : ' 0 12px'};">${text}</p>`;

/** To Super Admins. The mobile number stays on the admin page, never in email. */
export function newSignUpEmail(locale: EmailLocale, name: string | null, url: string) {
  const heading = L(locale, 'नया स्टूडेंट अप्रूवल के इंतज़ार में', 'New student waiting for approval');
  const who = name ? escapeHtml(name) : L(locale, 'एक नए छात्र', 'A new student');
  const bodyHtml = p(L(locale, `${who} ने साइन अप किया है और आपकी मंज़ूरी का इंतज़ार कर रहे हैं।`, `${who} signed up and is waiting for your approval.`), true);
  return { subject: `RajyaRank: ${heading}`, html: renderEmailLayout({ locale, heading, bodyHtml, cta: { label: L(locale, 'नए साइन अप देखें', 'See new sign-ups'), href: url }, preheader: heading }) };
}

/** To Super Admins, once a day. */
export function waitingSignUpsEmail(locale: EmailLocale, count: number, url: string) {
  const heading = waitingSignUpsTitle(locale, count);
  const bodyHtml = p(L(locale, 'वे 12 घंटे से ज़्यादा समय से इंतज़ार कर रहे हैं।', 'They have waited for more than 12 hours.'), true);
  return { subject: `RajyaRank: ${heading}`, html: renderEmailLayout({ locale, heading, bodyHtml, cta: { label: L(locale, 'नए साइन अप देखें', 'See new sign-ups'), href: url }, preheader: heading }) };
}

export const waitingSignUpsTitle = (locale: EmailLocale, count: number) =>
  L(locale, `अप्रूवल के इंतज़ार में स्टूडेंट: ${count}`, `Students waiting for approval: ${count}`);

/** To the student, or to the parent's address for a child's account. */
export function signUpApprovedEmail(locale: EmailLocale, name: string | null, url: string) {
  const heading = L(locale, 'आपका खाता चालू हो गया है', 'Your account is open');
  const hello = name ? p(L(locale, `नमस्ते ${escapeHtml(name)},`, `Hello ${escapeHtml(name)},`)) : '';
  const bodyHtml = hello + p(L(locale, 'आपका RajyaRank खाता चालू हो गया है। अब साइन इन करके पढ़ाई शुरू करें।', 'Your RajyaRank account is open. You can sign in now and start learning.'), true);
  return { subject: L(locale, 'RajyaRank: आपका खाता चालू हो गया है', 'RajyaRank: your account is open'), html: renderEmailLayout({ locale, heading, bodyHtml, cta: { label: L(locale, 'साइन इन करें', 'Sign in'), href: url }, preheader: heading }) };
}
