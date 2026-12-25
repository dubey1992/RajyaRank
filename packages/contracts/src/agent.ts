import { z } from 'zod';

// ── AI agent chat (Phase 9) ──────────────────────────────────────────────
// Infra-only for now: one endpoint, a student-tutor tool and a
// staff-assistant tool. See the approved Phase 9-13 plan.

export const agentChatRequestSchema = z.object({
  chatId: z.string().uuid().optional(),
  message: z.string().min(1).max(2000),
});
export type AgentChatRequest = z.infer<typeof agentChatRequestSchema>;

export const agentFeedbackRequestSchema = z.object({
  rating: z.enum(['UP', 'DOWN']),
  comment: z.string().max(1000).optional(),
});
export type AgentFeedbackRequest = z.infer<typeof agentFeedbackRequestSchema>;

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
}

/** GET /tutor-availability, for signed-out visitors: only whether the student
 *  tutor answers everyone today, never why not. */
export interface TutorAvailabilityView {
  live: boolean;
}

/** not_set_up: no API key. paused: the switch is off. resting: the daily
 *  spending guard was reached, until 6 AM Indian time. */
export type TutorOffReason = 'not_set_up' | 'paused' | 'resting';

/** The Super Admin's "Tutor health" panel (OL-06). */
export interface TutorHealthView {
  tutorOn: boolean;
  keyPresent: boolean;
  guardOn: boolean;
  healthCheckOn: boolean;
  spentTodayUsd: number;
  dailyLimitUsd: number;
  lastCheck: { at: string; ok: boolean; error: string | null } | null;
}

export const updateTutorLimitSchema = z.object({ dailyLimitUsd: z.number().int().min(1).max(1000) });
export type UpdateTutorLimit = z.infer<typeof updateTutorLimitSchema>;
