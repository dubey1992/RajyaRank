import { z } from 'zod';

/** Institute AI-credits ledger (Phase 11) — the Inst-AI-Credits admin page.
 *  Balance and usage come from AiCreditTransaction, an append-only log, not
 *  a separately maintained counter — see AiCreditsService. */
export interface AiCreditsBalanceView {
  balance: number;
  autoTopUpEnabled: boolean;
  assistantPaused: boolean;
  /** AT-02 — Academic Head's own per-student daily cap on institute-paid
   *  STUDENT_TUTOR turns, separate from the ledger balance above. */
  studentDailyTutorLimit: number;
}

export interface AiCreditsUsageView {
  balance: number;
  byAction: { action: string; amount: number }[];
  byBatch: { batchId: string; nameHi: string; nameEn: string; amount: number }[];
}

export const setAutoTopUpSchema = z.object({
  enabled: z.boolean(),
  packProductId: z.string().uuid().nullable(),
});
export type SetAutoTopUp = z.infer<typeof setAutoTopUpSchema>;

export const setAssistantPausedSchema = z.object({
  paused: z.boolean(),
});
export type SetAssistantPaused = z.infer<typeof setAssistantPausedSchema>;

export const setStudentDailyLimitSchema = z.object({
  limit: z.number().int().min(1).max(200),
});
export type SetStudentDailyLimit = z.infer<typeof setStudentDailyLimitSchema>;

/** Super Admin's AI-credit top-up pack catalog (Manage Plans → AI Credits
 *  tab) — these are Product rows of kind AI_CREDIT_PACK. Previously only
 *  settable via prisma/seed.ts; this is the admin UI for it. */
export const upsertAiCreditPackSchema = z.object({
  titleHi: z.string().min(1).max(80),
  titleEn: z.string().min(1).max(80),
  priceMinor: z.number().int().min(0),
  aiCreditAmount: z.number().int().min(1),
  active: z.boolean().default(true),
});
export type UpsertAiCreditPack = z.infer<typeof upsertAiCreditPackSchema>;

export interface AiCreditPackView {
  id: string;
  titleHi: string;
  titleEn: string;
  priceMinor: number;
  aiCreditAmount: number;
  active: boolean;
}

/** Super Admin's platform-wide ledger view — every AiCreditTransaction
 *  across every org, not just the calling org's own (see
 *  AiCreditsService.getUsageBreakdown for the org-scoped equivalent). */
export interface AiCreditTransactionAdminView {
  id: string;
  orgId: string;
  orgName: string;
  kind: 'CREDIT' | 'DEBIT';
  amount: number;
  reason: string;
  action: string | null;
  batchId: string | null;
  createdAt: string;
  /** Who spent it (CL-01). A DEBIT without a role is from before this was
   *  recorded; the user can also be gone since. */
  role?: AiCreditUserRole | null;
  userName?: string | null;
}

export type AiCreditUserRole = 'STUDENT' | 'TEACHER' | 'ACADEMIC_HEAD' | 'OTHER_STAFF';

/** An institute's own AI-credit top-up purchase history — academic/ai-credits/
 *  purchases. Separate from InstitutionInvoiceView (subscription invoices):
 *  top-ups are one-time Order/Payment purchases, reusing the generic
 *  receipt PDF (PaymentsService.renderReceiptPdf), not InstitutionInvoice. */
export interface AiCreditPurchaseView {
  id: string;
  status: string;
  amountMinor: number;
  productTitleHi: string;
  productTitleEn: string;
  createdAt: string;
}
