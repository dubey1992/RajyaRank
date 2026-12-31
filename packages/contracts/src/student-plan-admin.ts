import { z } from 'zod';
import { planSubjectSchema } from './self-learning-plans';

// ── Super Admin: students without an institute and their plans ─────────

/** What a dollar of tutor cost is shown as. A round figure for comparing cost
 *  with a plan's price, not an exchange rate. */
export const TUTOR_INR_PER_USD = 90;

/** Where a student stands, as the Student plans page shows it.
 *  ENDING: the plan ends within 7 days and won't renew.
 *  PAYMENT_FAILED: Razorpay could not take an autopay charge. */
export const PLAN_STUDENT_STATUS = ['FREE', 'FREE_ENDED', 'ACTIVE', 'ENDING', 'GRACE', 'PAYMENT_FAILED', 'ENDED'] as const;
export type PlanStudentStatus = (typeof PLAN_STUDENT_STATUS)[number];

export const planStudentsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  /** AUTOPAY and COST_ABOVE pick students in any status. */
  show: z.enum([...PLAN_STUDENT_STATUS, 'AUTOPAY', 'COST_ABOVE']).optional(),
  plan: z.string().regex(/^[A-Z_]{1,30}$/).optional(),
  skip: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type PlanStudentsQuery = z.infer<typeof planStudentsQuerySchema>;
export const PLAN_STUDENTS_PAGE = 50;

export interface PlanStudentRow {
  userId: string;
  name: string | null;
  email: string | null;
  /** Most digits hidden: "+91 98•••••210". */
  phone: string | null;
  /** Null when the student has no paid plan. PRO is the older Plus or Pro. */
  plan: { code: string; nameHi: string; nameEn: string } | null;
  status: PlanStudentStatus;
  /** Null when there is no such day. */
  endsAt: string | null;
  autopay: boolean;
  /** Null when nobody has paid. `method` is Razorpay's word: upi, card … */
  paidBy: { who: 'STUDENT' | 'PARENT' | 'AUTOPAY'; method: string | null } | null;
  /** The last 7 days. */
  tutor: { questions: number; costMinor: number };
  /** One row for the whole family (SS-03): its tutor use is all the children's
   *  together. Set only on the child the plan was bought for. */
  family: { children: number; names: string[] } | null;
}
export interface PlanStudentsPage { rows: PlanStudentRow[]; total: number }

export interface PlanStudentsOverview {
  /** `one_student_plan` is on. While it is off nobody is paused or reminded. */
  switchedOn: boolean;
  /** The Family plan can be sold and given. */
  familyOn: boolean;
  onFreeDays: number;
  paidActive: number;
  /** Of students whose free days ended or who bought a plan. */
  freeToPaid: { paid: number; of: number };
  renewalsDue: { total: number; autopay: number };
  inGrace: number;
  paidThisMonth: { netMinor: number; refundedMinor: number };
  alerts: { failedToday: number; costAbovePrice: number; refundsWaiting: number };
}

export const PLAN_EVENT_WHO = ['STUDENT', 'PARENT', 'SYSTEM', 'RAZORPAY', 'STAFF'] as const;
export interface PlanStudentEvent {
  at: string;
  /** An audit action, or 'signed_up' / 'order.paid' for things kept elsewhere. */
  action: string;
  ok: boolean;
  who: (typeof PLAN_EVENT_WHO)[number];
  /** Set for STAFF. */
  staffName: string | null;
  /** Only plan facts: dates, amounts, lengths, reminder kinds and reasons. */
  facts: Record<string, string | number | boolean | null>;
}

/** Every child on one Family plan. */
export interface PlanStudentFamily {
  holderId: string;
  max: number;
  /** The most the whole family could ask in a day. Null = no limit. */
  questionsADay: number | null;
  children: { memberId: string; userId: string; name: string | null; holder: boolean; joinedAt: string; /** The last 7 days. */ tutor: { questions: number; costMinor: number } }[];
}

export interface PlanStudentDetail {
  student: PlanStudentRow;
  signedUpAt: string;
  subscription: { planId: string; examId: string | null; subject: string | null; months: number | null; endsAt: string | null } | null;
  freeEndsAt: string | null;
  family: PlanStudentFamily | null;
  events: PlanStudentEvent[];
  /** The last 30 days, newest first, days without questions left out. */
  usage: { day: string; questions: number; costMinor: number }[];
  refundable: { paymentId: string; titleHi: string; titleEn: string; paidAt: string | null; amountMinor: number; leftMinor: number }[];
}

const reason = z.string().trim().min(5, 'Write a reason of at least 5 characters.').max(500);
export const addFreeDaysSchema = z.object({ days: z.number().int().min(1).max(90), reason }).strict();
export type AddFreeDays = z.infer<typeof addFreeDaysSchema>;
export const changeStudentPlanSchema = z
  .object({
    planId: z.string().min(1).max(80),
    examId: z.string().min(1).max(80).optional(),
    subject: planSubjectSchema.optional(),
    /** The last day it is open, in India. */
    endsOn: z.iso.date(),
    reason,
  })
  .strict();
export type ChangeStudentPlan = z.infer<typeof changeStudentPlanSchema>;
export const resendPlanReminderSchema = z.object({ reason }).strict();
export type ResendPlanReminder = z.infer<typeof resendPlanReminderSchema>;
export const refundStudentPlanSchema = z.object({ paymentId: z.string().min(1).max(80), amountMinor: z.number().int().min(100).optional(), reason }).strict();
export type RefundStudentPlan = z.infer<typeof refundStudentPlanSchema>;
export const removeFamilyChildSchema = z.object({ memberId: z.string().min(1).max(80), reason }).strict();
export type RemoveFamilyChild = z.infer<typeof removeFamilyChildSchema>;
export interface ResendPlanReminderResult { inApp: boolean; email: 'QUEUED' | 'NO_ADDRESS' | 'TURNED_OFF' | null }
