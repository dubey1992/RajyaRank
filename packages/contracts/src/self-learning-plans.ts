import { z } from 'zod';
import { billingCycleSchema, type BillingCycleValue } from './billing';

/** Direct-to-consumer self-learning subscription plans (Phase 11) — Free /
 *  Subject / Class / Family / Early Years. Distinct from the existing
 *  Plus/Pro job-exam Products in billing.ts: those are one-time exam-access
 *  purchases; these are recurring Razorpay-Subscriptions-backed plans whose
 *  only effect is the daily tutor-question cap — self-learning content
 *  itself stays free/open either way. */
export interface StudentSubscriptionPlanView {
  id: string;
  code: string;
  nameHi: string;
  nameEn: string;
  priceMonthlyMinor: number;
  priceAnnualMinor: number | null;
  /** Null = unlimited tutor questions/day. */
  dailyTutorQuestionCap: number | null;
  trialDays: number | null;
  maxChildren: number | null;
  active: boolean;
  sequence: number;
}

export const subscribeStudentPlanSchema = z.object({
  planId: z.string().uuid(),
  billingCycle: billingCycleSchema,
});
export type SubscribeStudentPlan = z.infer<typeof subscribeStudentPlanSchema>;

/** POST /self-learning/plans/subscribe response — mirrors
 *  SelfServeSubscribeResult in billing.ts. Null subscriptionId/checkoutUrl
 *  means the plan needed no Razorpay checkout at all (the FREE plan, or an
 *  admin-settled case). */
export interface StudentPlanSubscribeResult {
  subscriptionId: string | null;
  checkoutUrl: string | null;
  razorpayKeyId: string | null;
  razorpayCustomerId?: string | null;
}

export const confirmStudentPlanPaymentSchema = z.object({
  subscriptionId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});
export type ConfirmStudentPlanPayment = z.infer<typeof confirmStudentPlanPaymentSchema>;

export interface MyStudentSubscriptionView {
  planId: string;
  planCode: string;
  planNameHi: string;
  planNameEn: string;
  billingCycle: BillingCycleValue;
  status: string;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  dailyTutorQuestionCap: number | null;
}
