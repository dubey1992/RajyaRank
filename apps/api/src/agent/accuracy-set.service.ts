import { Inject, Injectable, Logger } from '@nestjs/common';
import type Anthropic from '@anthropic-ai/sdk';
import type { Principal } from '@rajyarank/auth';
import type { ApiEnv } from '@rajyarank/config/env';
import type { AccuracyRunResult, AccuracyRunView } from '@rajyarank/contracts';
import { AppError } from '../common/errors/app-error';
import { ENV } from '../config/config.module';
import { PrismaService } from '../prisma/prisma.service';
import { costUsd, createClaudeClient, describeClaudeError, LONG_TIMEOUT_MS } from './claude-client';
import { modelFor } from './models';
import { EXAM_FACT_CASES, MATHS_SCIENCE_CASES, SYLLABUS_DRAFT_CASES, type ExamFactCase, type MathsScienceCase, type SyllabusDraftCase } from './accuracy-set.fixtures';

/** A rough per-case estimate (not a bill): a short prompt and a short reply,
 *  priced at the strong model's own rate, the same way "Limits and cost" in
 *  docs/tutor-accuracy.md documents every other job. */
const ESTIMATED_TOKENS = { input_tokens: 300, output_tokens: 150 };

/** Answers one case with a single plain-text call, never structured output —
 *  this is a measurement harness, not production code, so it asks exactly
 *  what the fixture needs and nothing more. */
async function ask(client: Anthropic, model: string, prompt: string): Promise<{ text: string; usage: Anthropic.Usage }> {
  const res = await client.messages.create(
    { model, max_tokens: 500, messages: [{ role: 'user', content: prompt }] },
    { signal: AbortSignal.timeout(LONG_TIMEOUT_MS), timeout: LONG_TIMEOUT_MS },
  );
  const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n');
  return { text, usage: res.usage };
}

function normalize(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9.]/g, '');
}

function matchesAnswer(reply: string, expected: string): boolean {
  const a = Number(expected);
  if (Number.isFinite(a)) {
    const found = reply.match(/-?\d+(\.\d+)?/);
    if (found && Number(found[0]) === a) return true;
  }
  return normalize(reply).includes(normalize(expected));
}

function matchesKeywords(reply: string, keywords: string[]): boolean {
  const lower = reply.toLowerCase();
  const hits = keywords.filter((k) => lower.includes(k.toLowerCase())).length;
  return hits / keywords.length >= 0.6;
}

/** The AI accuracy test set (OL-13 part 7). `run(confirm)` never calls
 *  Claude unless `confirm` is true — without it, it only prices the run, so
 *  an automated test (which mocks the Claude client entirely) can exercise
 *  every code path here without ever spending real money, and a person must
 *  explicitly ask for a real run before one happens.
 *
 *  Doesn't add to the daily spending guard's count: a real run is rare,
 *  person-triggered, and already priced up front by its own estimate —
 *  unlike every other job in agent-quota.service.ts/tutor-ops.service.ts,
 *  which run on their own without anyone first seeing a cost. */
@Injectable()
export class AccuracySetService {
  private readonly logger = new Logger('AccuracySet');
  private readonly client: Anthropic | null;

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
  ) {
    this.client = createClaudeClient(env);
  }

  casesTotal(): number {
    return MATHS_SCIENCE_CASES.length + EXAM_FACT_CASES.length + SYLLABUS_DRAFT_CASES.length;
  }

  /** Not from a bill — see ESTIMATED_TOKENS. */
  estimateCostUsd(): number {
    const model = modelFor(this.env, 'accuracy_run');
    return this.casesTotal() * costUsd(model, ESTIMATED_TOKENS);
  }

  async latestRun(): Promise<AccuracyRunView | null> {
    const row = await this.prisma.agentAccuracyRun.findFirst({ orderBy: { runAt: 'desc' } });
    return row
      ? { runAt: row.runAt.toISOString(), casesRun: row.casesRun, mathsScienceScore: row.mathsScienceScore, examFactScore: row.examFactScore, syllabusDraftScore: row.syllabusDraftScore }
      : null;
  }

  /** `confirm: false` (the default) only prices the run. `confirm: true`
   *  actually calls Claude for every case and stores the result — only ever
   *  triggered by a person on the admin page, never by an automated test. */
  async run(actor: Principal, confirm: boolean): Promise<AccuracyRunResult> {
    const estimateUsd = this.estimateCostUsd();
    const casesTotal = this.casesTotal();
    if (!confirm) return { ran: false, estimateUsd, casesTotal, run: null };
    if (!this.client) throw AppError.conflict('No Claude API key is configured.');
    const model = modelFor(this.env, 'accuracy_run');

    const mathsScienceScore = await this.score(this.client, model, MATHS_SCIENCE_CASES, (c, text) => matchesAnswer(text, c.expectedAnswer));
    const examFactScore = await this.score(this.client, model, EXAM_FACT_CASES, (c, text) => matchesAnswer(text, c.expectedAnswer));
    const syllabusDraftScore = await this.score(this.client, model, SYLLABUS_DRAFT_CASES, (c, text) => matchesKeywords(text, c.expectedKeywords));

    const row = await this.prisma.agentAccuracyRun.create({
      data: { casesRun: casesTotal, mathsScienceScore, examFactScore, syllabusDraftScore, triggeredByUserId: actor.userId },
    });
    return {
      ran: true,
      estimateUsd,
      casesTotal,
      run: { runAt: row.runAt.toISOString(), casesRun: row.casesRun, mathsScienceScore, examFactScore, syllabusDraftScore },
    };
  }

  private async score<C extends MathsScienceCase | ExamFactCase | SyllabusDraftCase>(
    client: Anthropic,
    model: string,
    cases: C[],
    isCorrect: (c: C, text: string) => boolean,
  ): Promise<number> {
    let correct = 0;
    for (const c of cases) {
      try {
        const { text } = await ask(client, model, c.prompt);
        if (isCorrect(c, text)) correct++;
      } catch (err) {
        this.logger.warn(`Accuracy case ${c.id} did not answer: ${describeClaudeError(err)}`);
      }
    }
    return cases.length ? Math.round((correct / cases.length) * 100) : 100;
  }
}
