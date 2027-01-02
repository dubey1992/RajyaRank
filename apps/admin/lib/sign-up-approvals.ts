import { isIndianPhone, type SignUpApprovalHow, type SignUpApprovalRow } from '@rajyarank/contracts';
import type { Locale } from './i18n';

/** Words for the New sign-ups page (docs/sign-up-approval.md). */
export const HOW_LABEL: Record<SignUpApprovalHow, { hi: string; en: string }> = {
  ADMIN: { hi: 'हमारी टीम ने मंज़ूर किया', en: 'Approved by our team' },
  INSTITUTE: { hi: 'संस्थान ने जोड़ा', en: 'Added by an institute' },
  INSTITUTE_LINK: { hi: 'संस्थान के लिंक से आए', en: 'Came by an institute’s link' },
  SWITCH_OFF: { hi: 'स्विच बंद करने पर अंदर आए', en: 'Let in when the switch was turned off' },
};
export const SIGNED_UP_WITH: Record<SignUpApprovalRow['signedUpWith'], { hi: string; en: string }> = {
  PHONE: { hi: 'मोबाइल नंबर से', en: 'Mobile number' },
  GOOGLE: { hi: 'Google से', en: 'Google' },
  PARENT_EMAIL: { hi: 'माता-पिता के ईमेल से', en: 'Parent’s email' },
  PASSWORD: { hi: 'ईमेल और पासवर्ड से', en: 'Email and password' },
  EMAIL_CODE: { hi: 'ईमेल कोड से', en: 'Email code' },
};

export function waited(since: string, now: string, locale: Locale): string {
  const minutes = Math.max(0, Math.floor((Date.parse(now) - Date.parse(since)) / 60_000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const [n, hi, en] = days ? [days, 'दिन', 'day'] : hours ? [hours, 'घंटे', 'hour'] : [minutes, 'मिनट', 'minute'];
  if (!minutes) return locale === 'hi' ? 'अभी-अभी आए' : 'Just now';
  return locale === 'hi' ? `${n} ${hi} से इंतज़ार में` : `Waiting for ${n} ${en}${n === 1 ? '' : 's'}`;
}

const full = (phone: string) => (isIndianPhone(phone) ? `+91${phone}` : phone);
export const callUrl = (phone: string) => `tel:${full(phone)}`;
/** The number can be a parent's, so the message names the student instead of
 *  greeting them. */
export function whatsAppUrl(phone: string, name: string | null, locale: Locale): string {
  const text = locale === 'hi'
    ? `नमस्ते! यह RajyaRank की टीम है। हम ${name ? `${name} के` : 'आपके'} RajyaRank खाते के बारे में बात करना चाहते हैं।`
    : `Hello! This is the RajyaRank team. We’d like to talk about ${name ? `${name}’s` : 'your'} RajyaRank account.`;
  return `https://wa.me/${full(phone).slice(1)}?text=${encodeURIComponent(text)}`;
}
