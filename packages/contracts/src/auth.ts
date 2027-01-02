import { z } from 'zod';
import type { PlanAccessView } from './self-learning-plans';
import { emailSchema, localeSchema, passwordSchema, phoneSchema } from './common';
import { worldPhoneSchema } from './phone';
import type { MyApproval } from './sign-up-approval';

// ── Student OTP ─────────────────────────────────────────────────────────────
export const studentOtpRequestSchema = z.object({ phone: worldPhoneSchema });
export type StudentOtpRequest = z.infer<typeof studentOtpRequestSchema>;

export const studentOtpVerifySchema = z.object({
  phone: worldPhoneSchema,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  // First-touch institute referral attribution — an Organization.accessCode,
  // only ever applied when this verify call actually creates a new account
  // (a returning student's login is unaffected). Silently ignored if it
  // doesn't match any institute.
  referralCode: z.string().max(40).optional(),
  // RV-02: only used when this verify actually creates a new account.
  name: z.string().trim().min(1, 'Please enter your name').max(120).optional(),
});
export type StudentOtpVerify = z.infer<typeof studentOtpVerifySchema>;

// ── Every way in (OL-01) ────────────────────────────────────────────────────
/** What the sign-in screen may offer. All false while the switch is off, and
 *  the screen then stays as it was. */
export interface SignInMethods {
  emailCode: boolean;
  phone: boolean;
  google: boolean;
  /** Phone codes aren't arriving, so don't lead with them. */
  smsDown: boolean;
}

const signInEmail = z.string().trim().toLowerCase().min(1, 'Please enter your email address').max(200).email('Please enter a valid email address');
const sixDigits = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');
// RV-02: the Create account tab asks for a name; Sign in (an existing
// account) never does. Optional here since both tabs share this schema —
// the API only ever applies it while actually creating a new account, never
// to overwrite an existing one's name on a later sign-in.
const studentNameSchema = z.string().trim().min(1, 'Please enter your name').max(120).optional();

export const emailCodeRequestSchema = z.object({ email: signInEmail, locale: localeSchema.default('en') });
export type EmailCodeRequest = z.infer<typeof emailCodeRequestSchema>;

export const emailCodeVerifySchema = z.object({ email: signInEmail, code: sixDigits, locale: localeSchema.default('en'), referralCode: z.string().max(40).optional(), name: studentNameSchema });
export type EmailCodeVerify = z.infer<typeof emailCodeVerifySchema>;

/** A child with no email signs up with a parent's. */
export const childSignUpRequestSchema = z.object({
  childName: z.string().trim().min(1, 'Please enter the child’s name').max(120),
  dateOfBirth: z
    .string()
    .date('Please enter the date of birth')
    .refine((d) => new Date(d) < new Date() && new Date(d) > new Date('1920-01-01'), 'Enter a real date of birth.'),
  parentEmail: signInEmail,
  parentPhone: worldPhoneSchema,
  locale: localeSchema.default('en'),
});
export type ChildSignUpRequest = z.infer<typeof childSignUpRequestSchema>;

export const childSignUpVerifySchema = childSignUpRequestSchema.extend({ code: sixDigits, referralCode: z.string().max(40).optional() });
export type ChildSignUpVerify = z.infer<typeof childSignUpVerifySchema>;

export const chooseAccountSchema = z.object({ pickToken: z.string().min(20).max(100), userId: z.string().min(1).max(80) });
export type ChooseAccount = z.infer<typeof chooseAccountSchema>;

/** One email can open several accounts: a parent's children share it. */
export type EmailCodeResult =
  | { status: 'SIGNED_IN'; homeRoute: string; accessToken: string; refreshToken: string; expiresIn: number }
  | { status: 'CHOOSE'; pickToken: string; accounts: { id: string; name: string | null }[] };

// ── Student email + password (signup, login, password reset) ────────────────
export const studentSignupRequestSchema = z.object({ email: emailSchema });
export type StudentSignupRequest = z.infer<typeof studentSignupRequestSchema>;

export const studentSignupVerifySchema = z.object({
  email: emailSchema,
  code: z.string().min(4).max(10),
  password: passwordSchema,
  // Same first-touch institute referral attribution as studentOtpVerifySchema.
  referralCode: z.string().max(40).optional(),
  // RV-02: this endpoint only ever creates an account, so a name is always
  // welcome, but stays optional server-side — some very old cached clients
  // may not send it yet, and a blank name is not a reason to fail a signup.
  name: z.string().trim().min(1, 'Please enter your name').max(120).optional(),
});
export type StudentSignupVerify = z.infer<typeof studentSignupVerifySchema>;

export const studentLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
  remember: z.boolean().optional(),
});
export type StudentLogin = z.infer<typeof studentLoginSchema>;

export const studentPasswordForgotSchema = z.object({ email: emailSchema });
export type StudentPasswordForgot = z.infer<typeof studentPasswordForgotSchema>;

export const studentPasswordResetSchema = z.object({
  email: emailSchema,
  code: z.string().min(4).max(10),
  password: passwordSchema,
});
export type StudentPasswordReset = z.infer<typeof studentPasswordResetSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});
export type ChangePassword = z.infer<typeof changePasswordSchema>;

// ── Staff login + MFA ────────────────────────────────────────────────────────
export const staffLoginSchema = z.object({
  workEmail: emailSchema,
  password: z.string().min(1),
  /** "Remember me" — when false, the session uses a short, not-remembered TTL. */
  remember: z.boolean().optional(),
});
export type StaffLogin = z.infer<typeof staffLoginSchema>;

export const staffMfaVerifySchema = z.object({
  mfaToken: z.string().min(1),
  totp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit authenticator code'),
  // Opt in to skipping the TOTP challenge on this device for TRUSTED_DEVICE_TTL.
  trustDevice: z.boolean().optional().default(false),
});
export type StaffMfaVerify = z.infer<typeof staffMfaVerifySchema>;

// ── Password reset (staff email + code, delivered over email) ────────────────
export const passwordForgotSchema = z.object({ workEmail: emailSchema });
export const passwordResetSchema = z.object({
  workEmail: emailSchema,
  code: z.string().min(4).max(10),
  password: passwordSchema,
});
export type PasswordForgot = z.infer<typeof passwordForgotSchema>;
export type PasswordReset = z.infer<typeof passwordResetSchema>;

// ── Session / me ─────────────────────────────────────────────────────────────
export const meResponseSchema = z.object({
  userId: z.guid(),
  kind: z.enum(['STUDENT', 'STAFF']),
  displayName: z.string().nullable(),
  locale: localeSchema,
  roleKeys: z.array(z.string()),
  permissionCodes: z.array(z.string()),
  assurance: z.enum(['AAL1', 'AAL2']),
  homeRoute: z.string(),
  orgId: z.string().nullable(),
  /** The institute's display name, set whenever orgId is — lets a student
   *  page say "From <institute>" without its own round trip (RV-03's Home). */
  orgName: z.string().nullable(),
  /** Only meaningful when orgId is set (STAFF with an institution) — null
   *  for platform-level staff (Super Admin, Content Admin) and students. */
  orgSubscriptionActive: z.boolean().nullable(),
  /** Days left in an active free trial, only set when 7 or fewer remain —
   *  drives the Shell's "trial ending soon" banner. Null otherwise (no
   *  subscription, a paid plan, an expired/canceled one, or >7 days left). */
  orgTrialDaysLeft: z.number().int().nullable(),
  /** True once a free trial has actually lapsed (subscription status
   *  EXPIRED) and hasn't since been converted to a paid plan or re-opened —
   *  drives the Shell's persistent "trial expired" banner, distinct from
   *  orgTrialDaysLeft's countdown (which stops applying the moment the
   *  trial actually ends, leaving nothing visible in the Shell otherwise). */
  orgTrialExpired: z.boolean(),
  /** True when the institution's own Organization.status is SUSPENDED —
   *  distinct from orgSubscriptionActive (billing) and orgTrialExpired
   *  (trial lapse). Every other route is blocked for this member while
   *  true (see AccessGuard); /auth/me itself stays reachable via
   *  @AllowSuspendedOrg specifically so the Shell can explain why.
   *  A student keeps their own learning when `suspended_student_access` is
   *  on; orgId is then null, as for a student with no institute. */
  orgSuspended: z.boolean(),
  /** True for a verified-minor student (StudentProfile.isMinor); always
   *  false for STAFF. Drives client-side ad/analytics-pixel suppression —
   *  see MetaPixel.tsx — so a page that needs that decision doesn't have to
   *  make its own extra round-trip to get it. */
  isMinor: z.boolean(),
  /** True when this student must get a parent's consent before using the
   *  tutor. Optional: the website is deployed before the API. */
  parentConsentNeeded: z.boolean().optional(),
  /** True for a student who hasn't given a date of birth, while `simple_start`
   *  is on. Not known to be an adult, so no ads or behaviour tracking. */
  ageUnknown: z.boolean().optional(),
  /** Features switched off for this person. Listed as "off" rather than "on"
   *  so a client that has never heard of a key keeps showing the feature. */
  pausedFeatures: z.array(z.string()),
  /** What studentMenu() says for this student, for the app, which can't call
   *  it. Students only. */
  studentMenu: z.object({ tests: z.boolean(), myBatch: z.boolean() }).optional(),
  /** RV-09: this student's menu items under the age-group grid, for the app,
   *  which can't compute studentAgeGroup()/studentMenuVisibleKeys() itself.
   *  Undefined while `student_menu_groups` is off, or for STAFF — every item
   *  shows, same as before RV-09. An old Android build that has never heard
   *  of this field keeps showing its own full menu regardless. */
  studentMenuVisibleKeys: z.array(z.string()).optional(),
  /** Every switch this API version has. The websites are deployed first, and
   *  use it to keep a feature hidden until the API can serve it. */
  knownFeatures: z.array(z.string()).optional(),
  /** Free days and plan of a student without an institute. */
  planAccess: z.custom<PlanAccessView | null>().optional(),
  /** What a parent who agreed can see, so the child is told (OL-08). */
  parentSees: z.enum(['PROGRESS', 'CHATS']).optional(),
  /** Set while a new student waits for approval, or was rejected. Null for
   *  everyone who can use RajyaRank. Optional: the website is deployed before
   *  the API. */
  approval: z.custom<MyApproval | null>().optional(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const updateLocaleSchema = z.object({ locale: localeSchema });

// ── Profile (self-service) ───────────────────────────────────────────────────
export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  fullName: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().max(120).optional(),
});
export type UpdateProfile = z.infer<typeof updateProfileSchema>;

export const updatePhoneSchema = z.object({ phone: phoneSchema });
export type UpdatePhone = z.infer<typeof updatePhoneSchema>;

/** Institution's active subscription plan + its benefits — populated for
 *  STAFF (Academic Head) profiles only, never for students. */
export interface ProfileInstitutionPlan {
  code: string;
  nameHi: string;
  nameEn: string;
  status: string;
  billingCycle: string;
  currentPeriodEnd: string | null;
  maxActiveStudents: number;
  maxStaffSeats: number;
  storageGb: number;
  internalFeeBps: number;
  externalFeeBps: number;
}

export interface ProfileResponse {
  kind: 'STUDENT' | 'STAFF';
  displayName: string | null;
  email: string | null;
  phone: string | null;
  fullName: string | null;
  title: string | null;
  /** The institution the user belongs to, when enrolled/assigned to one.
   *  accessCode is the same non-secret redemption code the institute hands
   *  out to prospective students — safe to show back to an existing member.
   *  headPhone is the Academic Head's own contact number (Student Help &
   *  Support's "Call support" card) — null if the org has no Head assigned
   *  yet, never populated for a STAFF profile (a Head doesn't need their
   *  own number surfaced back to themselves). */
  institution: { id: string; name: string; accessCode: string | null; headPhone: string | null; plan: ProfileInstitutionPlan | null } | null;
  /** Whether this account has a password set (email+password login/signup, or staff). */
  hasPassword: boolean;
  /** Whether TOTP MFA is enabled — STAFF only, always false for students. */
  mfaEnabled: boolean;
}

export const staffLoginResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('AUTHENTICATED'), homeRoute: z.string() }),
  z.object({ status: z.literal('MFA_REQUIRED'), mfaToken: z.string() }),
  /** Staff MFA is mandatory — a login for an account that hasn't enrolled yet
   *  stops here instead of completing, with everything the client needs to
   *  render a QR code (secret + otpauthUrl) right on the login screen. The
   *  same mfaToken is then submitted to /auth/staff/mfa/setup/confirm along
   *  with the first code from the app to finish enrollment and the login. */
  z.object({ status: z.literal('MFA_SETUP_REQUIRED'), mfaToken: z.string(), secret: z.string(), otpauthUrl: z.string() }),
]);
export type StaffLoginResult = z.infer<typeof staffLoginResultSchema>;

export const sessionSummarySchema = z.object({
  id: z.guid(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
  current: z.boolean(),
});
export type SessionSummary = z.infer<typeof sessionSummarySchema>;
