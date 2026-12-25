import Anthropic from '@anthropic-ai/sdk';
import { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from '@anthropic-ai/sdk/error';
import type { ApiEnv } from '@rajyarank/config/env';

/** The SDK waits 0.5, 1, then 2 seconds between tries, or as long as Claude
 *  asks. It retries timeouts, dropped connections, 408, 409, 429 and 5xx. */
export const CLAUDE_MAX_RETRIES = 3;
/** For one try. A 1,024-token answer normally takes a few seconds. */
export const CLAUDE_TIMEOUT_MS = 20_000;
/** For one try of a checked question or one that may read official sites. */
export const LONG_TIMEOUT_MS = 45_000;
/** For a whole turn, all tries and tool rounds together. Load balancers
 *  usually drop a request that is silent for 60 seconds. */
export const TURN_DEADLINE_MS = 50_000;

/** Null without a key: the API still starts, and the tutor says it is off. */
export function createClaudeClient(env: ApiEnv): Anthropic | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: CLAUDE_TIMEOUT_MS, maxRetries: CLAUDE_MAX_RETRIES });
}

/** busy: trying again soon can work. unavailable: it can't until someone fixes
 *  the key, the balance or the request. Null: not Claude's error. */
export function claudeFailure(err: unknown): 'busy' | 'unavailable' | null {
  if (!(err instanceof APIError)) return null;
  if (err instanceof APIConnectionError || err instanceof APIUserAbortError) return 'busy';
  const status = err.status ?? 500;
  return status === 408 || status === 409 || status === 429 || status >= 500 ? 'busy' : 'unavailable';
}

/** Short and safe to store or email: never the provider's own text. */
export function describeClaudeError(err: unknown): string {
  if (err instanceof APIConnectionTimeoutError || err instanceof APIUserAbortError) return 'timed out';
  if (err instanceof APIConnectionError) return 'could not connect';
  if (err instanceof APIError && err.status) return `error ${err.status}`;
  return 'unexpected error';
}

/** US dollars per million tokens, from Anthropic's price list on 25 Dec 2026.
 *  `long` applies to Haiku 5.5 prompts over 100,000 tokens. */
interface Price { in: number; out: number; long?: { in: number; out: number } }
const PRICES: Record<string, Price> = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5, long: { in: 0.5, out: 2.5 } },
  'claude-haiku-4-5': { in: 1, out: 5 },
  'claude-sonnet-5-6': { in: 2, out: 10 },
  'claude-opus-5-6': { in: 4, out: 20 },
};
/** A model not listed counts at a high price, so the guard stops early, not late. */
const UNKNOWN_PRICE: Price = { in: 10, out: 50 };

const SEARCH_USD = 0.01;

/** Searches made by Claude's web search tool. Newer than this SDK's types. */
export const searchesIn = (usage: object | undefined): number => (usage as { server_tool_use?: { web_search_requests?: number } | null } | undefined)?.server_tool_use?.web_search_requests ?? 0;

export function costUsd(model: string, usage: { input_tokens: number; output_tokens: number }): number {
  const price = PRICES[model] ?? UNKNOWN_PRICE;
  const rate = usage.input_tokens > 100_000 ? (price.long ?? price) : price;
  return (usage.input_tokens * rate.in + usage.output_tokens * rate.out) / 1_000_000 + searchesIn(usage) * SEARCH_USD;
}
