/**
 * AU-02's by-hand quality eval for the checker (AnswerCheckService).
 *
 * Never run in CI: this file's name matches neither jest testRegex
 * (`.spec.ts` nor `.int-spec.ts`), and it is gated behind AI_EVAL=1 on top
 * of that, because it calls the real model — on staging, never locally —
 * and spends real money.
 *
 * Run it the same way the API's own dev server is run, so
 * `@rajyarank/config/env` resolves to TypeScript source instead of hitting
 * the ESM/CJS mismatch ts-node/register hits otherwise:
 *
 *   TS_NODE_PROJECT=tsconfig.dev.json AI_EVAL=1 \
 *     ANTHROPIC_API_KEY=<staging key> \
 *     npx ts-node -r tsconfig-paths/register test/ai-eval/answer-check.eval.ts
 *
 * It loads fixtures/class10-maths.json and runs AnswerCheckService.checkQuestions()
 * twice per batch: once with every question's real answer (every one must
 * come back `ok: true`), and once with each one's answer key deliberately
 * swapped for a wrong option (at least 95% of those must come back `ok:
 * false`). Prints both pass rates and the total USD cost — paste that into
 * the PR.
 *
 * fixtures/class10-maths.json holds 242 questions across all 13 CBSE Class
 * 10 Maths topics (grown from an original small illustrative set, AU-02's
 * own spec called for ~200). Every answer was computed programmatically —
 * HCF/LCM, polynomial roots, discriminants, distances, trig values, areas,
 * volumes, probabilities — and spot-checked by hand, not sourced from a
 * teacher's own question bank, so treat this as a strong but not
 * authoritative stand-in for the "200 teacher-checked" set the spec asks
 * for; swap in real teacher-checked questions if that distinction matters
 * for a given run.
 *
 * EVAL_BATCH (default 100, overridable) is how many questions this script
 * sends to one checkQuestions() call at a time — 100 because that's
 * AiTestsService's own real ceiling (aiTestSizeSchema's max `size`), so this
 * mirrors one real "largest AI test" request. checkQuestions() itself
 * chunks further at 50 internally (see MAX_QUESTIONS_PER_CALL in
 * answer-check.service.ts) — a live run of this eval before that existed
 * found a single 100-question call failed open about a third of the time
 * (the model returning the wrong number of results, not a wrong answer),
 * while 50-question calls were reliable across ten calls. Running this eval
 * at EVAL_BATCH=100 is what actually proves that fix holds at the real
 * production size, rather than only at whatever size happens to dodge it.
 */
import { AnswerCheckService, type CheckableQuestion } from '../../src/agent/answer-check.service';
import { costUsd } from '../../src/agent/claude-client';
import { loadApiEnv } from '@rajyarank/config/env';
import type { TutorOpsService } from '../../src/agent/tutor-ops.service';
import fixtures from './fixtures/class10-maths.json';

interface FixtureOption { key: string; text: string }
interface Fixture { topic: string; text: string; options: FixtureOption[]; correctKey: string }

function toCheckable(f: Fixture, answerKey: string): CheckableQuestion {
  const opt = f.options.find((o) => o.key === answerKey);
  if (!opt) throw new Error(`fixture "${f.text}" has no option "${answerKey}"`);
  return {
    text: `${f.text}\nOptions: ${f.options.map((o) => `${o.key}) ${o.text}`).join('; ')}`,
    correctAnswer: opt.text,
  };
}

/** The first option that is not the real answer — a deliberately wrong key. */
function wrongKey(f: Fixture): string {
  const wrong = f.options.find((o) => o.key !== f.correctKey);
  if (!wrong) throw new Error(`fixture "${f.text}" has no wrong option to swap in`);
  return wrong.key;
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

  let totalCostUsd = 0;
  let misses = 0;
  const ops: Pick<TutorOpsService, 'recordUsage' | 'recordAnswerCheckMiss'> = {
    recordUsage: async (usage, model) => {
      if (usage) totalCostUsd += costUsd(model, usage);
    },
    recordAnswerCheckMiss: async (n) => { misses += n; },
  };
  const checker = new AnswerCheckService(env, ops as TutorOpsService);

  const data = fixtures as Fixture[];
  // checkQuestions makes exactly one model call per batch (no internal
  // chunking) — real callers never send more than aiTestSizeSchema's max
  // (100), so a fixture bigger than that must be chunked here too, or the
  // eval exercises a batch size production never actually sends.
  const BATCH = Number(process.env.EVAL_BATCH ?? 100);
  const chunks: Fixture[][] = [];
  for (let i = 0; i < data.length; i += BATCH) chunks.push(data.slice(i, i + BATCH));

  let correctPassed = 0;
  let caught = 0;
  for (const chunk of chunks) {
    const correctResults = await checker.checkQuestions(chunk.map((f) => toCheckable(f, f.correctKey)));
    correctPassed += correctResults.filter((r) => r.ok && r.checked).length;
    const brokenResults = await checker.checkQuestions(chunk.map((f) => toCheckable(f, wrongKey(f))));
    caught += brokenResults.filter((r) => !r.ok && r.checked).length;
  }
  const neededCaught = Math.ceil(data.length * 0.95);

  console.log(`Batches:                   ${chunks.length} of up to ${BATCH} questions each`);
  console.log(`Correct questions passed:  ${correctPassed}/${data.length} (need ${data.length}/${data.length})`);
  console.log(`Broken questions caught:   ${caught}/${data.length} (need >= ${neededCaught}/${data.length})`);
  console.log(`Checker misses (fail-open, not counted above as pass or catch): ${misses}`);
  console.log(`Total cost:                $${totalCostUsd.toFixed(4)}`);

  const passed = correctPassed === data.length && caught >= neededCaught;
  console.log(passed ? 'PASS' : 'FAIL');
  if (!passed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
