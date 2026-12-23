import { z } from 'zod';
import { phoneSchema } from './common';

// ── Parent consent for a minor's own account (Phase 9, India DPDP Act) ──

export const requestParentConsentSchema = z.object({
  parentPhone: phoneSchema,
  parentName: z.string().trim().min(1).max(120).optional(),
  // Optional — only used for the weekly summary's email leg (Phase 10,
  // App-5). Consent itself is phone-OTP-verified regardless.
  parentEmail: z.string().trim().email().max(200).optional(),
});
export type RequestParentConsent = z.infer<typeof requestParentConsentSchema>;

export const verifyParentConsentSchema = z.object({ code: z.string().min(4).max(8) });
export type VerifyParentConsent = z.infer<typeof verifyParentConsentSchema>;

export interface ParentConsentStatus {
  required: boolean;
  parentPhone: string | null;
  parentEmail: string | null;
  verified: boolean;
  verifiedAt: string | null;
}
