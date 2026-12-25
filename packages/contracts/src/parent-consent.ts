import { z } from 'zod';
import { worldPhoneSchema } from './phone';

// ── Parent consent for a minor's own account (Phase 9, India DPDP Act) ──

export const requestParentConsentSchema = z.object({
  parentPhone: worldPhoneSchema,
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
