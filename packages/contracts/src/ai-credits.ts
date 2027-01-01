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

// Not .guid(): seeded packs have readable ids, as in the top-up order.
export const setAutoTopUpSchema = z
  .object({
    enabled: z.boolean(),
    packProductId: z.string().min(1).max(80).nullable(),
  })
  .refine((v) => !v.enabled || v.packProductId, { message: 'Choose a pack.', path: ['packProductId'] });
export type SetAutoTopUp = z.infer<typeof setAutoTopUpSchema>;

/** Auto top-up sends a payment link. It never charges by itself. */
export interface AiCreditAutoTopUpView {
  enabled: boolean;
  /** null: none chosen, or the chosen one is no longer sold. */
  packProductId: string | null;
  /** The link waiting to be paid. */
  link: { url: string; titleHi: string; titleEn: string; credits: number; amountMinor: number; sentAt: string; expiresAt: string } | null;
}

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

export const AI_CREDIT_USER_ROLES = ['STUDENT', 'TEACHER', 'ACADEMIC_HEAD', 'OTHER_STAFF'] as const;
export type AiCreditUserRole = (typeof AI_CREDIT_USER_ROLES)[number];
export const AI_CREDIT_ROLE_LABELS: Record<AiCreditUserRole, { hi: string; en: string }> = {
  STUDENT: { hi: 'छात्र', en: 'Student' },
  TEACHER: { hi: 'शिक्षक', en: 'Teacher' },
  ACADEMIC_HEAD: { hi: 'अकादमिक प्रमुख', en: 'Academic Head' },
  OTHER_STAFF: { hi: 'अन्य स्टाफ', en: 'Other staff' },
};
export const AI_CREDIT_BEFORE_TRACKING = { hi: 'ट्रैकिंग शुरू होने से पहले', en: 'Before tracking started' };

/** What a credit was used for, in the Head's words (CL-02). */
export const AI_CREDIT_FEATURES = ['TUTOR_QUESTION', 'NUDGE_DRAFT', 'QUESTION_DRAFT', 'RADAR_EXPLANATION', 'STAFF_CHAT'] as const;
export type AiCreditFeature = (typeof AI_CREDIT_FEATURES)[number];
export const AI_CREDIT_FEATURE_LABELS: Record<AiCreditFeature, { hi: string; en: string }> = {
  TUTOR_QUESTION: { hi: 'ट्यूटर से सवाल', en: 'Tutor question' },
  NUDGE_DRAFT: { hi: 'संदेश ड्राफ्ट', en: 'Nudge draft' },
  QUESTION_DRAFT: { hi: 'प्रश्न ड्राफ्ट', en: 'Question draft' },
  RADAR_EXPLANATION: { hi: 'रडार की जानकारी', en: 'Radar explanation' },
  STAFF_CHAT: { hi: 'स्टाफ़ चैट', en: 'Staff chat' },
};

/** The log reaches back 13 months. */
export const AI_ACTIVITY_MAX_DAYS = 397;
export const AI_ACTIVITY_PAGE_SIZE = 50;

const isoDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'Not a real date.');

/** `from` and `to` are days in Indian time, both included. */
export const aiActivityQuerySchema = z
  .object({
    from: isoDay,
    to: isoDay,
    userId: z.string().min(1).max(80).optional(),
    name: z.string().trim().min(2).max(80).optional(),
    role: z.enum(AI_CREDIT_USER_ROLES).optional(),
    batchId: z.string().min(1).max(80).optional(),
    feature: z.enum(AI_CREDIT_FEATURES).optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    locale: z.enum(['hi', 'en']).default('en'),
  })
  .refine((q) => q.from <= q.to, { message: 'The start date must be before the end date.', path: ['from'] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < AI_ACTIVITY_MAX_DAYS, { message: 'Choose 13 months or less.', path: ['from'] });
export type AiActivityQuery = z.infer<typeof aiActivityQuerySchema>;

/** One credit used. Never the question or the answer. */
export interface AiActivityRow {
  id: string;
  createdAt: string;
  userId: string | null;
  userName: string | null;
  /** null: used before the person was recorded. */
  role: AiCreditUserRole | null;
  batch: { id: string; nameHi: string; nameEn: string } | null;
  feature: AiCreditFeature;
  topic: { nameHi: string; nameEn: string } | null;
  credits: number;
}

export interface AiActivityPage {
  rows: AiActivityRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AiActivitySummary {
  creditsUsed: number;
  /** Top-ups and monthly credits in these dates, whatever the other filters. */
  creditsAdded: number;
  /** Every day in the range, including those with none. */
  byDay: { day: string; credits: number }[];
  topPeople: { userId: string; userName: string | null; role: AiCreditUserRole; credits: number }[];
  byRole: { role: AiCreditUserRole | null; credits: number }[];
  byFeature: { feature: AiCreditFeature; credits: number }[];
  byBatch: { batchId: string; nameHi: string; nameEn: string; credits: number }[];
  /** Set when one person is chosen. dailyLimit is null for staff. */
  person: { userId: string; userName: string | null; role: AiCreditUserRole; dailyLimit: number | null; off: AiCreditsOff | null } | null;
}

// ── Limits for one person or one batch (CL-03) ──

export const AI_CREDIT_LIMIT_MAX = 100_000;
/** null: no limit. */
export const setAiCreditLimitSchema = z.object({ monthlyLimit: z.number().int().min(1).max(AI_CREDIT_LIMIT_MAX).nullable() });
export type SetAiCreditLimit = z.infer<typeof setAiCreditLimitSchema>;
export const switchAiCreditsOffSchema = z.object({ reason: z.string().trim().min(5).max(300) });
export type SwitchAiCreditsOff = z.infer<typeof switchAiCreditsOffSchema>;

/** Since when a person can't use the institute's credits, and why. */
export interface AiCreditsOff { since: string; reason: string }
export interface AiCreditLimitsView {
  /** All staff, then this month's top 10 students and any who are switched off. */
  people: { userId: string; name: string | null; role: AiCreditUserRole; used: number; monthlyLimit: number | null; off: AiCreditsOff | null }[];
  /** `used` is this month's credits used by the batch's students. */
  batches: { batchId: string; nameHi: string; nameEn: string; used: number; monthlyLimit: number | null }[];
}

const MONTHS = {
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
/** '2026-12' as "December 2026". Written out, not Intl, so the server and
 *  every browser show the same Hindi. */
export const creditMonthLabel = (month: string, lang: 'hi' | 'en') => `${MONTHS[lang][Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;

/** One month of an institute's credits (UF-06).
 *  opening + granted + toppedUp + otherAdded - used = closing. */
export interface AiCreditStatementView {
  id: string;
  /** YYYY-MM in Indian time. */
  month: string;
  opening: number;
  granted: number;
  toppedUp: number;
  otherAdded: number;
  used: number;
  closing: number;
  createdAt: string;
}
export interface AiCreditStatementDetails {
  byFeature: { feature: AiCreditFeature; credits: number }[];
  /** batchId null: used by someone without a batch. */
  byBatch: { batchId: string | null; nameHi: string; nameEn: string; credits: number }[];
}
export interface AiCreditNoticesView {
  /** threshold is the percent used: 80 or 100. */
  lastAlert: { threshold: number; sentAt: string } | null;
  /** Newest first. */
  statements: AiCreditStatementView[];
}
export const aiCreditStatementPdfQuerySchema = z.object({ locale: z.enum(['hi', 'en']).default('en') });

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
