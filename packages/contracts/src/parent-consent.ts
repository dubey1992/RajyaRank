import { z } from 'zod';
import { phoneSchema } from './common';

// ── Parent consent for a minor's own account (Phase 9, India DPDP Act) ──

export const requestParentConsentSchema = z.object({
  parentPhone: phoneSchema,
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
