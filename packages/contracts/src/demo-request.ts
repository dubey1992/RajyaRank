import { z } from 'zod';
import { PHONE_COUNTRIES } from './phone';

/** Choices on the demo form. Values are what is saved; labels are [Hindi,
 *  English] and shared by the form, the admin portal and the staff email. */
export const DEMO_AUDIENCES = ['INSTITUTE', 'STUDENT'] as const;
export const DEMO_STUDENT_RANGES = {
  UNDER_50: ['50 से कम', 'Under 50'],
  '50_200': ['50 से 200', '50 to 200'],
  '200_1000': ['200 से 1,000', '200 to 1,000'],
  OVER_1000: ['1,000 से ज़्यादा', 'Over 1,000'],
} as const;
export const DEMO_CALL_TIMES = {
  TODAY: ['आज', 'Today'],
  TOMORROW: ['कल', 'Tomorrow'],
  THIS_WEEK: ['इस हफ़्ते', 'This week'],
  MORNINGS: ['सुबह', 'Mornings'],
  EVENINGS: ['शाम', 'Evenings'],
} as const;
export const DEMO_INTERESTS = {
  BATCHES_TESTS: ['बैच और टेस्ट', 'Batches and tests'],
  AI_TUTOR: ['मेरे छात्रों के लिए RajyaRank AI ट्यूटर', 'RajyaRank AI Tutor for my students'],
  SELL_COURSES: ['अपने कोर्स ऑनलाइन बेचना', 'Selling my courses online'],
  ATTENDANCE: ['उपस्थिति', 'Attendance'],
} as const;
export type DemoStudentRange = keyof typeof DEMO_STUDENT_RANGES;
export type DemoCallTime = keyof typeof DEMO_CALL_TIMES;
export type DemoInterest = keyof typeof DEMO_INTERESTS;

const keysOf = <T extends object>(o: T) => Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];
export function demoLabel(options: Record<string, readonly [string, string]>, value: string | null | undefined, hi: boolean): string | null {
  return value ? (options[value]?.[hi ? 0 : 1] ?? value) : null;
}

/** What step 2 of the form can add. */
const stepTwoFields = {
  preferredCallTime: z.enum(keysOf(DEMO_CALL_TIMES)).optional(),
  interests: z.array(z.enum(keysOf(DEMO_INTERESTS))).max(10).optional(),
  whatsappOptIn: z.boolean().optional(),
};

export const submitDemoRequestSchema = z.object({
  institutionName: z.string().min(1).max(160),
  contactName: z.string().min(1).max(120),
  // Optional: the quick form asks only for a mobile number.
  email: z.string().email().optional(),
  audience: z.enum(DEMO_AUDIENCES).optional(),
  studentRange: z.enum(keysOf(DEMO_STUDENT_RANGES)).optional(),
  ...stepTwoFields,
  phone: z.string().min(6).max(20),
  role: z.string().max(80).optional(),
  city: z.string().max(80).optional(),
  studentCount: z.coerce.number().int().positive().max(1_000_000).optional(),
  message: z.string().max(4000).optional(),
  // First-touch marketing attribution — see apps/web/lib/attribution.ts.
  // All optional: a direct/bookmarked visit has none of these.
  utmSource: z.string().max(120).optional(),
  utmMedium: z.string().max(120).optional(),
  utmCampaign: z.string().max(120).optional(),
  referrerHost: z.string().max(200).optional(),
  landingPath: z.string().max(300).optional(),
  // Honeypot — see submitContactSchema's identical field for why this is
  // deliberately unconstrained here rather than rejected at validation time.
  hp: z.string().max(500).optional(),
});
export type SubmitDemoRequest = z.infer<typeof submitDemoRequestSchema>;

/** A new lead's answer. The token lets this browser, and nobody else, add to
 *  the lead for a short time. It is missing for a bot caught by the honeypot. */
export interface DemoRequestReceipt {
  ok: true;
  updateToken?: string;
}

export const updateDemoRequestSchema = z.object({
  token: z.string().min(1).max(400),
  institutionName: z.string().trim().min(1).max(160).optional(),
  contactName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(6).max(20).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  studentRange: z.enum(keysOf(DEMO_STUDENT_RANGES)).optional(),
  email: z.string().trim().email().optional(),
  ...stepTwoFields,
});
export type UpdateDemoRequest = z.infer<typeof updateDemoRequestSchema>;

// ── The form's own checks ────────────────────────────────────────────────────

export interface DemoStepOne {
  contactName: string;
  institutionName: string;
  /** Country calling code without "+", such as "91". */
  dial: string;
  phone: string;
  city: string;
  studentRange: string;
}
export type DemoFieldError = 'required' | 'tooLong' | 'phoneDigits' | 'phoneInvalid' | 'emailInvalid';
export type DemoFormErrors<K extends string> = Partial<Record<K, DemoFieldError>>;

/** Digits as typed, without spaces, a repeated country code or a leading 0. */
export function demoPhoneDigits(dial: string, raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+') && digits.startsWith(dial)) digits = digits.slice(dial.length);
  else if (dial === '91' && digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  return digits.replace(/^0+/, '');
}

/** Indian numbers are checked exactly; other countries by length only. */
export function demoPhoneError(dial: string, raw: string): DemoFieldError | null {
  const digits = demoPhoneDigits(dial, raw);
  if (!digits) return raw.trim() ? 'phoneInvalid' : 'required';
  if (dial === '91') {
    if (digits.length !== 10) return 'phoneDigits';
    return /^[6-9]\d{9}$/.test(digits) ? null : 'phoneInvalid';
  }
  return digits.length >= 6 && dial.length + digits.length <= 15 ? null : 'phoneInvalid';
}

const textError = (value: string, max: number): DemoFieldError | null => (!value.trim() ? 'required' : value.trim().length > max ? 'tooLong' : null);

export function checkDemoQuick(v: Pick<DemoStepOne, 'contactName' | 'institutionName' | 'dial' | 'phone'>): DemoFormErrors<'contactName' | 'institutionName' | 'phone'> {
  return dropEmpty({
    contactName: textError(v.contactName, 120),
    institutionName: textError(v.institutionName, 160),
    phone: demoPhoneError(v.dial, v.phone),
  });
}
export function checkDemoStepOne(v: DemoStepOne): DemoFormErrors<'contactName' | 'institutionName' | 'phone' | 'city' | 'studentRange'> {
  return { ...checkDemoQuick(v), ...dropEmpty({ city: textError(v.city, 80), studentRange: v.studentRange in DEMO_STUDENT_RANGES ? null : ('required' as const) }) };
}
export function checkDemoEmail(email: string): DemoFieldError | null {
  return !email.trim() || z.string().email().safeParse(email.trim()).success ? null : 'emailInvalid';
}
function dropEmpty<K extends string>(errors: Record<K, DemoFieldError | null>): DemoFormErrors<K> {
  return Object.fromEntries(Object.entries(errors).filter(([, e]) => e)) as DemoFormErrors<K>;
}

/** Country codes offered on the form, India first. */
export const DEMO_DIAL_CODES = PHONE_COUNTRIES.map(({ code, dial, nameHi, nameEn }) => ({ code, dial, nameHi, nameEn }));

export interface DemoRequestView {
  id: string;
  institutionName: string;
  contactName: string;
  email: string | null;
  phone: string;
  audience: string | null;
  studentRange: string | null;
  preferredCallTime: string | null;
  interests: string[];
  whatsappOptIn: boolean;
  role: string | null;
  city: string | null;
  studentCount: number | null;
  message: string | null;
  status: 'NEW' | 'CONTACTED' | 'RESOLVED';
  createdAt: string;
  resolvedAt: string | null;
  lastRepliedAt: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  referrerHost: string | null;
  landingPath: string | null;
  replies: DemoRequestReplyView[];
}

// ── Demo request replies ─────────────────────────────────────────────────────
// Up to 5 Cc addresses, any domain — staff pick the right people per reply,
// no fixed allow-list (decided 2026-12-23).
export const demoRequestReplySchema = z.object({
  subject: z.string().min(1).max(200),
  bodyText: z.string().min(1).max(5000),
  ccEmails: z.array(z.string().email()).max(5).optional(),
  markResolved: z.boolean().optional(),
});
export type DemoRequestReplyInput = z.infer<typeof demoRequestReplySchema>;

export interface DemoRequestReplyView {
  id: string;
  authorUserId: string;
  toEmail: string;
  ccEmails: string[];
  subject: string;
  bodyText: string;
  status: 'QUEUED' | 'SENT' | 'FAILED';
  error: string | null;
  createdAt: string;
  sentAt: string | null;
}
