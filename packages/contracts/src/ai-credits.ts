import { z } from 'zod';

/** Institute AI-credits ledger (Phase 11) — the Inst-AI-Credits admin page.
 *  Balance and usage come from AiCreditTransaction, an append-only log, not
 *  a separately maintained counter — see AiCreditsService. */
export interface AiCreditsBalanceView {
  balance: number;
  autoTopUpEnabled: boolean;
  assistantPaused: boolean;
}

export interface AiCreditsUsageView {
  balance: number;
  byAction: { action: string; amount: number }[];
  byBatch: { batchId: string; amount: number }[];
}

export const setAutoTopUpSchema = z.object({
  enabled: z.boolean(),
  packProductId: z.string().uuid().nullable(),
});
export type SetAutoTopUp = z.infer<typeof setAutoTopUpSchema>;

export const setAssistantPausedSchema = z.object({
  paused: z.boolean(),
});
export type SetAssistantPaused = z.infer<typeof setAssistantPausedSchema>;
