import { Inject, Injectable, Logger } from '@nestjs/common';
import type Anthropic from '@anthropic-ai/sdk';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import { z } from 'zod';
import { ENV } from '../config/config.module';
import { LONG_TIMEOUT_MS, createClaudeClient, describeClaudeError } from './claude-client';
import { modelFor } from './models';
import { TutorOpsService } from './tutor-ops.service';

/** One question as the student is about to see it, and the answer the tutor
 *  is about to show as right. */
export interface CheckableQuestion {
  text: string;
  correctAnswer: string;
}

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['results'],
  properties: {
    results: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' }, reason: { type: 'string' } } },
    },
  },
};
const resultSchema = z.object({ results: z.array(z.object({ ok: z.boolean(), reason: z.string().optional() })) });

/** One question's result: `checked` is false exactly when the model never
 *  actually evaluated it — the checker was unreachable or its reply couldn't
 *  be read — in which case `ok` defaults true (fail open) without meaning
 *  anything was confirmed (FX-03). */
export interface AnswerCheckResult { ok: boolean; checked: boolean }

/** Claude's code-execution tool would also re-run any arithmetic itself,
 *  rather than trust this pass's own working. apps/api's pinned SDK
 *  (@anthropic-ai/sdk 0.32.1) predates it — that tool shipped mid-2025 and
 *  needs a beta header and client surface this version doesn't have. Until
 *  the SDK is upgraded, arithmetic is re-derived by this same model pass
 *  instead, same as every other question here. */
const PROMPT = `You check practice questions before a student sees them, including maths and science ones with worked arithmetic.
For each one, solve it yourself from first principles — never trust the given answer — and for any calculation, work it out and check it a second way before deciding.
Mark "ok": true only when the given answer is the one right answer to the question as written. If the question has no single right answer, is unclear, or you aren't confident, mark it false and say why in "reason".
Reply with exactly one result for each question, in the same order they were given.`;

/** A live run of AU-02's by-hand eval (242 real questions, answer-check.eval.ts)
 *  found that a single call sent much past this many questions at once gets
 *  unreliable — the model sometimes returns the wrong number of results
 *  (even on a normal `stop_reason: end_turn`, not a token-budget truncation),
 *  which this service's own schema-length check then (correctly) treats as
 *  unusable and fails open on. At 100 questions — the real ceiling
 *  AiTestsService's `size` can reach — about a third of calls failed that
 *  way across two full eval runs; at 50, zero did across ten calls. Chunking
 *  here, rather than in each caller, means every caller is protected the
 *  same way without needing to know about this limit. */
const MAX_QUESTIONS_PER_CALL = 50;

/**
 * A second, stronger model pass before a practice or check question reaches
 * a student (OL-13 part 3) — it solves the question itself rather than
 * trusting the model that just wrote it. Used from TopicSessionService
 * (Practice/Check) and the create_practice_quiz tool: the two places the
 * tutor makes its own questions.
 */
@Injectable()
export class AnswerCheckService {
  private readonly logger = new Logger('AnswerCheck');
  private readonly client: Anthropic | null;

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly ops: TutorOpsService,
  ) {
    this.client = createClaudeClient(env);
  }

  /** One entry per question, in the same order given. Chunks internally
   *  (see MAX_QUESTIONS_PER_CALL) so a large batch is several reliable calls
   *  rather than one unreliable one; each chunk fails open independently. */
  async checkQuestions(questions: CheckableQuestion[], asker?: Pick<Principal, 'kind' | 'userId'>): Promise<AnswerCheckResult[]> {
    if (!questions.length) return [];
    if (questions.length <= MAX_QUESTIONS_PER_CALL) return this.checkBatch(questions, asker);
    const chunks: CheckableQuestion[][] = [];
    for (let i = 0; i < questions.length; i += MAX_QUESTIONS_PER_CALL) chunks.push(questions.slice(i, i + MAX_QUESTIONS_PER_CALL));
    const results = await Promise.all(chunks.map((chunk) => this.checkBatch(chunk, asker)));
    return results.flat();
  }

  /** One entry per question. Fails open — keeps every question, `checked:
   *  false` — when the checker itself can't be reached: a safety net that
   *  can't run must never be the reason a student sees nothing, but the
   *  caller (and, from there, the student) must be able to tell the two
   *  apart (FX-03). */
  private async checkBatch(questions: CheckableQuestion[], asker?: Pick<Principal, 'kind' | 'userId'>): Promise<AnswerCheckResult[]> {
    if (!this.client) {
      await this.ops.recordAnswerCheckMiss(questions.length);
      return questions.map(() => ({ ok: true, checked: false }));
    }
    const model = modelFor(this.env, 'answer_check');
    try {
      const res = await this.client.messages.create(
        {
          model,
          max_tokens: 4000,
          system: PROMPT,
          messages: [{ role: 'user', content: questions.map((q, i) => `${i + 1}. ${q.text}\nGiven answer: ${q.correctAnswer}`).join('\n\n') }],
          // Newer than this SDK version's types. The SDK sends it unchanged.
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
        } as Anthropic.MessageCreateParamsNonStreaming,
        { signal: AbortSignal.timeout(LONG_TIMEOUT_MS), timeout: LONG_TIMEOUT_MS },
      );
      await this.ops.recordUsage(res.usage, model, asker);
      const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').at(-1)?.text;
      const parsed = resultSchema.safeParse(JSON.parse(text ?? ''));
      if (!parsed.success || parsed.data.results.length !== questions.length) {
        this.logger.warn(`Answer check gave an unusable reply (stopped: ${res.stop_reason})`);
        await this.ops.recordAnswerCheckMiss(questions.length);
        return questions.map(() => ({ ok: true, checked: false }));
      }
      return parsed.data.results.map((r) => ({ ok: r.ok, checked: true }));
    } catch (err) {
      this.logger.warn(`Answer check did not run: ${describeClaudeError(err)}`);
      await this.ops.recordAnswerCheckMiss(questions.length);
      return questions.map(() => ({ ok: true, checked: false }));
    }
  }
}
