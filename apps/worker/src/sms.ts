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

/** Text messages today, counted together with the API's sign-in codes
 *  (notifier.service.ts). Other messages stop at 80% of the day's limit, so
 *  codes can still go out (SEC-05). */
export async function countSms(redis: { incr(key: string): Promise<number>; expire(key: string, seconds: number): Promise<unknown> }): Promise<boolean> {
  const key = `rr:sms:day:${new Date().toISOString().slice(0, 10)}`;
  const sent = await redis.incr(key);
  if (sent === 1) await redis.expire(key, 2 * 86_400);
  return sent <= (Number(process.env.SMS_DAILY_BUDGET) || 2000) * 0.8;
}
