import { z } from 'zod';
import { worldPhoneSchema } from './phone';
import { SUPPORT_PHONE_TEXT } from './support-contact';

// ── Approval of new student sign-ups (docs/sign-up-approval.md) ────────

/** What a student who can't come in yet gets in /auth/me. */
export interface MyApproval {
  status: 'WAITING' | 'REJECTED';
  requestedAt: string;
  contactPhone: string | null;
}

/** In both languages and with the number, because app versions that have no
 *  waiting screen show the API's message as it is. */
export const WAITING_APPROVAL_MESSAGE =
  `आपका खाता अप्रूवल में है। जल्दी शुरू करने के लिए ${SUPPORT_PHONE_TEXT} पर कॉल या WhatsApp करें।  ` +
  `Your account is waiting for approval. To start sooner, call or WhatsApp ${SUPPORT_PHONE_TEXT}.`;
export const NOT_APPROVED_MESSAGE =
  `आपका खाता अभी चालू नहीं हुआ है। मदद के लिए ${SUPPORT_PHONE_TEXT} पर कॉल या WhatsApp करें।  ` +
  `Your account hasn't been opened. For help, call or WhatsApp ${SUPPORT_PHONE_TEXT}.`;

export const approvalContactSchema = z.object({ phone: worldPhoneSchema });
export type ApprovalContact = z.infer<typeof approvalContactSchema>;

// ── Super Admin ────────────────────────────────────────────────────────

export const SIGN_UP_APPROVAL_STATUSES = ['WAITING', 'APPROVED', 'REJECTED'] as const;
export type SignUpApprovalStatus = (typeof SIGN_UP_APPROVAL_STATUSES)[number];
export const SIGN_UP_APPROVAL_HOWS = ['ADMIN', 'INSTITUTE', 'INSTITUTE_LINK', 'SWITCH_OFF'] as const;
export type SignUpApprovalHow = (typeof SIGN_UP_APPROVAL_HOWS)[number];

export const SIGN_UP_APPROVALS_PAGE = 50;
export const signUpApprovalsQuerySchema = z.object({
  status: z.enum(SIGN_UP_APPROVAL_STATUSES).default('WAITING'),
  how: z.enum(SIGN_UP_APPROVAL_HOWS).optional(),
  /** Only students who came by this institute's link. */
  link: z.string().trim().max(64).optional(),
  q: z.string().trim().max(120).optional(),
  skip: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type SignUpApprovalsQuery = z.infer<typeof signUpApprovalsQuerySchema>;

export const rejectSignUpSchema = z.object({ note: z.string().trim().max(500).optional() });
export type RejectSignUp = z.infer<typeof rejectSignUpSchema>;

export const testNotificationSchema = z.object({ endpoint: z.string().url().max(2000) });
export type TestNotification = z.infer<typeof testNotificationSchema>;

export interface SignUpApprovalRow {
  userId: string;
  name: string | null;
  /** The number they left, or the one they sign in with. */
  phone: string | null;
  /** For a child's account, the parent's address. */
  email: string | null;
  signedUpWith: 'PHONE' | 'GOOGLE' | 'PARENT_EMAIL' | 'PASSWORD' | 'EMAIL_CODE';
  /** Whose link they came by, or the institute they are in now. */
  instituteName: string | null;
  status: SignUpApprovalStatus;
  requestedAt: string;
  decidedAt: string | null;
  decidedByName: string | null;
  how: SignUpApprovalHow | null;
  note: string | null;
}
export interface SignUpApprovalsPage {
  rows: SignUpApprovalRow[];
  total: number;
}
/** How many students each institute's link let in. */
export interface SignUpApprovalLink {
  instituteId: string;
  name: string;
  total: number;
  lastSevenDays: number;
}
export interface SignUpApprovalCounts {
  switchedOn: boolean;
  waiting: number;
  rejected: number;
}
