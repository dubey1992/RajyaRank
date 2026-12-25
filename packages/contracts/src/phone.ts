import { z } from 'zod';

/** Countries offered on the sign-in screen. `mobile` checks the number after
 *  the country code, and `digits` is its shortest and longest length. Any
 *  other country works by typing the full number. */
export const PHONE_COUNTRIES = [
  { code: 'IN', dial: '91', nameHi: 'भारत', nameEn: 'India', digits: [10, 10], mobile: /^[6-9]\d{9}$/, example: '98765 43210' },
  { code: 'AE', dial: '971', nameHi: 'यूएई', nameEn: 'UAE', digits: [9, 9], mobile: /^5\d{8}$/, example: '50 123 4567' },
  { code: 'SA', dial: '966', nameHi: 'सऊदी अरब', nameEn: 'Saudi Arabia', digits: [9, 9], mobile: /^5\d{8}$/, example: '51 234 5678' },
  { code: 'QA', dial: '974', nameHi: 'क़तर', nameEn: 'Qatar', digits: [8, 8], mobile: /^[3567]\d{7}$/, example: '3312 3456' },
  { code: 'KW', dial: '965', nameHi: 'कुवैत', nameEn: 'Kuwait', digits: [8, 8], mobile: /^[4569]\d{7}$/, example: '5001 2345' },
  { code: 'OM', dial: '968', nameHi: 'ओमान', nameEn: 'Oman', digits: [8, 8], mobile: /^[79]\d{7}$/, example: '9212 3456' },
  { code: 'BH', dial: '973', nameHi: 'बहरीन', nameEn: 'Bahrain', digits: [8, 8], mobile: /^[36]\d{7}$/, example: '3600 1234' },
  { code: 'NP', dial: '977', nameHi: 'नेपाल', nameEn: 'Nepal', digits: [10, 10], mobile: /^9\d{9}$/, example: '984 1234567' },
  { code: 'BD', dial: '880', nameHi: 'बांग्लादेश', nameEn: 'Bangladesh', digits: [10, 10], mobile: /^1[3-9]\d{8}$/, example: '1812 345678' },
  { code: 'LK', dial: '94', nameHi: 'श्रीलंका', nameEn: 'Sri Lanka', digits: [9, 9], mobile: /^7\d{8}$/, example: '71 234 5678' },
  { code: 'BT', dial: '975', nameHi: 'भूटान', nameEn: 'Bhutan', digits: [8, 8], mobile: /^[17]7\d{6}$/, example: '1712 3456' },
  { code: 'SG', dial: '65', nameHi: 'सिंगापुर', nameEn: 'Singapore', digits: [8, 8], mobile: /^[89]\d{7}$/, example: '8123 4567' },
  { code: 'MY', dial: '60', nameHi: 'मलेशिया', nameEn: 'Malaysia', digits: [9, 10], mobile: /^1\d{8,9}$/, example: '12 345 6789' },
  { code: 'GB', dial: '44', nameHi: 'यूके', nameEn: 'UK', digits: [10, 10], mobile: /^7\d{9}$/, example: '7400 123456' },
  { code: 'US', dial: '1', nameHi: 'अमेरिका / कनाडा', nameEn: 'USA / Canada', digits: [10, 10], mobile: /^[2-9]\d{9}$/, example: '201 555 0123' },
  { code: 'AU', dial: '61', nameHi: 'ऑस्ट्रेलिया', nameEn: 'Australia', digits: [9, 9], mobile: /^4\d{8}$/, example: '412 345 678' },
] as const;

export type PhoneCountry = (typeof PHONE_COUNTRIES)[number];
export const phoneCountry = (dial: string): PhoneCountry | undefined => PHONE_COUNTRIES.find((c) => c.dial === dial);

/** "00" before a country code means the same as "+". */
const isFullNumber = (raw: string) => /^\s*(\+|00)/.test(raw);

/** The part after the country code, digits only: no repeated country code and
 *  no leading 0 from home. */
export function localPhoneDigits(country: PhoneCountry, raw: string): string {
  let digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (digits.startsWith(country.dial) && (isFullNumber(raw) || digits.length > country.digits[1])) digits = digits.slice(country.dial.length);
  return digits.replace(/^0+/, '');
}

/** What a phone field keeps of what was typed, pasted or filled in: digits, and
 *  no more than the country uses. A full number with another country's code
 *  moves the field to that country. Until the code is complete its "+" stays,
 *  or "+971…" typed key by key would turn into an Indian number. */
export function typedPhone(dial: string, raw: string): { dial: string; phone: string } {
  const all = raw.replace(/\D/g, '').replace(/^0+/, '');
  const full = isFullNumber(raw);
  const named = full ? PHONE_COUNTRIES.find((c) => all.startsWith(c.dial) && all.length > c.dial.length) : undefined;
  if (full && !named) return { dial, phone: `+${all.slice(0, 15)}` };
  if (raw.trim() === '0') return { dial, phone: '0' }; // may become "00"
  const country = named ?? phoneCountry(dial);
  if (!country) return { dial, phone: all.slice(0, 15) };
  return { dial: country.dial, phone: localPhoneDigits(country, raw).slice(0, country.digits[1]) };
}

export type PhoneError = 'required' | 'phoneDigits' | 'phoneInvalid';
export function phoneError(dial: string, raw: string): PhoneError | null {
  const country = phoneCountry(dial);
  if (!country) return 'phoneInvalid';
  const digits = localPhoneDigits(country, raw);
  if (!digits) return raw.trim() ? 'phoneInvalid' : 'required';
  // A code we don't list, or one not finished, is no number for this country.
  if (isFullNumber(raw) && !raw.replace(/\D/g, '').replace(/^0+/, '').startsWith(dial)) return 'phoneInvalid';
  if (digits.length < country.digits[0] || digits.length > country.digits[1]) return 'phoneDigits';
  return country.mobile.test(digits) ? null : 'phoneInvalid';
}

/** One way to write each number, or null when it can't be a mobile number.
 *  Indian numbers stay 10 digits, as every existing account has them; all
 *  others are "+" and the full number. */
export function normalisePhone(raw: string): string | null {
  const s = raw.replace(/[\s\-().]/g, '');
  if (!s.startsWith('+')) return /^[6-9]\d{9}$/.test(s) ? s : null;
  const digits = s.slice(1);
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  const country = PHONE_COUNTRIES.find((c) => digits.startsWith(c.dial));
  if (!country) return `+${digits}`;
  // People often keep the leading 0 they use at home.
  const local = digits.slice(country.dial.length).replace(/^0/, '');
  if (!country.mobile.test(local)) return null;
  return country.code === 'IN' ? local : `+${country.dial}${local}`;
}

export const isIndianPhone = (phone: string): boolean => !phone.startsWith('+');

/** How to show a saved number. */
export const displayPhone = (phone: string): string => (isIndianPhone(phone) ? `+91 ${phone}` : phone);

export const worldPhoneSchema = z
  .string()
  .min(1, 'Please enter your phone number')
  .max(24, 'Please enter a valid mobile number')
  .transform((raw, ctx) => {
    const phone = normalisePhone(raw);
    if (phone) return phone;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: raw.trim().startsWith('+') ? 'Please enter a valid mobile number for that country' : 'Please enter a valid 10-digit mobile number',
    });
    return z.NEVER;
  });
