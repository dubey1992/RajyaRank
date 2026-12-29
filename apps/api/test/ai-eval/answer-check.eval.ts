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
 * twice: once with every question's real answer (every one must come back
 * `ok: true`), and once with each one's answer key deliberately swapped for
 * a wrong option (at least 95% of those must come back `ok: false`). Prints
 * both pass rates and the total USD cost — paste that into the PR.
 *
 * fixtures/class10-maths.json currently holds a small, hand-verified
 * illustrative set, not the full 200 teacher-checked Class 10 Maths
 * questions AU-02's own spec calls for. Grow that file to 200 real,
 * teacher-checked questions before spending real staging money on a score
 * that is meant to be trusted.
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
  const ops: Pick<TutorOpsService, 'recordUsage' | 'recordAnswerCheckMiss'> = {
    recordUsage: async (usage, model) => {
      if (usage) totalCostUsd += costUsd(model, usage);
    },
    recordAnswerCheckMiss: async () => {},
  };
  const checker = new AnswerCheckService(env, ops as TutorOpsService);

  const data = fixtures as Fixture[];
  const correctResults = await checker.checkQuestions(data.map((f) => toCheckable(f, f.correctKey)));
  const correctPassed = correctResults.filter((r) => r.ok).length;

  const brokenResults = await checker.checkQuestions(data.map((f) => toCheckable(f, wrongKey(f))));
  const caught = brokenResults.filter((r) => !r.ok).length;
  const neededCaught = Math.ceil(data.length * 0.95);

  console.log(`Correct questions passed:  ${correctPassed}/${data.length} (need ${data.length}/${data.length})`);
  console.log(`Broken questions caught:   ${caught}/${data.length} (need >= ${neededCaught}/${data.length})`);
  console.log(`Total cost:                $${totalCostUsd.toFixed(4)}`);

  const passed = correctPassed === data.length && caught >= neededCaught;
  console.log(passed ? 'PASS' : 'FAIL');
  if (!passed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
