/**
 * AU-05's by-hand quality eval for the paper reader (PaperReaderService) —
 * the only genuinely new model behaviour this task adds (the marking
 * fallback reuses AU-02's already-evaluated AnswerCheckService unchanged,
 * see the PR description).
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
 *     npx ts-node -r tsconfig-paths/register test/ai-eval/paper-reader.eval.ts
 *
 * Builds PaperReaderService with a real Anthropic client and everything
 * else faked (same pattern as ai-test-maker.eval.ts's buildService()): a
 * fake MediaAsset row and S3Service.read() return the fixture file's own
 * bytes, and AgentService.runStudentTurn is faked to call straight through
 * to the real model, skipping billing/consent (not what this eval tests) —
 * so this exercises the real prompt, schema and parsing on a real file.
 *
 * fixtures/papers/manifest.json lists what to check each fixture against:
 * `{ file, mimeType, expectedQuestionCount, expectedAnswerKey? }`, `file`
 * relative to fixtures/papers/. **It ships empty.** Unlike AU-02's eval
 * (computed, spot-checked fixtures), a believable previous-year exam paper
 * can't be fabricated the same way — it needs a handful of real PDFs or
 * photos of real papers with a known, correct question count and, where
 * one is printed, a known answer key. None were available in this
 * environment when AU-05 was built; this is flagged in the PR rather than
 * skipped silently or faked with invented "papers". Add real fixture files
 * under fixtures/papers/ and list them in the manifest to make this eval
 * exercise something real, then run it before AU-05 reaches real students
 * at any meaningful scale.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { loadApiEnv } from '@rajyarank/config/env';
import type { Principal } from '@rajyarank/auth';
import type { StudentPaperReadResult } from '@rajyarank/contracts';
import { PaperReaderService } from '../../src/agent/paper-reader.service';
import { createClaudeClient, costUsd } from '../../src/agent/claude-client';
import type { AgentService } from '../../src/agent/agent.service';
import manifest from './fixtures/papers/manifest.json';

interface Fixture {
  file: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  expectedQuestionCount: number;
  expectedAnswerKey?: Record<string, string>;
}

function principal(): Principal {
  return { userId: 'eval-student', kind: 'STUDENT', status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

function buildService(env: ReturnType<typeof loadApiEnv>, client: Anthropic, totalCost: { usd: number }, fixture: Fixture) {
  const bytes = readFileSync(path.join(__dirname, 'fixtures/papers', fixture.file));
  const prisma = {
    mediaAsset: { findUnique: async () => ({ id: 'eval-asset', ownerUserId: 'eval-student', status: 'READY', mimeType: fixture.mimeType, storageKey: 'eval', sizeBytes: bytes.length }) },
    user: { findUnique: async () => ({ locale: 'en' }) },
  };
  const features = { assertOn: async () => {} };
  const s3 = { read: async () => bytes };
  const ops = {
    recordUsage: async (usage: { input_tokens: number; output_tokens: number } | undefined, model: string) => {
      if (usage) totalCost.usd += costUsd(model, usage);
    },
  };
  // Real model call, straight through — billing/consent/plan checks are
  // AgentService's own concern, already covered by paper-reader.service.spec.ts
  // and student-papers.int-spec.ts, not what this eval is for.
  const agent = { runStudentTurn: async (_p: Principal, work: (c: Anthropic) => Promise<StudentPaperReadResult>) => work(client) };
  return new PaperReaderService(env as never, prisma as never, features as never, s3 as never, agent as unknown as AgentService, ops as never, {} as never);
}

/** Loose: a real scan can lose or merge a question the prompt still mostly
 *  got right — this isn't AU-02's "every single one must be exactly right"
 *  bar, since nothing here is graded pass/fail against a student. */
const COUNT_TOLERANCE = 1;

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
  const fixtures = manifest as Fixture[];
  if (!fixtures.length) {
    console.log('fixtures/papers/manifest.json is empty — no real previous-year-paper fixtures were available');
    console.log('when AU-05 was built. See this file\'s own header comment. Nothing to run; exiting without failing.');
    return;
  }

  const client = createClaudeClient(env)!;
  const totalCost = { usd: 0 };
  let countOk = 0;
  let keyOk = 0;
  let keyChecked = 0;

  for (const fixture of fixtures) {
    const service = buildService(env, client, totalCost, fixture);
    const result = await service.read(principal(), 'eval-asset');
    const countDiff = Math.abs((result.questionCount ?? 0) - fixture.expectedQuestionCount);
    const countPass = countDiff <= COUNT_TOLERANCE;
    if (countPass) countOk += 1;
    console.log(`${fixture.file}: read ${result.questionCount ?? 0} questions (expected ${fixture.expectedQuestionCount}) — ${countPass ? 'PASS' : 'FAIL'}`);

    if (fixture.expectedAnswerKey) {
      keyChecked += 1;
      const got = Object.fromEntries(result.answerKeyText.split(',').map((s) => s.trim().split(':')).filter((p) => p.length === 2));
      const keyPass = Object.entries(fixture.expectedAnswerKey).every(([n, k]) => got[n] === k);
      if (keyPass) keyOk += 1;
      console.log(`${fixture.file}: answer key ${keyPass ? 'matched' : 'did not match'} (got "${result.answerKeyText}")`);
    }
  }

  console.log(`Question counts within ±${COUNT_TOLERANCE}: ${countOk}/${fixtures.length}`);
  if (keyChecked) console.log(`Answer keys matched: ${keyOk}/${keyChecked}`);
  console.log(`Total cost: $${totalCost.usd.toFixed(4)}`);

  const passed = countOk === fixtures.length && keyOk === keyChecked;
  console.log(passed ? 'PASS' : 'FAIL');
  if (!passed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
