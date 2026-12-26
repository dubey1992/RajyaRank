import { z } from 'zod';
import { worldPhoneSchema } from './phone';

// ── Parent consent for a minor's own account (Phase 9, India DPDP Act) ──

export const requestParentConsentSchema = z.object({
  // Kept but never proven. The website stops asking for it with `parent_link` on.
  parentPhone: worldPhoneSchema.optional(),
  parentName: z.string().trim().min(1).max(120).optional(),
  // The consent code goes here (SS-01), and later the weekly summary.
  parentEmail: z.string().trim().toLowerCase().email('Please enter a valid email address').max(200),
});
export type RequestParentConsent = z.infer<typeof requestParentConsentSchema>;

export const verifyParentConsentSchema = z.object({ code: z.string().min(4).max(8) });
export type VerifyParentConsent = z.infer<typeof verifyParentConsentSchema>;

/** One mailbox can be written several ways (capitals, "+tag", dots in Gmail).
 *  Used to stop a student naming their own address as the parent's. */
export function sameMailbox(a: string, b: string): boolean {
  const norm = (email: string) => {
    const [name = '', domain = ''] = email.trim().toLowerCase().split('@');
    const local = name.split('+')[0]!;
    return domain === 'gmail.com' || domain === 'googlemail.com' ? `${local.replace(/\./g, '')}@gmail.com` : `${local}@${domain}`;
  };
  return norm(a) === norm(b);
}

export interface ParentConsentStatus {
  required: boolean;
  parentPhone: string | null;
  parentEmail: string | null;
  verified: boolean;
  verifiedAt: string | null;
  // The rest only while the `parent_link` switch is on (OL-08).
  canShare?: boolean;
  /** A parent agreed with a code to their own email. `verified` can also mean
   *  that only the institute did. */
  confirmed?: boolean;
  /** Asked, not answered yet. `sentTo` is null when the child only shared a link. */
  waiting?: { sentTo: string | null } | null;
}

// ── The parent's own pages (OL-08) ─────────────────────────────────────

export const CONSENT_LINK_DAYS = 7;
const parentEmailSchema = requestParentConsentSchema.shape.parentEmail;
const tokenSchema = z.string().min(20).max(200);
const codeSchema = z.string().trim().min(4).max(8);

export interface ConsentLink {
  url: string;
  expiresAt: string;
}

export const consentLinkTokenSchema = z.object({ token: tokenSchema });
export const consentLinkCodeSchema = z.object({ token: tokenSchema, email: parentEmailSchema });
export type ConsentLinkCode = z.infer<typeof consentLinkCodeSchema>;
export const consentLinkConfirmSchema = z.object({ token: tokenSchema, code: codeSchema });
export type ConsentLinkConfirm = z.infer<typeof consentLinkConfirmSchema>;

export type ConsentLinkView =
  | { state: 'CLOSED' | 'CONFIRMED' }
  | { state: 'OPEN'; childFirstName: string | null; email: string | null; seesChats: boolean };

export const parentProgressCodeSchema = z.object({ email: parentEmailSchema, locale: z.enum(['hi', 'en']) });
export type ParentProgressCode = z.infer<typeof parentProgressCodeSchema>;
export const parentProgressOpenSchema = z.object({ email: parentEmailSchema, code: codeSchema });
export type ParentProgressOpen = z.infer<typeof parentProgressOpenSchema>;

/** What a parent may see. Chats only up to Class 5. */
export type ParentSees = 'PROGRESS' | 'CHATS';

/** One child, over the last 7 days. */
export interface ParentProgressView {
  childFirstName: string | null;
  classLevel: string | null;
  /** An estimate: see activeMinutes in the API. */
  minutes: number;
  activeDays: number;
  questions: number;
  questionsToday: number;
  topics: { nameHi: string; nameEn: string; done: boolean }[];
  /** Null from Class 6, or when the class isn't known. Oldest message first. */
  chats: { at: string; messages: { fromChild: boolean; text: string; photo: boolean }[] }[] | null;
}

// ── What staff see and do (SS-01) ──────────────────────────────────────

/** NOT_NEEDED: an adult, or no date of birth on record. PARENT: confirmed by
 *  the parent's code. INSTITUTE: the student's institute says it has consent. */
export type ConsentState = 'NOT_NEEDED' | 'MISSING' | 'PARENT' | 'INSTITUTE' | 'WITHDRAWN';

export interface StudentConsentView {
  state: ConsentState;
  /** YYYY-MM-DD, or null when the student was never asked. */
  dateOfBirth: string | null;
  isMinor: boolean;
}

export interface BatchConsentResult {
  recorded: number;
  alreadyRecorded: number;
  /** A parent withdrew consent. Record these one at a time, after asking. */
  withdrawn: number;
  adults: number;
  otherInstitute: number;
}

export const correctDateOfBirthSchema = z.object({
  dateOfBirth: z
    .string()
    .date()
    .refine((d) => new Date(d) < new Date() && new Date(d) > new Date('1920-01-01'), 'Enter a real date of birth.'),
  reason: z.string().trim().min(5, 'Say how you checked the date.').max(300),
});
export type CorrectDateOfBirth = z.infer<typeof correctDateOfBirthSchema>;
