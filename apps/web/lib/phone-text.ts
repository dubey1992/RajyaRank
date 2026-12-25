import { localPhoneDigits, phoneCountry, type PhoneError } from '@rajyarank/contracts';

/** What is wrong with a phone number, with the length that country uses. */
export function phoneErrorText(error: PhoneError, dial: string, phone: string, hi: boolean): string {
  const country = phoneCountry(dial);
  if (error === 'required' || !country) return hi ? 'कृपया इसे भरें।' : 'Please fill this in.';
  if (error === 'phoneInvalid') {
    return hi ? `यह ${country.nameHi} का मोबाइल नंबर नहीं लगता। कृपया जाँचें।` : `This doesn’t look like a mobile number for ${country.nameEn}. Please check it.`;
  }
  const typed = localPhoneDigits(country, phone).length;
  const [min, max] = country.digits;
  return hi
    ? `${country.nameHi} (+${dial}) के नंबर में ${min === max ? min : `${min} या ${max}`} अंक होते हैं। इसमें ${typed} हैं।`
    : `Numbers for ${country.nameEn} (+${dial}) have ${min === max ? min : `${min} or ${max}`} digits. This one has ${typed}.`;
}
