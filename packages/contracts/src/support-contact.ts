/** RajyaRank's one support number, for calls and WhatsApp. */
export const SUPPORT_PHONE = '+919205313831';
/** The same number, as people read it. */
export const SUPPORT_PHONE_TEXT = '+91 92053 13831';

export const supportWhatsAppUrl = (message: string): string => `https://wa.me/${SUPPORT_PHONE.slice(1)}?text=${encodeURIComponent(message)}`;
