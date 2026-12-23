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
}
