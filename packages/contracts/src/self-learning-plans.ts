import { z } from 'zod';
import { TUTOR_PHOTOS_PER_DAY } from './agent';
import { billingCycleSchema, type BillingCycleValue } from './billing';

/** Direct-to-consumer self-learning subscription plans (Phase 11) — Free /
 *  Subject / Class / Family / Early Years. Distinct from the existing
 *  Plus/Pro job-exam Products in billing.ts: those are one-time exam-access
 *  purchases; these are recurring Razorpay-Subscriptions-backed plans whose
 *  only effect is the daily tutor-question cap — self-learning content
 *  itself stays free/open either way. */
export const PLAN_EXAM_ACCESS = ['NONE', 'ONE_EXAM', 'ALL_EXAMS'] as const;
export type PlanExamAccess = (typeof PLAN_EXAM_ACCESS)[number];

/** Lengths a plan can be bought for (one student plan). */
export const PLAN_MONTHS = [1, 3, 12] as const;
export type PlanMonths = (typeof PLAN_MONTHS)[number];
export const planMonthsSchema = z.union([z.literal(1), z.literal(3), z.literal(12)]);

type PlanPrices = Pick<StudentSubscriptionPlanView, 'priceMonthlyMinor' | 'priceQuarterlyMinor' | 'priceAnnualMinor'>;
/** The full amount for this length, GST included. Null when it isn't sold. */
export function planPriceMinor(plan: PlanPrices, months: PlanMonths): number | null {
  return (months === 1 ? plan.priceMonthlyMinor : months === 3 ? plan.priceQuarterlyMinor : plan.priceAnnualMinor) || null;
}

/** School subjects a one-exam plan can be bought for. A fixed list, because a
 *  child's choice is shown to their parent. */
export const PLAN_SUBJECTS = {
  MATHS: { hi: 'गणित', en: 'Maths' },
  SCIENCE: { hi: 'विज्ञान', en: 'Science' },
  SOCIAL_SCIENCE: { hi: 'सामाजिक विज्ञान', en: 'Social Science' },
  ENGLISH: { hi: 'अंग्रेज़ी', en: 'English' },
  HINDI: { hi: 'हिंदी', en: 'Hindi' },
  SANSKRIT: { hi: 'संस्कृत', en: 'Sanskrit' },
  EVS: { hi: 'पर्यावरण अध्ययन', en: 'EVS' },
  PHYSICS: { hi: 'भौतिकी', en: 'Physics' },
  CHEMISTRY: { hi: 'रसायन विज्ञान', en: 'Chemistry' },
  BIOLOGY: { hi: 'जीव विज्ञान', en: 'Biology' },
  HISTORY: { hi: 'इतिहास', en: 'History' },
  GEOGRAPHY: { hi: 'भूगोल', en: 'Geography' },
  POLITICAL_SCIENCE: { hi: 'राजनीति विज्ञान', en: 'Political Science' },
  ECONOMICS: { hi: 'अर्थशास्त्र', en: 'Economics' },
  ACCOUNTANCY: { hi: 'लेखाशास्त्र', en: 'Accountancy' },
  BUSINESS_STUDIES: { hi: 'व्यवसाय अध्ययन', en: 'Business Studies' },
  COMPUTER: { hi: 'कंप्यूटर', en: 'Computer' },
} as const;
export type PlanSubject = keyof typeof PLAN_SUBJECTS;
export const planSubjectSchema = z.enum(Object.keys(PLAN_SUBJECTS) as [PlanSubject, ...PlanSubject[]]);
/** The name of a saved subject, or null when there is none. */
export function planSubjectName(subject: string | null | undefined, hi: boolean): string | null {
  const s = subject ? PLAN_SUBJECTS[subject as PlanSubject] : undefined;
  return s ? (hi ? s.hi : s.en) : null;
}

/** What the buyer picked. A one-exam plan needs an exam or a school subject. */
const planChoice = {
  planId: z.string().min(1).max(80),
  months: planMonthsSchema,
  examId: z.string().min(1).max(80).optional(),
  subject: planSubjectSchema.optional(),
};
export const planChoiceSchema = z.object(planChoice).strict();
export type PlanChoice = z.infer<typeof planChoiceSchema>;
export const buyStudentPlanSchema = z.object({ ...planChoice, autopay: z.boolean().default(false) }).strict();
export type BuyStudentPlan = z.infer<typeof buyStudentPlanSchema>;

export type BuyStudentPlanResult =
  | { kind: 'ORDER'; orderId: string; providerId: string; amountMinor: number; currency: string; razorpayKeyId: string; razorpayCustomerId: string | null }
  | { kind: 'SUBSCRIPTION'; providerId: string; amountMinor: number; currency: string; razorpayKeyId: string; razorpayCustomerId: string | null };

/** Exams a one-exam plan can be bought for: those with something to open. */
export interface PlanExamChoice { id: string; nameHi: string; nameEn: string }

/** The most children a Super Admin can allow on one Family plan. */
export const MAX_FAMILY_CHILDREN = 6;

/** Super Admin's settings for one plan. */
export const updateStudentPlanSettingsSchema = z
  .object({
    nameHi: z.string().trim().min(1).max(60),
    nameEn: z.string().trim().min(1).max(60),
    priceMonthlyMinor: z.number().int().min(0).max(10_000_000),
    priceQuarterlyMinor: z.number().int().min(100).max(10_000_000).nullable(),
    priceAnnualMinor: z.number().int().min(100).max(10_000_000).nullable(),
    examAccess: z.enum(PLAN_EXAM_ACCESS),
    freeDays: z.number().int().min(1).max(365).nullable(),
    active: z.boolean(),
    // Null = no limit. More than 40 photos a day are never accepted.
    tutorMessagesPerDay: z.number().int().min(1).max(1000).nullable(),
    photosPerDay: z.number().int().min(0).max(TUTOR_PHOTOS_PER_DAY).nullable(),
    lookupsPerDay: z.number().int().min(0).max(100).nullable(),
    syllabusesPerMonth: z.number().int().min(0).max(100).nullable(),
    // AU-01: the AI test maker's own limits, always on (not gated by
    // fair_limits, unlike the four above).
    aiTestsPerDay: z.number().int().min(0).max(100).nullable(),
    aiTestMaxQuestions: z.number().int().min(10).max(100).nullable(),
    // AU-05/AU-06: papers and written answers the tutor marks, always on too.
    papersMarkedPerDay: z.number().int().min(0).max(100).nullable(),
    writtenAnswersPerDay: z.number().int().min(0).max(100).nullable(),
    // SS-03: the Family plan only.
    maxChildren: z.number().int().min(1).max(MAX_FAMILY_CHILDREN),
  })
  .partial()
  .strict();
export type UpdateStudentPlanSettings = z.infer<typeof updateStudentPlanSettingsSchema>;

/** What a plan allows (OL-07). Null = no limit. Super Admin always gets all of
 *  them. A plan shown to students has them only while `fair_limits` is on, and
 *  then only for what is switched on. */
export interface PlanLimits {
  tutorMessagesPerDay?: number | null;
  photosPerDay?: number | null;
  lookupsPerDay?: number | null;
  syllabusesPerMonth?: number | null;
  /** RajyaRank has school lessons that this plan opens. */
  schoolLessons?: boolean;
}

/** AU-01's own limits — always shown, unlike PlanLimits above. */
export interface AiTestPlanLimits {
  aiTestsPerDay: number | null;
  aiTestMaxQuestions: number | null;
}

/** AU-05/AU-06's own limits, a day. Null = no limit. */
export interface MarkingPlanLimits {
  papersMarkedPerDay: number | null;
  writtenAnswersPerDay: number | null;
}

export interface StudentSubscriptionPlanView extends PlanLimits, AiTestPlanLimits, MarkingPlanLimits {
  id: string;
  code: string;
  nameHi: string;
  nameEn: string;
  priceMonthlyMinor: number;
  /** Null = not sold for 3 months. */
  priceQuarterlyMinor: number | null;
  priceAnnualMinor: number | null;
  examAccess: PlanExamAccess;
  /** How long a new student can use the Free plan. */
  freeDays: number | null;
  /** Null = unlimited tutor questions/day. */
  dailyTutorQuestionCap: number | null;
  trialDays: number | null;
  /** Set only on the Family plan. Every limit is for each child. */
  maxChildren: number | null;
  active: boolean;
  sequence: number;
}

/** Where a student without an institute stands ("one student plan"). Null while
 *  the switch is off and for institute students.
 *  GRACE: the plan ended and is in its 3 extra days. */
export interface PlanAccessView {
  state: 'FREE' | 'FREE_ENDED' | 'ACTIVE' | 'GRACE' | 'ENDED';
  /** Lessons, tests and the tutor wait for a plan. */
  paused: boolean;
  /** When this state ends or, once paused, when it ended. Null when there is
   *  no such day. */
  endsAt: string | null;
  /** Autopay or a next plan already paid for will carry on. */
  renews: boolean;
  /** Free days still running. A plan bought now is counted from their end. */
  freeUntil: string | null;
}

/** Opens Razorpay's autopay approval for the plan the student already has. */
export interface AutopayCheckout {
  providerId: string;
  razorpayKeyId: string;
  razorpayCustomerId: string | null;
  amountMinor: number;
  firstChargeAt: string;
}

export const subscribeStudentPlanSchema = z.object({
  planId: z.guid(),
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
  /** 1, 3 or 12; null for a plan bought before "one student plan". */
  months: number | null;
  /** Renews by itself until it is turned off. */
  autopay: boolean;
  examAccess: PlanExamAccess;
  examNameHi: string | null;
  examNameEn: string | null;
  subject: string | null;
  /** The end date has passed; the plan stays open until this one. */
  graceEndsAt: string | null;
  /** Autopay can be turned on now: what it takes, how often and from when. */
  autopayOffer?: { amountMinor: number; months: 1 | 12; firstChargeAt: string } | null;
  /** Paid for, and starts when this plan ends. */
  next: { planNameHi: string; planNameEn: string; months: number; startsAt: string } | null;
  /** The student is on a Family plan (SS-03). */
  family?: {
    /** The plan was bought for this student, so it is theirs to renew. */
    holder: boolean;
    children: number;
    max: number;
    /** They have a plan of their own first. Family takes over when it ends. */
    afterOwn: boolean;
    endsAt: string | null;
  } | null;
}
