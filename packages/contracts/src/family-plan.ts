import { z } from 'zod';
import { parentProgressCodeSchema, parentProgressOpenSchema, requestParentConsentSchema } from './parent-consent';

// ── The Family plan: one payment, several children (SS-03) ─────────────

/** How long a code for a child, and a child's request, stay open. */
export const FAMILY_CODE_DAYS = 7;
/** A removed child's place can be filled again only after this long. */
export const FAMILY_PLACE_DAYS = 30;

/** Codes leave out letters and digits that look alike. */
export const FAMILY_CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const FAMILY_CODE_LENGTH = 8;
/** Typed in any case, with or without the dash. */
export const familyCodeSchema = z.string().max(40).transform((s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')).pipe(z.string().length(FAMILY_CODE_LENGTH));
export const joinFamilySchema = z.object({ code: familyCodeSchema });
export type JoinFamily = z.infer<typeof joinFamilySchema>;
export const askToJoinFamilySchema = z.object({ parentEmail: requestParentConsentSchema.shape.parentEmail });
export type AskToJoinFamily = z.infer<typeof askToJoinFamilySchema>;

/** What a child is told before they join. */
export interface FamilyJoinPreview {
  /** Set when the family's plan is paid for but hasn't begun. */
  startsAt: string | null;
  /** The day everyone's plan ends. */
  endsAt: string;
  /** Their own paid plan runs first, until this day. */
  ownPlanUntil: string | null;
  /** Their own autopay is turned off, so nobody pays twice. */
  stopsAutopay: boolean;
}

/** What a child sees on the "Join a family" page. */
export interface FamilyChildView {
  inFamily: boolean;
  /** Asked, not answered yet. */
  request: { sentTo: string; expiresAt: string } | null;
}

// The parent has no account: an emailed code opens the page for half an hour.
export const familyCodeRequestSchema = parentProgressCodeSchema;
export type FamilyCodeRequest = z.infer<typeof familyCodeRequestSchema>;
export const familyOpenSchema = parentProgressOpenSchema.extend({ locale: z.enum(['hi', 'en']) });
export type FamilyOpen = z.infer<typeof familyOpenSchema>;
const session = z.string().min(20).max(200);
const id = z.string().min(1).max(80);
export const familyViewSchema = z.object({ session });
export const familyActionSchema = z.object({ session, familyId: id });
export type FamilyAction = z.infer<typeof familyActionSchema>;
export const familyRemoveSchema = z.object({ session, familyId: id, memberId: id });
export type FamilyRemove = z.infer<typeof familyRemoveSchema>;
export const familyApproveSchema = z.object({ session, familyId: id, requestId: id });
export type FamilyApprove = z.infer<typeof familyApproveSchema>;
export const familyDeclineSchema = z.object({ session, requestId: id });
export type FamilyDecline = z.infer<typeof familyDeclineSchema>;

export interface FamilyMemberView {
  memberId: string;
  firstName: string | null;
  /** The plan was bought for this child, so they can't be taken off it. */
  first: boolean;
  /** Their own paid plan runs first, until this day. */
  ownPlanUntil: string | null;
  /** Under 18 with no parent consent yet, which is a separate step. */
  needsConsent: boolean;
  /** This email gave consent for this child, so their progress page opens. */
  progress: boolean;
}
export interface FamilyView {
  id: string;
  planNameHi: string;
  planNameEn: string;
  /** WAITING: paid for, and starts when the first child's own plan ends. */
  state: 'WAITING' | 'ACTIVE' | 'GRACE' | 'ENDED';
  startsAt: string | null;
  endsAt: string | null;
  autopay: boolean;
  max: number;
  placesLeft: number;
  /** A removed child's place opens again on this day. */
  nextPlaceAt: string | null;
  children: FamilyMemberView[];
  /** A code that is still waiting to be used. Its letters are shown only once. */
  codeUntil: string | null;
  /** LINK: this parent can pay here. ACCOUNT: from the student's own account.
   *  Null while the plan isn't sold. */
  renew: 'LINK' | 'ACCOUNT' | null;
  /** What each child gets a day. Null = no limit. */
  questionsPerChild: number | null;
}
export interface FamilyPageView {
  families: FamilyView[];
  requests: { id: string; firstName: string | null; askedAt: string }[];
}
export interface FamilyOpened extends FamilyPageView { session: string }
export interface FamilyNewCode { code: string; expiresAt: string }
