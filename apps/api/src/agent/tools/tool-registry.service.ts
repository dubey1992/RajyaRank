import { Injectable, Logger } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { AuthorizationService } from '../../authz/authorization.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ReadinessService } from '../../student/readiness.service';
import { StudyPlanService } from '../../student/study-plan.service';
import { PersonalQuizzesService } from '../../student/personal-quizzes.service';
import { AnalyticsService } from '../../analytics/analytics.service';
import { EntitlementService } from '../../payments/entitlement.service';
import { DoubtsService } from '../../doubts/doubts.service';
import { SupportService } from '../../support/support.service';
import { QuestionBankService } from '../../question-bank/question-bank.service';
import { StudentTestsService } from '../../student-tests/student-tests.service';
import { AppError } from '../../common/errors/app-error';
import type { CreateQuestion, CreateDoubt, CreateTicket, PersonalQuizQuestionInput } from '@rajyarank/contracts';

export type AgentChatKind = 'STUDENT_TUTOR' | 'STAFF_ASSISTANT';

export interface ToolSpec {
  name: string;
  description: string;
  /** Anthropic Messages API tool `input_schema` (JSON Schema). None of these
   *  take an id naming WHOSE data to act on — that always comes from the
   *  caller's own Principal, never from model-supplied input. A handful
   *  (get_test_attempt, draft_nudge) take an id naming WHICH of the
   *  caller's own already-visible records to act on; the underlying service
   *  still re-checks ownership/org-scope itself before returning anything
   *  (e.g. StudentTestsService.result scopes by studentId regardless of the
   *  attemptId given), so a wrong or someone-else's id can't leak data. */
  inputSchema: Record<string, unknown>;
  allowedFor: AgentChatKind[];
}

export interface ToolResult {
  allowed: boolean;
  denyReason?: string;
  result?: unknown;
}

const optionSchema = {
  type: 'object',
  properties: { key: { type: 'string' }, text: { type: 'string' } },
  required: ['key', 'text'],
};

const practiceQuestionSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'NUMERIC'] },
    text: { type: 'string' },
    options: { type: 'array', items: optionSchema },
    correctAnswer: {},
    explanation: { type: 'string' },
  },
  required: ['type', 'text', 'correctAnswer'],
};

/**
 * The fixed tool catalogue (Phase 9) — 13 tools from the approved AI-agent
 * plan. Every wrapper below (a) is gated by AuthorizationService.check or an
 * ownership check identical to the HTTP route it mirrors — the SAME policy
 * engine, no bespoke path — and (b) calls an existing service rather than a
 * new query, so each permission rule lives in exactly one place.
 *
 * Nothing here publishes content, messages another user, moves money, or
 * changes another user's data without that user's own action: the write
 * tools below either act on the CALLER's own data (send_to_teacher,
 * open_ticket, change_study_plan, create_practice_quiz — same self-service
 * ownership model as the matching HTTP route) or create a DRAFT a human
 * must still review/approve/publish (draft_questions, via
 * QuestionBankService.create, which always creates status DRAFT). Nothing
 * calls NotificationService or a content-publish path directly.
 */
@Injectable()
export class ToolRegistryService {
  private readonly logger = new Logger('AgentTools');

  constructor(
    private readonly authz: AuthorizationService,
    private readonly prisma: PrismaService,
    private readonly readiness: ReadinessService,
    private readonly studyPlan: StudyPlanService,
    private readonly personalQuizzes: PersonalQuizzesService,
    private readonly analytics: AnalyticsService,
    private readonly entitlements: EntitlementService,
    private readonly doubts: DoubtsService,
    private readonly support: SupportService,
    private readonly questionBank: QuestionBankService,
    private readonly studentTests: StudentTestsService,
  ) {}

  readonly specs: ToolSpec[] = [
    // ── Student-facing (STUDENT_TUTOR) ──────────────────────────────────
    {
      name: 'get_learner_profile',
      description: "Get the student's own onboarding profile: target exam, qualification, preferred subjects, daily study minutes. Call this to personalize an answer, never assume these facts.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'search_content',
      description: "Search RajyaRank's own published lessons for ones relevant to the student's question. Always cite the lesson a hint came from by name; never answer a syllabus question from general knowledge when a matching lesson exists.",
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'get_test_attempt',
      description: "Get the student's own mock-test attempt — subject-wise breakdown and (once results are released) per-question correctness. Omit attemptId for their most recent scored attempt. Use this before explaining a mock-test mistake; never guess what they got wrong.",
      inputSchema: { type: 'object', properties: { attemptId: { type: 'string' } }, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'get_readiness',
      description: "Get the student's own Exam Readiness score. Always call this before explaining whether a student is ready — never estimate readiness yourself.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'get_study_plan',
      description: "Get the student's own study plan for today/this week.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'change_study_plan',
      description: "Regenerate the student's study plan around their current weak topics. This changes a real plan — only call it after the student has explicitly said, in their own words in this conversation, that they want it regenerated. Never call it unprompted.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'create_practice_quiz',
      description: "Create a short practice quiz of your own questions for the student to attempt. This creates a real quiz in their account — only call it after the student has explicitly asked for practice questions in this conversation. 1-10 questions, grounded in what you've just been discussing, never copied from a real mock test.",
      inputSchema: {
        type: 'object',
        properties: { title: { type: 'string' }, questions: { type: 'array', items: practiceQuestionSchema, minItems: 1, maxItems: 10 } },
        required: ['title', 'questions'],
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'send_to_teacher',
      description: "Post the student's doubt to their own teacher's queue, when you can't resolve it yourself or the student asks for a human. This is the student's own action on their own account, same as them filing it themselves — it does not notify you of a reply, the student sees it in their own doubts list.",
      inputSchema: {
        type: 'object',
        properties: { bodyText: { type: 'string' }, lessonId: { type: 'string' }, subjectId: { type: 'string' } },
        required: ['bodyText'],
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'open_ticket',
      description: "Open a support ticket on the student's own account for an account/payment/access problem you can't resolve (never for an academic doubt — use send_to_teacher for that).",
      inputSchema: {
        type: 'object',
        properties: {
          category: { type: 'string', enum: ['LOGIN_OTP', 'PAYMENT', 'ACCESS_ENTITLEMENT', 'VIDEO_PDF', 'TEST', 'CONTENT_CORRECTION', 'REFUND', 'ACCOUNT', 'ACCOUNT_DELETION', 'OTHER'] },
          subject: { type: 'string' },
          bodyText: { type: 'string' },
        },
        required: ['category', 'subject', 'bodyText'],
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'get_order_status',
      description: "Get the student's own purchases/entitlements — what they have access to and until when.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },

    // ── Staff-facing (STAFF_ASSISTANT) ──────────────────────────────────
    {
      name: 'get_radar_alerts',
      description: "Get the Intervention Radar list for the caller's own institute. Use this before drafting a nudge or explaining why a student needs attention; never invent a reason.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STAFF_ASSISTANT'],
    },
    {
      name: 'draft_nudge',
      description: "Get one flagged student's own risk-signal facts (from the caller's own institute's radar), to ground a drafted nudge message in your reply. This tool does not send anything — you compose the draft text in your reply; the Head edits and sends it themselves.",
      inputSchema: { type: 'object', properties: { studentId: { type: 'string' } }, required: ['studentId'], additionalProperties: false },
      allowedFor: ['STAFF_ASSISTANT'],
    },
    {
      name: 'draft_questions',
      description: "Create a DRAFT question (with solution) in the review queue for a subject/topic. It does NOT publish — a reviewer must still approve it before any student sees it. Ground every question in the actual syllabus; never fabricate exam facts.",
      inputSchema: {
        type: 'object',
        properties: {
          subjectId: { type: 'string' },
          topicId: { type: 'string' },
          type: { type: 'string', enum: ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'NUMERIC', 'MATCH', 'PASSAGE', 'ASSERTION_REASON'] },
          textHi: { type: 'string' },
          textEn: { type: 'string' },
          options: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, hi: { type: 'string' }, en: { type: 'string' } } } },
          correctAnswer: {},
          explanationHi: { type: 'string' },
          explanationEn: { type: 'string' },
          difficulty: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'] },
        },
        required: ['subjectId', 'type', 'correctAnswer'],
        additionalProperties: false,
      },
      allowedFor: ['STAFF_ASSISTANT'],
    },
  ];

  specsFor(kind: AgentChatKind): ToolSpec[] {
    return this.specs.filter((s) => s.allowedFor.includes(kind));
  }

  private studentId(principal: Principal): string {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return principal.userId;
  }

  /** Never throws for a permission denial — that's a normal ToolResult the
   *  model is told about, so it can say "I can't see that" rather than the
   *  request crashing. */
  async execute(toolName: string, principal: Principal, chatKind: AgentChatKind, input: Record<string, unknown>): Promise<ToolResult> {
    const spec = this.specs.find((s) => s.name === toolName);
    if (!spec || !spec.allowedFor.includes(chatKind)) {
      return { allowed: false, denyReason: 'Tool not available in this chat.' };
    }

    try {
      switch (toolName) {
        case 'get_learner_profile': {
          const studentId = this.studentId(principal);
          const profile = await this.prisma.studentProfile.findUnique({
            where: { userId: studentId },
            select: { fullName: true, qualification: true, dailyStudyMinutes: true, targetDate: true, preferredSubjects: true, targetExamId: true, customExamName: true },
          });
          return { allowed: true, result: profile };
        }
        case 'search_content': {
          this.studentId(principal);
          const query = String(input.query ?? '').trim();
          if (query.length < 2) return { allowed: true, result: [] };
          const candidates = await this.prisma.lessonVersion.findMany({
            where: {
              status: 'PUBLISHED',
              OR: [
                { titleEn: { contains: query, mode: 'insensitive' } },
                { titleHi: { contains: query } },
                { summaryEn: { contains: query, mode: 'insensitive' } },
                { summaryHi: { contains: query } },
              ],
            },
            select: { titleEn: true, titleHi: true, summaryEn: true, lessonId: true, lesson: { select: { freePreview: true } } },
            take: 15,
          });
          const accessible: { title: string; summary: string | null; lessonId: string }[] = [];
          for (const c of candidates) {
            if (accessible.length >= 5) break;
            const ok = c.lesson.freePreview || (await this.entitlements.hasLessonAccess(principal.userId, c.lessonId));
            if (ok) accessible.push({ title: c.titleEn || c.titleHi, summary: c.summaryEn, lessonId: c.lessonId });
          }
          return { allowed: true, result: accessible };
        }
        case 'get_test_attempt': {
          const studentId = this.studentId(principal);
          let attemptId = typeof input.attemptId === 'string' ? input.attemptId : undefined;
          if (!attemptId) {
            const recent = await this.prisma.attempt.findFirst({
              where: { studentId, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED', 'EVALUATED'] } },
              orderBy: { submittedAt: 'desc' },
              select: { id: true },
            });
            if (!recent) return { allowed: true, result: null };
            attemptId = recent.id;
          }
          const result = await this.studentTests.result(principal, attemptId);
          return { allowed: true, result };
        }
        case 'get_readiness': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          return { allowed: true, result: await this.readiness.readiness(principal) };
        }
        case 'get_study_plan': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          return { allowed: true, result: await this.studyPlan.today(principal) };
        }
        case 'change_study_plan': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          return { allowed: true, result: await this.studyPlan.regenerate(principal) };
        }
        case 'create_practice_quiz': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          const title = String(input.title ?? 'Practice quiz').slice(0, 200);
          const quiz = await this.personalQuizzes.create(principal, { title });
          const questions = Array.isArray(input.questions) ? (input.questions as PersonalQuizQuestionInput[]) : [];
          for (const q of questions.slice(0, 10)) {
            await this.personalQuizzes.addQuestion(principal, quiz.id, q);
          }
          return { allowed: true, result: { quizId: quiz.id, questionsAdded: Math.min(questions.length, 10) } };
        }
        case 'send_to_teacher': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          const dto = input as unknown as CreateDoubt;
          const result = await this.doubts.create(principal, dto);
          return { allowed: true, result: { doubtId: (result as { id: string }).id } };
        }
        case 'open_ticket': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          const dto = input as unknown as CreateTicket;
          const result = await this.support.create(principal, dto);
          return { allowed: true, result: { ticketId: (result as { id: string }).id } };
        }
        case 'get_order_status': {
          const studentId = this.studentId(principal);
          return { allowed: true, result: await this.entitlements.listMine(studentId) };
        }
        case 'get_radar_alerts': {
          const decision = this.authz.check(principal, 'user.manage');
          if (!decision.allow) return { allowed: false, denyReason: decision.reason };
          return { allowed: true, result: await this.analytics.atRiskStudents(principal) };
        }
        case 'draft_nudge': {
          const decision = this.authz.check(principal, 'user.manage');
          if (!decision.allow) return { allowed: false, denyReason: decision.reason };
          const studentId = String(input.studentId ?? '');
          const all = await this.analytics.atRiskStudents(principal);
          const one = all.find((s) => s.studentId === studentId);
          if (!one) return { allowed: false, denyReason: 'That student is not on your own radar list.' };
          return { allowed: true, result: one };
        }
        case 'draft_questions': {
          const decision = this.authz.check(principal, 'question.create');
          if (!decision.allow) return { allowed: false, denyReason: decision.reason };
          const dto = { options: [], ...input } as unknown as CreateQuestion;
          if (!dto.textHi && !dto.textEn) return { allowed: false, denyReason: 'Provide the question text in Hindi or English.' };
          const created = await this.questionBank.create(principal, dto);
          return { allowed: true, result: { questionVersionId: (created as { id: string }).id, status: 'DRAFT' } };
        }
        default:
          return { allowed: false, denyReason: 'Unknown tool.' };
      }
    } catch (err) {
      // Several tools above pass model-authored input straight into an
      // existing service's dto shape without the controller's own zod
      // validation in front of it (the model, not a trusted client, filled
      // it in) — a malformed field must become a denial the model can
      // recover from in conversation, never an unhandled 500 for the whole
      // chat turn. AppError carries a safe, already-user-facing message;
      // anything else is logged with its real message but surfaced generically.
      if (err instanceof AppError) return { allowed: false, denyReason: err.message };
      this.logger.warn(`Tool ${toolName} failed: ${(err as Error).message}`);
      return { allowed: false, denyReason: 'That action could not be completed.' };
    }
  }
}
