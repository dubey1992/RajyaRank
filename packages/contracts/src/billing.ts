import { z } from 'zod';

export const billingCycleSchema = z.enum(['MONTHLY', 'ANNUAL']);
export type BillingCycleValue = z.infer<typeof billingCycleSchema>;

export interface SubscriptionPlanView {
  id: string;
  code: string;
  nameHi: string;
  nameEn: string;
  priceMonthlyMinor: number;
  priceAnnualMinor: number;
  maxActiveStudents: number;
  maxStaffSeats: number;
  storageGb: number;
  internalFeeBps: number;
  externalFeeBps: number;
  // AI credits granted to this plan's orgs on the 1st of each month — see
  // WorkerService.sweepMonthlyAiCreditGrant. 0 for Starter.
  aiCreditsMonthly: number;
  active: boolean;
  sequence: number;
}

/** How long a new institute's free trial lasts. Used when a trial starts and
 *  shown on the public website, so the two can't disagree. The homepage banner
 *  (Marketing → Homepage banner) is typed by hand and needs changing too. */
export const INSTITUTE_TRIAL_DAYS = 30;

/** GET /institute-pricing: what the public website may show. Platform fees are
 *  left out on purpose. */
export interface InstitutePricingView {
  plans: Pick<SubscriptionPlanView, 'code' | 'nameHi' | 'nameEn' | 'priceMonthlyMinor' | 'maxActiveStudents' | 'maxStaffSeats' | 'aiCreditsMonthly'>[];
  trial: { days: number; maxStudents: number } | null;
  /** Cheapest first. */
  creditPacks: { priceMinor: number; credits: number }[];
}

export const upsertSubscriptionPlanSchema = z.object({
  code: z.string().min(2).max(40).regex(/^[A-Z0-9_]+$/, 'Uppercase letters, digits, underscores'),
  nameHi: z.string().min(1).max(80),
  nameEn: z.string().min(1).max(80),
  priceMonthlyMinor: z.number().int().min(0),
  priceAnnualMinor: z.number().int().min(0),
  maxActiveStudents: z.number().int().min(1),
  maxStaffSeats: z.number().int().min(1),
  storageGb: z.number().int().min(1),
  internalFeeBps: z.number().int().min(0).max(10000),
  externalFeeBps: z.number().int().min(0).max(10000),
  aiCreditsMonthly: z.number().int().min(0).default(0),
  active: z.boolean().default(true),
  sequence: z.number().int().min(0).default(0),
});
export type UpsertSubscriptionPlan = z.infer<typeof upsertSubscriptionPlanSchema>;

export const subscribeOrganizationSchema = z.object({
  planId: z.string().uuid(),
  billingCycle: billingCycleSchema,
});
export type SubscribeOrganization = z.infer<typeof subscribeOrganizationSchema>;

/** POST /academic/billing/subscribe response — the frontend opens Razorpay's
 *  Checkout (subscription_id + razorpayKeyId) right there rather than
 *  redirecting away; the subscription isn't real (no platform access
 *  unlocked) until POST /academic/billing/subscribe/verify confirms it.
 *  checkoutUrl (Razorpay's own hosted page for this subscription) is kept as
 *  a fallback link in case the in-page Checkout script fails to load. */
export interface SelfServeSubscribeResult {
  subscriptionId: string;
  checkoutUrl: string | null;
  razorpayKeyId: string | null;
  // Set only if this Head already saved a card — see CreateOrderResponse's
  // twin field for why.
  razorpayCustomerId?: string | null;
}

/** Super Admin manually setting/ending an institution's free trial from the
 *  Institutions screen — see BillingService.setTrialEnd/endTrialNow.
 *  Absolute, not a delta — an admin sets the actual date the trial runs
 *  through, rather than "add N days" (which silently compounded on whatever
 *  was already there and was easy to misread as "add N more days from now"). */
export const setTrialEndSchema = z.object({
  newEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.'),
});
export type SetTrialEnd = z.infer<typeof setTrialEndSchema>;

/** Super Admin overriding a trial institution's staff seat cap above its
 *  plan's default — see BillingService.setTrialStaffSeatOverride. Only ever
 *  honored while the subscription is still TRIAL. A reason is required so
 *  the grant is attributable, not just a bare number in the audit log. */
export const setTrialStaffSeatOverrideSchema = z.object({
  seatCount: z.number().int().min(1).max(999),
  reason: z.string().trim().min(3).max(300),
});
export type SetTrialStaffSeatOverride = z.infer<typeof setTrialStaffSeatOverrideSchema>;

export const confirmSelfServePaymentSchema = z.object({
  subscriptionId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});
export type ConfirmSelfServePayment = z.infer<typeof confirmSelfServePaymentSchema>;

export interface OrganizationSubscriptionView {
  id: string;
  orgId: string;
  orgName: string;
  planId: string;
  planNameHi: string;
  planNameEn: string;
  planMaxStaffSeats: number;
  billingCycle: BillingCycleValue;
  status: string;
  razorpaySubscriptionId: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  trialStaffSeatOverride: number | null;
  overrideReason: string | null;
}

/** Academic Head's own-institution billing summary — GET /academic/billing/subscription. */
export interface MySubscriptionView {
  subscription: {
    planId: string;
    planNameHi: string;
    planNameEn: string;
    billingCycle: BillingCycleValue;
    status: string;
    currentPeriodEnd: string | null;
  } | null;
  kycState: 'NOT_SUBMITTED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
  /** Set only when kycState is REJECTED. */
  kycRejectionReason: string | null;
}

export interface InstitutionInvoiceView {
  id: string;
  invoiceNumber: string;
  orgName: string;
  periodLabel: string;
  basePlanMinor: number;
  addOnsMinor: number;
  taxMinor: number;
  totalMinor: number;
  status: string;
  dueAt: string;
  paidAt: string | null;
}
