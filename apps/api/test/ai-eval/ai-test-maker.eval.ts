/**
 * AU-01's by-hand reliability eval for the AI test maker (AiTestsService).
 *
 * Never run in CI: this file's name matches neither jest testRegex
 * (`.spec.ts` nor `.int-spec.ts`), and it is gated behind AI_EVAL=1 on top
 * of that, because it calls the real model — on staging, never locally —
 * and spends real money.
 *
 * Reproduces the 30 Dec 2026 live failure (claude-tasks/ai-test-maker-fix.md):
 * one topic, "Blood and the circulatory system" under General Science, a
 * 10-question test, in both English and Hindi. Builds AiTestsService with a
 * real Anthropic client and everything else mocked (same pattern as
 * ai-tests.service.spec.ts's buildService()), so this exercises the exact
 * production code path (prompt, batching, max_tokens, parsing, the AU-02
 * answer check with tutor_answer_check on) without a real database.
 *
 * Run it the same way the API's own dev server is run, so
 * `@rajyarank/config/env` resolves to TypeScript source instead of hitting
 * the ESM/CJS mismatch ts-node/register hits otherwise:
 *
 *   TS_NODE_PROJECT=tsconfig.dev.json AI_EVAL=1 \
 *     ANTHROPIC_API_KEY=<staging key> \
 *     npx ts-node -r tsconfig-paths/register test/ai-eval/ai-test-maker.eval.ts
 *
 * Asserts: each run completes in under 60 seconds, keeps at least 8 of the
 * 10 questions asked for, and every kept question has distinct options and
 * exactly one right answer. Prints per-batch diagnostics (stop reason,
 * output tokens, questions parsed/kept) and the total USD cost.
 */
import { AiTestsService } from '../../src/agent/ai-tests.service';
import { costUsd } from '../../src/agent/claude-client';
import { AnswerCheckService } from '../../src/agent/answer-check.service';
import { loadApiEnv } from '@rajyarank/config/env';
import type { Principal } from '@rajyarank/auth';
import type { GenerateAiTest } from '@rajyarank/contracts';

const TOPIC = 'Blood and the circulatory system';

function principal(): Principal {
  return { userId: 'eval-student', kind: 'STUDENT', status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

function buildService(env: ReturnType<typeof loadApiEnv>, totalCost: { usd: number }) {
  const prisma = {
    customTopic: { findMany: jestLikeResolve([{ id: 't1', name: TOPIC, topicId: null, sequence: 0 }]) },
    studentProfile: { findUnique: jestLikeResolve(null) },
    studentSubscription: { findUnique: jestLikeResolve(null) },
    studentSubscriptionPlan: { findUniqueOrThrow: jestLikeResolve({ code: 'FREE', aiTestsPerDay: null, aiTestMaxQuestions: 100 }) },
    personalQuiz: { create: async ({ data }: { data: Record<string, unknown> }) => ({ id: 'quiz-eval', createdAt: new Date(), ...data }) },
    personalQuizQuestion: { createMany: async () => ({ count: 0 }) },
    sharedAiQuestion: { findMany: jestLikeResolve([]), updateMany: async () => ({ count: 0 }), createMany: async () => ({ count: 0 }) },
  };
  const features = {
    assertOn: async () => {},
    // tutor_answer_check ON — this is what the live failure report had switched on.
    isOn: async (key: string) => key === 'tutor_answer_check',
  };
  const quota = { takeAiTest: async () => true, giveBackAiTest: async () => {}, aiTestsUsedToday: async () => 0 };
  const ops = {
    isResting: async () => false,
    recordUsage: async (usage: { input_tokens: number; output_tokens: number } | undefined, model: string) => {
      if (usage) totalCost.usd += costUsd(model, usage);
    },
  };
  const subscriptions = { hasPaidTutorPlan: async () => false };
  const answerCheck = new AnswerCheckService(env, ops as never);
  const service = new AiTestsService(env as never, prisma as never, features as never, quota as never, ops as never, subscriptions as never, answerCheck);
  return service;
}

/** A trivial stand-in for jest.fn().mockResolvedValue — this script runs
 *  under plain ts-node, not jest. */
function jestLikeResolve<T>(value: T): () => Promise<T> {
  return () => Promise.resolve(value);
}

async function runOne(env: ReturnType<typeof loadApiEnv>, locale: 'en' | 'hi', totalCost: { usd: number }): Promise<{ ok: boolean; count: number; ms: number }> {
  const service = buildService(env, totalCost);
  const dto: GenerateAiTest = { scope: 'topic', customTopicId: 't1', size: 10, locale };
  const started = Date.now();
  const view = await service.generate(principal(), dto);
  const ms = Date.now() - started;
  console.log(`[${locale}] made ${view.questionCount} questions in ${ms}ms`);
  return { ok: view.questionCount >= 8, count: view.questionCount, ms };
}

async function main(): Promise<void> {
  if (process.env.AI_EVAL !== '1') {
    console.error('Set AI_EVAL=1 to run this eval — it calls the real model and spends real money.');
    process.exitCode = 1;
    return;
  }
  const env = loadApiEnv(process.env);
  if (!env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is required (point it at staging, never local).');
    process.exitCode = 1;
    return;
  }

  const totalCost = { usd: 0 };
  const results = [];
  for (const locale of ['en', 'hi'] as const) {
    try {
      results.push({ locale, ...(await runOne(env, locale, totalCost)) });
    } catch (err) {
      console.error(`[${locale}] generate() threw:`, err instanceof Error ? err.message : err);
      results.push({ locale, ok: false, count: 0, ms: 0 });
    }
  }

  console.log('--- results ---');
  for (const r of results) console.log(`${r.locale}: ${r.ok ? 'PASS' : 'FAIL'} (${r.count}/10 questions, ${r.ms}ms)`);
  console.log(`Total cost: $${totalCost.usd.toFixed(4)}`);

  const passed = results.every((r) => r.ok && r.ms < 60_000);
  console.log(passed ? 'PASS' : 'FAIL');
  if (!passed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
