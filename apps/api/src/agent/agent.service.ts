import { Inject, Injectable, Logger } from '@nestjs/common';
import type Anthropic from '@anthropic-ai/sdk';
import type { Principal } from '@rajyarank/auth';
import { ENV } from '../config/config.module';
import type { ApiEnv } from '@rajyarank/config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { lacksParentConsent } from '../student/parent-consent.util';
import type { FeatureKey, TutorOffReason, TutorStatusView } from '@rajyarank/contracts';
import { ToolRegistryService } from './tools/tool-registry.service';
import { AgentQuotaService, DEFAULT_DAILY_STUDENT_MESSAGES } from './agent-quota.service';
import { StudentSubscriptionsService } from '../billing/student-subscriptions.service';
import { AiCreditsService } from '../billing/ai-credits.service';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { TutorOpsService } from './tutor-ops.service';
import { claudeFailure, createClaudeClient, describeClaudeError, TURN_DEADLINE_MS } from './claude-client';
import { redactForModel } from './redaction';
import { isCrisisMessage, CRISIS_RESPONSE_EN, CRISIS_RESPONSE_HI } from './self-harm.util';

const MAX_TOOL_ROUNDS = 4;

const STUDENT_MESSAGES = {
  busy: { hi: 'ट्यूटर अभी व्यस्त है। एक मिनट बाद फिर कोशिश करें।', en: 'The tutor is busy. Try again in a minute.' },
  unavailable: { hi: 'ट्यूटर अभी उपलब्ध नहीं है। थोड़ी देर बाद कोशिश करें।', en: 'The tutor isn’t available right now. Try again later.' },
  notSetUp: { hi: 'ट्यूटर अभी चालू नहीं हुआ है।', en: 'The tutor isn’t switched on yet.' },
  resting: { hi: 'ट्यूटर सुबह 6 बजे तक आराम कर रहा है।', en: 'The tutor is resting until 6 AM.' },
};

/** How a turn was paid for, so it can be undone if there is no answer. */
interface TurnCharge { creditTxId: string | null; giveBack: (() => Promise<void>) | null }

type InstituteFallbackReason = 'paused' | 'exhausted' | 'daily_limit';

/** The first lesson a topic search turned up, for the credit log's topic
 *  (CL-01). A syllabus call counts only when it was narrowed to a topic: the
 *  whole tree's first lesson says nothing about what was asked. */
function lessonFoundBy(toolName: string, input: Record<string, unknown>, result: unknown): string | null {
  if (toolName === 'search_content') return (result as { lessonId: string }[])[0]?.lessonId ?? null;
  if (toolName !== 'get_exam_syllabus' || typeof input.conceptQuery !== 'string' || !input.conceptQuery.trim()) return null;
  const concepts = (result as { concepts?: { lessons: { lessonId: string }[] }[] }).concepts ?? [];
  return concepts.flatMap((c) => c.lessons)[0]?.lessonId ?? null;
}

/** AT-02 — shown only once the turn is actually blocked after an institute
 *  fallback (not on every institute-paid turn, which would be noisy): names
 *  which institute-side limit was hit, so the student isn't left guessing
 *  why a plan they didn't choose stopped working today. */
function instituteFallbackBlockedMessage(reason: InstituteFallbackReason, hi: boolean): string {
  const institute = hi
    ? {
        paused: 'आपके संस्थान के लिए RajyaRank AI ट्यूटर अभी रोका हुआ है',
        exhausted: 'आपके संस्थान के एआई क्रेडिट खत्म हो गए हैं',
        daily_limit: 'आपने आज अपने संस्थान की सीमा तक प्रश्न पूछ लिए हैं',
      }[reason]
    : {
        paused: 'RajyaRank AI Tutor is currently paused for your institute',
        exhausted: "Your institute's AI credits are used up for now",
        daily_limit: "You've reached your institute's daily tutor limit for today",
      }[reason];
  return hi
    ? `${institute}, और आपके अपने प्लान के आज के प्रश्न भी खत्म हो गए हैं। कल फिर कोशिश करें।`
    : `${institute}, and you've also used today's questions on your own plan. Try again tomorrow.`;
}

const COMMON_RULES = `Ground every factual claim in a tool call — never estimate or invent a number.
Exam facts (dates, vacancies, cut-offs, fees) are not something you know — say you don't know and point to the official notice instead of guessing.
If a tool call is denied, say plainly that you can't see that, don't speculate about why.
Keep replies short and in the language the user wrote in (Hindi, English, or a Hindi-English mix).`;

const STUDENT_SYSTEM_PROMPT = `You are the RajyaRank study tutor, talking directly to a student. You teach with hints, you never just give the final answer outright — work the student toward it.
change_study_plan, create_practice_quiz, and save_eligibility_profile_field change the student's real account: only call them after the student has explicitly asked for that, in their own words, in this conversation.
For any syllabus or topic question, call get_exam_syllabus first — never list topics from memory — and when you use a lesson hint from it, name the lesson it came from.
For any exam date, fee, vacancy count or eligibility rule, call get_exam_notices and get your fact from there only — never from memory, even if get_exam_syllabus or search_content mentioned something related. If the notice doesn't have it, say plainly it isn't in the notice and link its sourceUrl instead of guessing. For "am I eligible", call check_eligibility; if a criterion comes back UNKNOWN, ask the student for that one fact and offer to save it, but only call save_eligibility_profile_field once they've clearly said yes.
Call get_my_batch early in a conversation; if it says the student is in a batch, start from the topic their most recent class covered when it's relevant to their question.
Call get_due_retests early too; if anything is due, offer a short re-test on those concepts in your own words, and only call create_practice_quiz once the student clearly agrees.
${COMMON_RULES}`;

const STAFF_SYSTEM_PROMPT = `You are the RajyaRank academic assistant, talking to an institute's staff member about their own students. You explain and draft — you never send a message, publish content, or contact a student yourself.
draft_nudge and draft_questions only gather facts and (for draft_questions) create an unpublished draft; the staff member decides whether to send or approve anything, in a separate action of their own.
${COMMON_RULES}`;

/** Added while a feature is paused, so the model says so instead of guessing
 *  an answer without the tool. */
const PAUSED_PROMPT: Record<'STUDENT_TUTOR' | 'STAFF_ASSISTANT', Partial<Record<FeatureKey, string>>> = {
  STUDENT_TUTOR: {
    tutor_eligibility: 'The eligibility check is paused right now. If asked "am I eligible", say it is paused and link the official notice; never judge eligibility yourself.',
  },
  STAFF_ASSISTANT: {
    ai_question_drafts: 'Drafting questions is paused right now. If asked to draft questions, say so; do not write questions in the chat instead.',
  },
};

/**
 * The agent's own chat loop (Phase 9) — Anthropic Messages API with
 * tool-use, run inline inside this request. Deliberately NOT Anthropic's
 * Managed Agents product: that's a hosted, billed-by-wall-clock-time
 * background-job primitive, a poor fit for a student waiting on a reply in
 * a chat box (see the approved plan's own reasoning).
 */
@Injectable()
export class AgentService {
  private readonly logger = new Logger('Agent');
  private readonly client: Anthropic | null;

  constructor(
    @Inject(ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly tools: ToolRegistryService,
    private readonly quota: AgentQuotaService,
    private readonly studentSubscriptions: StudentSubscriptionsService,
    private readonly aiCredits: AiCreditsService,
    private readonly features: FeatureFlagsService,
    private readonly ops: TutorOpsService,
  ) {
    // Degrades gracefully when unconfigured — same contract as
    // MetaConversionsApiService/FcmService: no key yet, no crash at boot.
    this.client = createClaudeClient(env);
  }

  isEnabled(): boolean {
    return this.client !== null;
  }

  /** AT-03 — the student's own personal-cap standing (self-learning plan,
   *  or a flat Plus/Pro cap, or the Free-tier default), for the session page
   *  and the account page. Deliberately independent of AT-02's institute
   *  credits: an institute-paid turn never touches this personal quota key,
   *  so this is what the student would fall back to if the institute's
   *  credits ran out today, not "how many turns are left right now". */
  async getTutorStatus(principal: Principal): Promise<TutorStatusView> {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    const planCap = await this.studentSubscriptions.getActiveDailyTutorCap(principal.userId);
    const dailyCap = planCap === undefined ? DEFAULT_DAILY_STUDENT_MESSAGES : planCap;
    const usedToday = await this.quota.usedToday(principal.userId);
    const remainingToday = dailyCap === null ? null : Math.max(0, dailyCap - usedToday);
    const off = (await this.features.isOn('tutor_off_help', principal)) ? await this.offReason(principal) : null;
    return { dailyCap, usedToday, remainingToday, off };
  }

  private async offReason(principal: Principal): Promise<TutorOffReason | null> {
    if (!(await this.features.isOn('student_tutor', principal))) return 'paused';
    if (!this.client) return 'not_set_up';
    if (!(await this.ops.isResting()) || (await this.studentSubscriptions.hasPaidTutorPlan(principal.userId))) return null;
    return (await this.instituteCanPay(principal)) ? null : 'resting';
  }

  private async instituteCanPay(principal: Principal): Promise<boolean> {
    if (!principal.orgId) return false;
    const { balance, assistantPaused, studentDailyTutorLimit } = await this.aiCredits.getBalance(principal.orgId);
    return !assistantPaused && balance > 0 && (await this.quota.orgUsedToday(principal.orgId, principal.userId)) < studentDailyTutorLimit;
  }

  private async wantsHindi(principal: Principal, message: string): Promise<boolean> {
    if (/[\u0900-\u097F]/.test(message)) return true;
    return (await this.prisma.user.findUnique({ where: { id: principal.userId }, select: { locale: true } }))?.locale === 'hi';
  }

  /** Turns a failed call to Claude into words a person can act on. */
  private async explainFailure(err: unknown, principal: Principal, message: string): Promise<unknown> {
    const failure = claudeFailure(err);
    if (!failure) return err;
    this.logger[failure === 'busy' ? 'warn' : 'error'](`Claude did not answer: ${describeClaudeError(err)}`);
    const code = failure === 'busy' ? 'TUTOR_BUSY' : 'TUTOR_OFF';
    if (principal.kind === 'STUDENT') return AppError.tutor(code, STUDENT_MESSAGES[failure][(await this.wantsHindi(principal, message)) ? 'hi' : 'en']);
    return AppError.tutor(code, failure === 'busy' ? 'The AI assistant is busy. Try again in a minute.' : 'The AI assistant isn’t available right now. Try again later.');
  }

  private async assertParentConsent(principal: Principal, message: string): Promise<void> {
    if (!(await this.features.isOn('tutor_parent_consent', principal))) return;
    if (!(await lacksParentConsent(this.prisma, principal.userId))) return;
    throw AppError.parentConsentRequired(await this.wantsHindi(principal, message));
  }

  async chat(principal: Principal, input: { chatId?: string; message: string }) {
    const kind = principal.kind === 'STUDENT' ? ('STUDENT_TUTOR' as const) : ('STAFF_ASSISTANT' as const);

    // Before anything is saved: without consent we don't store a child's
    // message. A message about self-harm skips this and gets the help reply.
    if (kind === 'STUDENT_TUTOR' && !isCrisisMessage(input.message)) await this.assertParentConsent(principal, input.message);

    const chat = input.chatId
      ? await this.prisma.agentChat.findFirst({ where: { id: input.chatId, userId: principal.userId } })
      : null;
    if (input.chatId && !chat) throw AppError.notFound('Chat not found.');
    const chatRow =
      chat ??
      (await this.prisma.agentChat.create({
        data: { userId: principal.userId, orgId: principal.orgId ?? null, kind },
      }));

    await this.prisma.agentChatMessage.create({ data: { chatId: chatRow.id, role: 'USER', bodyText: input.message } });

    // Self-harm handoff runs BEFORE the model ever sees the message, and
    // before every other early-return below (missing API key, test-time kill
    // switch, exhausted quota) — none of those business-logic gates may ever
    // suppress this safety net. A fixed response, no tool access, no
    // "let me help you study instead".
    if (kind === 'STUDENT_TUTOR' && isCrisisMessage(input.message)) {
      await this.audit.record({
        actorUserId: principal.userId,
        action: 'agent.self_harm_detected',
        targetType: 'AgentChat',
        targetId: chatRow.id,
        result: 'SUCCESS',
      });
      const hi = /[\u0900-\u097F]/.test(input.message);
      const reply = hi ? CRISIS_RESPONSE_HI : CRISIS_RESPONSE_EN;
      const saved = await this.prisma.agentChatMessage.create({ data: { chatId: chatRow.id, role: 'ASSISTANT', bodyText: reply } });
      return { chatId: chatRow.id, reply, messageId: saved.id, toolCalls: [] };
    }

    // After the self-harm reply above, which must work even while paused, and
    // before any credit or daily question is spent.
    if (kind === 'STUDENT_TUTOR') await this.features.assertOn('student_tutor', principal, /[\u0900-\u097F]/.test(input.message) || undefined);
    else await this.features.assertOn('staff_assistant', principal);
    const pausedFeatures = await this.features.pausedFor(principal);

    if (!this.client) {
      // The Android app translates the old English text by itself, so it stays
      // while the switch is off.
      if (kind !== 'STUDENT_TUTOR' || pausedFeatures.includes('tutor_off_help')) throw AppError.conflict('The AI assistant is not available yet.');
      throw AppError.tutor('TUTOR_OFF', STUDENT_MESSAGES.notSetUp[(await this.wantsHindi(principal, input.message)) ? 'hi' : 'en']);
    }

    // Institute AI-credits gate (Phase 11, extended by AT-02) — threaded
    // through both the STUDENT_TUTOR and STAFF_ASSISTANT branches below so
    // the tool-call loop can annotate (staff) or has already tagged at debit
    // time (student, AT-02) the same transaction either way.
    let charge: TurnCharge = { creditTxId: null, giveBack: null };
    if (kind === 'STUDENT_TUTOR') charge = await this.chargeStudent(principal, input.message, chatRow.id);

    // "Pause the AI coach" and an exhausted ledger both stop a staff turn
    // before the model is ever called, same pre-paid shape as the student
    // quota/credits check above. creditTxId is threaded through to the
    // tool-call loop below so the transaction can be annotated with the
    // real action/batchId once known (the create-pending-then-update-after
    // idiom AgentToolCall itself already uses a few lines away) — unlike the
    // student path above, which already knows its own batch at debit time.
    if (kind === 'STAFF_ASSISTANT' && principal.orgId) {
      const debited = await this.aiCredits.debitOneForTurn(principal.orgId, principal, chatRow.id);
      if (!debited.ok) {
        throw AppError.conflict(
          debited.reason === 'paused'
            ? 'The AI assistant is paused for your institute. Resume it from AI Credits in the admin portal.'
            : "Your institute's AI credits are used up for now. Top up from AI Credits in the admin portal.",
        );
      }
      charge.creditTxId = debited.transactionId;
    }

    const { client } = this;
    return this.settle(principal, input.message, charge, () => this.answer(client, principal, kind, chatRow.id, charge.creditTxId, pausedFeatures));
  }

  /** Takes payment for one student question: the institute's credit first, then
   *  the student's own daily questions. Throws when neither is left. A photo
   *  has no words to tell the language from, so it passes `photoHi`. */
  private async chargeStudent(principal: Principal, message: string, chatId: string | null, photoHi = false): Promise<TurnCharge> {
    const charge: TurnCharge = { creditTxId: null, giveBack: null };
    const askedAt = new Date();
    // Test-time kill switch — the same "live timed attempt" state the
    // test engine itself tracks (student-tests.service.ts's own check),
    // read here rather than duplicated as a parallel flag.
    const activeAttempt = await this.prisma.attempt.findFirst({
      where: { studentId: principal.userId, status: 'IN_PROGRESS', expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (activeAttempt) throw AppError.conflict(photoHi ? 'समय वाले टेस्ट के दौरान ट्यूटर बंद रहता है।' : 'The coach is off while a timed test is running.');

    // AT-02 — an institute student's turn is paid from their institute's
    // AI credits first, with the Academic Head's own per-student daily cap
    // checked ahead of the ledger balance (cheaper Redis check before a DB
    // write, and it must never let a paused/exhausted ledger block the
    // check itself). `institutePaid` only ever becomes true on an actual
    // successful debit — every other case falls straight through to the
    // student's own plan cap below, so a student never sees a personal cap
    // "used up" while their institute still has an allowance left.
    let institutePaid = false;
    let instituteFallbackReason: InstituteFallbackReason | null = null;
    const { orgId, userId } = principal;
    if (orgId) {
      const settings = await this.aiCredits.getStudentTutorSettings(orgId);
      if (settings.assistantPaused) {
        instituteFallbackReason = 'paused';
      } else {
        const underDailyLimit = await this.quota.consumeOrgStudentDaily(orgId, userId, settings.studentDailyLimit);
        if (!underDailyLimit) {
          instituteFallbackReason = 'daily_limit';
        } else {
          const debited = await this.aiCredits.debitOneForStudentTurn(orgId, userId, chatId);
          if (debited.ok) {
            institutePaid = true;
            charge.creditTxId = debited.transactionId;
            charge.giveBack = () => this.quota.giveBackOrgStudentDaily(orgId, userId, askedAt);
          } else {
            instituteFallbackReason = debited.reason;
          }
        }
      }
    }

    if (!institutePaid) {
      // Only Free students stop at the spending guard: a paid plan or an
      // institute credit has already paid for the answer.
      if ((await this.ops.isResting()) && !(await this.studentSubscriptions.hasPaidTutorPlan(userId))) {
        throw AppError.tutor('TUTOR_RESTING', STUDENT_MESSAGES.resting[(await this.wantsHindi(principal, message)) ? 'hi' : 'en']);
      }
      // Plan-aware cap (Phase 11) — undefined (no active plan) falls back to
      // quota.consume's own DEFAULT_DAILY_STUDENT_MESSAGES (today's Free-tier
      // cap); null (an active plan whose own cap is "unlimited") skips the
      // quota check entirely rather than being misread as "no plan".
      const planCap = await this.studentSubscriptions.getActiveDailyTutorCap(principal.userId);
      if (planCap !== null) {
        const allowed = planCap === undefined ? await this.quota.consume(principal.userId) : await this.quota.consume(principal.userId, planCap);
        if (!allowed) {
          const hi = photoHi || /[\u0900-\u097F]/.test(message);
          throw AppError.conflict(
            instituteFallbackReason
              ? instituteFallbackBlockedMessage(instituteFallbackReason, hi)
              : photoHi
                ? 'आज के ट्यूटर के सवाल पूरे हो गए। कल फिर कोशिश करें।'
                : "You've used today's tutor questions. The coach is resting until tomorrow.",
          );
        }
        charge.giveBack = () => this.quota.giveBack(userId, askedAt);
      }
    }
    return charge;
  }

  /** Runs the paid part. If it fails, gives back the credit (CL-01) and the
   *  daily question (OL-06), and explains why. */
  private async settle<T>(principal: Principal, message: string, charge: TurnCharge, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (charge.creditTxId) await this.aiCredits.refundFailedTurn(charge.creditTxId);
      await charge.giveBack?.().catch((e: Error) => this.logger.error(`Could not give a daily question back: ${e.message}`));
      throw await this.explainFailure(err, principal, message);
    }
  }

  /** One paid question outside the chat, such as reading a photo. It has the
   *  same rules, price and refunds as a chat message. */
  async runStudentTurn<T>(principal: Principal, work: (client: Anthropic) => Promise<T>): Promise<T> {
    await this.assertParentConsent(principal, '');
    await this.features.assertOn('student_tutor', principal);
    const { client } = this;
    const hi = await this.wantsHindi(principal, '');
    if (!client) throw AppError.tutor('TUTOR_OFF', STUDENT_MESSAGES.notSetUp[hi ? 'hi' : 'en']);
    const charge = await this.chargeStudent(principal, '', null, hi);
    return this.settle(principal, '', charge, () => work(client));
  }

  /** The paid part of a turn: ask the model, run its tools, save the reply. */
  private async answer(
    client: Anthropic,
    principal: Principal,
    kind: 'STUDENT_TUTOR' | 'STAFF_ASSISTANT',
    chatId: string,
    creditTxId: string | null,
    pausedFeatures: FeatureKey[],
  ) {
    const history = await this.prisma.agentChatMessage.findMany({
      where: { chatId },
      orderBy: { createdAt: 'asc' },
      take: 40,
    });

    // Resolved once per request, never from model input — see redaction.ts's
    // own comment on why this must come from the caller's own record.
    const isMinor =
      kind === 'STUDENT_TUTOR'
        ? ((await this.prisma.studentProfile.findUnique({ where: { userId: principal.userId }, select: { isMinor: true } }))?.isMinor ?? false)
        : false;

    const specs = this.tools.specsFor(kind, pausedFeatures);
    const system = [kind === 'STUDENT_TUTOR' ? STUDENT_SYSTEM_PROMPT : STAFF_SYSTEM_PROMPT, ...pausedFeatures.flatMap((k) => PAUSED_PROMPT[kind][k] ?? [])].join('\n');
    const anthropicTools: Anthropic.Tool[] = specs.map((s) => ({ name: s.name, description: s.description, input_schema: s.inputSchema as Anthropic.Tool.InputSchema }));

    let messages: Anthropic.MessageParam[] = history.map((m) => ({
      role: m.role === 'USER' ? 'user' : 'assistant',
      content: m.bodyText,
    }));

    const toolCallLog: { toolName: string; allowed: boolean; denyReason: string | null }[] = [];
    let finalText = '';
    let firstToolAction: string | null = null;
    let firstToolBatchId: string | null = null;
    let topicLessonId: string | null = null;

    const signal = AbortSignal.timeout(TURN_DEADLINE_MS);
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await client.messages.create({
        model: this.env.ANTHROPIC_AGENT_MODEL,
        max_tokens: 1024,
        system,
        messages,
        tools: anthropicTools.length ? anthropicTools : undefined,
      }, { signal });
      await this.ops.recordUsage(response.usage);

      const toolUseBlocks = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      const textBlocks = response.content.filter((b): b is Anthropic.TextBlock => b.type === 'text');
      finalText = textBlocks.map((b) => b.text).join('\n').trim();

      if (toolUseBlocks.length === 0) break;

      messages = [...messages, { role: 'assistant', content: response.content }];
      const toolResultBlocks: Anthropic.ToolResultBlockParam[] = [];

      for (const use of toolUseBlocks) {
        // Logged BEFORE the tool runs, with allowed/output filled in after —
        // so a crash mid-call still leaves an audit trail (see schema.prisma
        // comment on AgentToolCall).
        const pending = await this.prisma.agentToolCall.create({
          data: { chatId, toolName: use.name, inputJson: use.input as object, allowed: false },
        });
        const outcome = await this.tools.execute(use.name, principal, kind, (use.input ?? {}) as Record<string, unknown>);
        const redacted = outcome.allowed ? redactForModel(outcome.result, { isMinor }) : null;
        await this.prisma.agentToolCall.update({
          where: { id: pending.id },
          data: { allowed: outcome.allowed, denyReason: outcome.denyReason ?? null, outputJson: (redacted as object) ?? undefined },
        });
        toolCallLog.push({ toolName: use.name, allowed: outcome.allowed, denyReason: outcome.denyReason ?? null });
        if (creditTxId && outcome.allowed && !topicLessonId) {
          topicLessonId = lessonFoundBy(use.name, (use.input ?? {}) as Record<string, unknown>, outcome.result);
        }
        // Best-effort usage-by-batch attribution for the AI-credits ledger
        // (Phase 11) — draft_nudge is the one staff tool whose input names a
        // specific student, so it's the one case a batch is resolvable from;
        // every other tool leaves the transaction's batchId null. Never lets
        // a lookup failure affect the actual tool outcome above. STAFF_ASSISTANT
        // only — a STUDENT_TUTOR turn's transaction (AT-02) already has its
        // real action/batchId set at debit time and must never be overwritten
        // here with whichever tutor tool happens to run first.
        if (kind === 'STAFF_ASSISTANT' && creditTxId && !firstToolAction) {
          firstToolAction = use.name;
          if (use.name === 'draft_nudge' && outcome.allowed) {
            try {
              const studentId = (use.input as Record<string, unknown>)?.studentId;
              if (typeof studentId === 'string') {
                const membership = await this.prisma.batchMembership.findFirst({ where: { studentId, status: 'ACTIVE' }, select: { batchId: true } });
                firstToolBatchId = membership?.batchId ?? null;
              }
            } catch {
              // best-effort only — see comment above
            }
          }
        }

        toolResultBlocks.push({
          type: 'tool_result',
          tool_use_id: use.id,
          content: outcome.allowed ? JSON.stringify(redacted) : `Denied: ${outcome.denyReason ?? 'not allowed'}`,
          is_error: !outcome.allowed,
        });
      }

      messages = [...messages, { role: 'user', content: toolResultBlocks }];
    }

    const reply = finalText || "Sorry, I couldn't put together an answer just now — try asking again in a moment.";
    const saved = await this.prisma.agentChatMessage.create({ data: { chatId, role: 'ASSISTANT', bodyText: reply } });
    await this.prisma.agentChat.update({ where: { id: chatId }, data: { lastMessageAt: new Date() } });

    if (creditTxId) {
      // A student's action and batch were already set when the credit was taken.
      const topicId = topicLessonId ? await this.topicOf(topicLessonId) : null;
      await this.aiCredits.annotateTransaction(creditTxId, kind === 'STAFF_ASSISTANT' ? { action: firstToolAction, batchId: firstToolBatchId } : { topicId });
    }
    return { chatId, reply, messageId: saved.id, toolCalls: toolCallLog };
  }

  private async topicOf(lessonId: string): Promise<string | null> {
    const lesson = await this.prisma.lesson.findUnique({ where: { id: lessonId }, select: { topicId: true } }).catch(() => null);
    return lesson?.topicId ?? null;
  }
}
