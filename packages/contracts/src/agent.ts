import { z } from 'zod';
import type { TutorCard } from './tutor-plan';

// ── AI agent chat (Phase 9) ──────────────────────────────────────────────
// Infra-only for now: one endpoint, a student-tutor tool and a
// staff-assistant tool. See the approved Phase 9-13 plan.

export const agentChatRequestSchema = z.object({
  chatId: z.guid().optional(),
  message: z.string().min(1).max(2000),
  /** The student marked the question "Check this" (OL-13). Ignored while the
   *  `tutor_check_this` switch is off. */
  check: z.boolean().optional(),
  /** Sent by a client that can show cards (OL-12). Without it the tutor isn't
   *  offered the tools that need one, so older apps work as before. */
  cards: z.boolean().optional(),
  /** A photo from POST /agent/photos to ask about (OL-04). */
  photoId: z.guid().optional(),
});
export type AgentChatRequest = z.infer<typeof agentChatRequestSchema>;

/** Photos sent to the tutor (OL-04). */
export const MAX_TUTOR_PHOTO_BYTES = 5 * 1024 * 1024;
export const TUTOR_PHOTO_DAYS = 30;
export const TUTOR_PHOTOS_PER_DAY = 40;
export interface TutorPhotoView {
  id: string;
  createdAt: string;
  /** Opens the photo for five minutes. */
  url: string;
}

// "This looks wrong" on every tutor answer (OL-13 part 6).
export const agentFeedbackRequestSchema = z.object({
  rating: z.enum(['UP', 'DOWN']),
  comment: z.string().max(1000).optional(),
});
export type AgentFeedbackRequest = z.infer<typeof agentFeedbackRequestSchema>;

/** The Super Admin's weekly review list. No student or chat identity in it —
 *  same as an AgentToolCall log, this is about the tutor's own answer, not
 *  who reported it. */
export interface AgentFeedbackReviewView {
  id: string;
  /** The tutor's own reply, so the reviewer can judge it without opening the chat. */
  messageText: string;
  rating: 'UP' | 'DOWN';
  comment: string | null;
  createdAt: string;
  status: 'OPEN' | 'REVIEWED';
  reviewedAt: string | null;
  /** Set once a fixed case has been added to the AI test set (part 7). */
  addedToTestSet: boolean;
}

export const reviewAgentFeedbackSchema = z.object({ addedToTestSet: z.boolean() });
export type ReviewAgentFeedback = z.infer<typeof reviewAgentFeedbackSchema>;

export interface AgentToolCallView {
  toolName: string;
  allowed: boolean;
  denyReason: string | null;
}

export interface AgentChatResponse {
  chatId: string;
  reply: string;
  messageId: string;
  toolCalls: AgentToolCallView[];
  /** Only when there is a card to show. */
  cards?: TutorCard[];
}

// AT-03 — shown on the session page and the account page so a student knows
// their current tutor cap and how much of it is left today. null (either
// field) means unlimited.
export interface TutorStatusView {
  dailyCap: number | null;
  usedToday: number;
  remainingToday: number | null;
  /** Why this student can't ask right now, or null (OL-06). Sent only while the
   *  `tutor_off_help` switch is on. */
  off?: TutorOffReason | null;
  /** Sent only while the `fair_limits` switch is on (OL-07). */
  limits?: TutorLimitsView;
}

export interface TutorAllowance { cap: number; left: number }

/** What the student has left, and when it comes back. */
export interface TutorLimitsView {
  /** When the daily numbers start again. */
  resetsAt: string;
  /** Questions the student's institute still pays for today, before their own
   *  plan is used. Null without an institute. */
  instituteLeft: number | null;
  /** Each is left out when it has no limit or isn't switched on. */
  photos?: TutorAllowance;
  lookups?: TutorAllowance;
  /** This month, not today. */
  syllabuses?: TutorAllowance;
  /** A plan with more questions is on sale. */
  morePlans: boolean;
  /** The student is under 18, so a parent pays for it. */
  parentPays: boolean;
}

/** GET /tutor-availability, for signed-out visitors: only whether the student
 *  tutor answers everyone today, never why not. */
export interface TutorAvailabilityView {
  live: boolean;
}

/** not_set_up: no API key. paused: the switch is off. resting: the daily
 *  spending guard was reached, until 6 AM Indian time. */
export type TutorOffReason = 'not_set_up' | 'paused' | 'resting';

/** The accuracy targets a run is measured against (OL-13 part 7). A change
 *  that brings a score below its target shouldn't go live — checked by eye
 *  against this panel for now, not a CI gate. */
export const ACCURACY_TARGETS = { mathsScience: 95, examFact: 100, syllabusDraft: 90 } as const;

/** One run of the AI accuracy test set (OL-13 part 7). Scores are 0 to 100.
 *  Null until the set has been run for the first time. */
export interface AccuracyRunView {
  runAt: string;
  casesRun: number;
  mathsScienceScore: number;
  examFactScore: number;
  syllabusDraftScore: number;
}

/** The Super Admin's "Tutor health" panel (OL-06). */
export interface TutorHealthView {
  tutorOn: boolean;
  keyPresent: boolean;
  guardOn: boolean;
  healthCheckOn: boolean;
  spentTodayUsd: number;
  dailyLimitUsd: number;
  lastCheck: { at: string; ok: boolean; error: string | null } | null;
  lastAccuracyRun: AccuracyRunView | null;
  /** Practice/check questions ever shown without the second-pass answer
   *  check actually running (checker down, or its reply unusable) — a
   *  broken checker fails open rather than block the student, so this is
   *  how it gets noticed (FX-03). */
  answerCheckMisses: number;
}

export const runAccuracySetSchema = z.object({ confirm: z.boolean().default(false) });
export type RunAccuracySet = z.infer<typeof runAccuracySetSchema>;

/** What POST /admin/tutor-health/accuracy-run returns. Without confirm it
 *  only prices the run; with confirm it also runs it and stores the result. */
export interface AccuracyRunResult {
  ran: boolean;
  estimateUsd: number;
  casesTotal: number;
  run: AccuracyRunView | null;
}

/** A site the tutor may read exam facts from (OL-13). */
export interface OfficialSiteView {
  id: string;
  domain: string;
  nameHi: string;
  nameEn: string;
  active: boolean;
}
export const MAX_OFFICIAL_SITES = 60;

export const addOfficialSiteSchema = z.object({
  // A pasted link is cut down to its domain. Claude rejects the whole request
  // over one bad entry, so only plain ASCII domain names get through.
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .transform((s) => s.replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, ''))
    .pipe(z.string().max(100).regex(/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, 'Enter a site address such as upsc.gov.in.')),
  nameHi: z.string().trim().min(2).max(120),
  nameEn: z.string().trim().min(2).max(120),
});
export type AddOfficialSite = z.infer<typeof addOfficialSiteSchema>;
export const updateOfficialSiteSchema = z.object({ active: z.boolean() });
export type UpdateOfficialSite = z.infer<typeof updateOfficialSiteSchema>;

export const updateTutorLimitSchema = z.object({ dailyLimitUsd: z.number().int().min(1).max(1000) });
export type UpdateTutorLimit = z.infer<typeof updateTutorLimitSchema>;
