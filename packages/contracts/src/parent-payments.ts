import { z } from 'zod';
import { billingCycleSchema, type BillingCycleValue } from './billing';

// ── A parent pays for a child under 18 (SS-02) ─────────────────────────

/** What the child picked: one product, or a self-learning plan. */
export const askParentToPaySchema = z.union([
  z
    .object({
      productId: z.string().min(1).max(80),
      couponCode: z.string().trim().min(2).max(40).optional(),
      accessCode: z.string().trim().min(2).max(40).optional(),
    })
    .strict(),
  z.object({ planId: z.string().min(1).max(80), billingCycle: billingCycleSchema }).strict(),
]);
export type AskParentToPay = z.infer<typeof askParentToPaySchema>;

const token = z.string().min(20).max(100);
export const parentPaymentTokenSchema = z.object({ token });
export const confirmParentPaymentSchema = z.object({
  token,
  /** The Razorpay order or subscription that /checkout returned. */
  providerId: z.string().min(1).max(80),
  razorpayPaymentId: z.string().min(1).max(80),
  razorpaySignature: z.string().min(1).max(200),
});
export type ConfirmParentPayment = z.infer<typeof confirmParentPaymentSchema>;

/** A request the parent hasn't paid yet, as the child sees it. */
export interface ParentPaymentRequestView {
  productId: string | null;
  planId: string | null;
  billingCycle: BillingCycleValue | null;
  titleHi: string;
  titleEn: string;
  amountMinor: number;
  currency: string;
  sentTo: string;
  expiresAt: string;
}

/** What the parent's page shows. A paid, old or unknown link is just closed. */
export type ParentPaymentView =
  | { open: false }
  | {
      open: true;
      /** Letters only, because the child typed it. Null when there is none. */
      childFirstName: string | null;
      titleHi: string;
      titleEn: string;
      amountMinor: number;
      currency: string;
      /** Set for a plan that renews by itself. */
      billingCycle: BillingCycleValue | null;
      trialDays: number | null;
      /** Set for a one-time purchase that ends. */
      validityDays: number | null;
      expiresAt: string;
    };

export interface ParentPaymentCheckout {
  kind: 'ORDER' | 'SUBSCRIPTION';
  providerId: string;
  amountMinor: number;
  currency: string;
  /** Empty when this server has no Razorpay keys. */
  razorpayKeyId: string;
}
