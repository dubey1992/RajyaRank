/** The full number, without "+". Saved Indian numbers are 10 digits; any other
 *  country is saved as "+" and the full number (OL-01). Adding 91 to one of
 *  those would send a stranger's phone the code. */
export function smsRecipient(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return phone.trim().startsWith('+') ? digits : `91${digits.slice(-10)}`;
}

/** While this key exists the sign-in page puts email codes first
 *  (StudentSignInService). It expires by itself, so SMS gets another try. */
export const SMS_DOWN_KEY = 'rr:sms:down';
export const SMS_DOWN_SECONDS = 15 * 60;
