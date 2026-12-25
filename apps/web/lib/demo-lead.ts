import { localPhoneDigits, phoneCountry, type DemoFieldError, type DemoRequestReceipt, type SubmitDemoRequest } from '@rajyarank/contracts';
import { apiFetch, type ApiError } from '@/lib/api';
import { trackEvent } from '@/lib/analytics';
import { getStoredAttribution } from '@/lib/attribution';
import { phoneErrorText } from '@/lib/phone-text';

/** What a visitor has typed so far. Kept in this tab only (sessionStorage),
 *  so a name or number never goes in a link, and gone once they finish. */
export interface DemoDraft {
  contactName: string;
  institutionName: string;
  dial: string;
  phone: string;
  city: string;
  studentRange: string;
  /** Set once the lead is saved; lets this tab add to that same lead. */
  token?: string;
}
export const EMPTY_DRAFT: DemoDraft = { contactName: '', institutionName: '', dial: '91', phone: '', city: '', studentRange: '' };
const KEY = 'rr_demo_lead';

export function readDraft(): DemoDraft | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? { ...EMPTY_DRAFT, ...(JSON.parse(raw) as Partial<DemoDraft>) } : null;
  } catch {
    return null;
  }
}
export function keepDraft(draft: DemoDraft | null) {
  try {
    if (draft) sessionStorage.setItem(KEY, JSON.stringify(draft));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: the next page simply starts empty.
  }
}

/** The draft's number in full, such as "+971501234567". */
export function draftPhone({ dial, phone }: Pick<DemoDraft, 'dial' | 'phone'>): string {
  const country = phoneCountry(dial);
  return country ? `+${dial}${localPhoneDigits(country, phone)}` : phone;
}

type Lead = Omit<SubmitDemoRequest, 'audience' | 'hp'>;

/** Adds to the lead this tab already saved, or saves a new one. The full lead
 *  is always passed, so an expired token costs nothing: it is saved again. */
export async function saveLead(lead: Lead, token: string | undefined, source: string, hp = ''): Promise<string | undefined> {
  if (token) {
    try {
      await apiFetch('/demo-requests', { method: 'PATCH', body: JSON.stringify({ ...lead, token }) });
      return token;
    } catch (e) {
      if (!/^DEMO_TOKEN_/.test((e as ApiError).code)) throw e;
    }
  }
  const receipt = await apiFetch<DemoRequestReceipt>('/demo-requests', {
    method: 'POST',
    body: JSON.stringify({ ...lead, audience: 'INSTITUTE', ...getStoredAttribution(), hp }),
  });
  // Never a name, number, email or institute here.
  if (!token) trackEvent('generate_lead', { method: source, has_student_count: Boolean(lead.studentRange) });
  return receipt.updateToken;
}

export function demoFieldMessage(error: DemoFieldError | undefined, form: Pick<DemoDraft, 'dial' | 'phone'>, hi: boolean): string | undefined {
  if (!error) return undefined;
  if (error === 'phoneDigits' || error === 'phoneInvalid') return phoneErrorText(error, form.dial, form.phone, hi);
  const L = (h: string, e: string) => (hi ? h : e);
  return {
    required: L('कृपया इसे भरें।', 'Please fill this in.'),
    tooLong: L('कृपया इसे छोटा करें।', 'Please make this shorter.'),
    emailInvalid: L('यह ईमेल सही नहीं लगता। कृपया जाँचें।', 'This doesn’t look like an email address. Please check it.'),
  }[error];
}

/** The API answers in English, so the common cases get our own words. */
export function demoSaveMessage(e: unknown, hi: boolean): string {
  const code = (e as ApiError | undefined)?.code ?? '';
  if (/RATE|TOO_MANY/.test(code)) return hi ? 'बहुत बार कोशिश हुई। एक मिनट बाद फिर भेजें।' : 'Too many tries. Please send it again in a minute.';
  return hi ? 'अभी सेव नहीं हो सका। अपना इंटरनेट जाँचें और फिर कोशिश करें।' : 'We couldn’t save that. Check your connection and try again.';
}
