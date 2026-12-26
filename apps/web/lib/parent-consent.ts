import type { ApiError } from './api';

/** Codes and consent errors in words a child or parent can act on. */
export function codeErrorText(e: unknown, hi: boolean): string {
  const err = e as Partial<ApiError>;
  const known: Partial<Record<string, string>> = {
    AUTH_OTP_INVALID: hi ? 'कोड सही नहीं है या उसका समय खत्म हो गया। फिर से जाँचें, या नया कोड भेजें।' : 'That code isn’t right, or it has expired. Check it, or send a new one.',
    AUTH_OTP_EXPIRED: hi ? 'कोड का समय खत्म हो गया। नया कोड भेजें।' : 'That code has expired. Send a new one.',
    AUTH_OTP_TOO_MANY_ATTEMPTS: hi ? 'बहुत बार कोशिश हुई। 15 मिनट बाद फिर कोशिश करें।' : 'Too many tries. Wait 15 minutes and try again.',
    VALIDATION_FAILED: hi ? 'सही ईमेल और कोड भरें।' : 'Enter a valid email and code.',
  };
  return (err.code && known[err.code]) || err.message || (hi ? 'इंटरनेट जाँचें और फिर कोशिश करें।' : 'Check your internet connection and try again.');
}
