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
import { StudentService } from '../../student/student.service';
import { AttendanceService } from '../../batches/attendance.service';
import { MistakeRetestService } from '../../student-tests/mistake-retest.service';
import { MAX_PLAN_DAYS, MAX_PLAN_MINUTES, MIN_PLAN_MINUTES, type FeatureKey, type TutorCard } from '@rajyarank/contracts';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { AppError } from '../../common/errors/app-error';
import { SyllabusDraftService } from '../syllabus-draft.service';
import { visibleLesson } from '../../common/suspended-org.util';
import { qualificationSchema, type CreateQuestion, type CreateDoubt, type CreateTicket, type PersonalQuizQuestionInput, type UpdateGoals } from '@rajyarank/contracts';
import { AnswerCheckService } from '../answer-check.service';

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
  /** Shown to the student under the reply (OL-12). */
  card?: TutorCard;
}

const optionSchema = {
  type: 'object',
  properties: { key: { type: 'string' }, text: { type: 'string' } },
  required: ['key', 'text'],
};

// Dropped before word-level matching in search_content/get_exam_syllabus —
// too common in either language to carry any signal on their own.
const SEARCH_STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'for', 'and', 'is', 'in', 'to', 'on', 'what', 'how', 'are',
  'ka', 'ki', 'ke', 'kya', 'hai', 'mein', 'ko', 'kaise', 'kyun', 'aur', 'se', 'hi', 'liye', 'wala',
]);

const MAX_SYLLABUS_CONCEPTS = 60;

/** Tools that belong to a feature with its own switch (UF-03). */
const TOOL_FEATURE: Record<string, FeatureKey | undefined> = {
  check_eligibility: 'tutor_eligibility',
  save_eligibility_profile_field: 'tutor_eligibility',
  draft_questions: 'ai_question_drafts',
  draft_syllabus: 'tutor_syllabus',
  set_goal: 'tutor_syllabus',
  build_study_plan: 'tutor_syllabus',
};

/** The right answer, in plain words, for the answer-check prompt (OL-13 part
 *  3) — mirrors answer-shape.ts's own per-type reading of correctAnswer. */
function answerText(q: PersonalQuizQuestionInput): string {
  const keys = Array.isArray(q.correctAnswer) ? q.correctAnswer.map(String) : typeof q.correctAnswer === 'string' ? [q.correctAnswer] : [];
  if (q.type === 'SINGLE_CHOICE' || q.type === 'MULTIPLE_CHOICE') {
    const texts = q.options.filter((o) => keys.includes(o.key)).map((o) => o.text);
    return texts.join(', ') || keys.join(', ');
  }
  if (q.type === 'TRUE_FALSE') return keys[0] ?? '';
  if (q.type === 'NUMERIC') {
    const a = q.correctAnswer as { value?: unknown; tolerance?: unknown };
    return typeof a?.value === 'number' ? `${a.value}${typeof a.tolerance === 'number' && a.tolerance ? ` ± ${a.tolerance}` : ''}` : '';
  }
  return '';
}

function dayFrom(text: string): Date | null {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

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
    private readonly studentService: StudentService,
    private readonly attendance: AttendanceService,
    private readonly mistakeRetests: MistakeRetestService,
    private readonly features: FeatureFlagsService,
    private readonly drafts: SyllabusDraftService,
    private readonly answerCheck: AnswerCheckService,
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
      description:
        "Post the student's doubt to be answered by a human — their own institute's teacher if they belong to one, a RajyaRank expert if they study independently — when you can't resolve it yourself or the student asks for a human. This is the student's own action on their own account, same as them filing it themselves — it does not notify you of a reply, the student sees it in their own doubts list. The result's respondedBy says which it actually is ('teacher' or 'rajyarank_expert') — always name that one when you tell the student who will answer, never assume from their orgId or anything else in this conversation.",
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
    {
      name: 'get_exam_syllabus',
      description:
        "Get the official concept/topic tree for an exam, with the student's own mastery per concept and up to 3 lessons they can open per concept. Call this FIRST for any syllabus or topic question — never list topics from memory. Omit both examQuery and examId to use the student's own target exam.",
      inputSchema: {
        type: 'object',
        properties: {
          examQuery: { type: 'string', description: "The exam name/code the student wrote, in their own words, e.g. 'BPSC TRE' or 'बिहार दरोगा'." },
          examId: { type: 'string', description: 'A specific exam id, if already known from an earlier candidate list.' },
          conceptQuery: { type: 'string', description: 'A topic name to narrow the syllabus to, e.g. "Reasoning".' },
        },
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'get_exam_notices',
      description:
        "Get RajyaRank's own checked official notices for an exam — application/exam dates, eligibility rules, and any fee/vacancy details staff wrote into the notice, each with a link to the official PDF and the date RajyaRank last checked it. Call this before stating ANY exam fact (a date, fee, vacancy count, or eligibility rule) — never from memory, even if get_exam_syllabus or search_content mentioned something related. A null field means that fact isn't in the notice — say so plainly and point to sourceUrl, never guess a value. Omit both examQuery and examId to use the student's own target exam.",
      inputSchema: {
        type: 'object',
        properties: {
          examQuery: { type: 'string', description: "The exam name/code the student wrote, in their own words, e.g. 'BPSC TRE' or 'बिहार दरोगा'." },
          examId: { type: 'string', description: 'A specific exam id, if already known from an earlier candidate list.' },
        },
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'check_eligibility',
      description:
        "Check whether the student you're talking to (never anyone else) is eligible for one specific official notice, using RajyaRank's own rule-based matcher against their own saved profile (age, qualification, reservation category) — this is never guessed or modeled, only matched against the human-entered notice rules. Call get_exam_notices first to find the notice's id. A criterion can come back 'UNKNOWN' when the student's profile is missing that fact — then ask them for it in your reply, and only call save_eligibility_profile_field if they explicitly agree to save it.",
      inputSchema: {
        type: 'object',
        properties: { noticeId: { type: 'string', description: "The official notice's id, from get_exam_notices." } },
        required: ['noticeId'],
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'save_eligibility_profile_field',
      description:
        "Save the student's own qualification and/or reservation category to their profile, to fill a gap check_eligibility reported as unknown. This changes a real profile field — only call it after the student has explicitly said, in their own words in this conversation, that they want it saved. Never call it unprompted. Date of birth (needed for the age check) isn't collected through this tool — if that's the missing fact, tell the student it isn't saved on their account yet.",
      inputSchema: {
        type: 'object',
        properties: {
          qualification: { type: 'string', enum: ['10TH', '12TH', 'GRADUATE', 'POSTGRADUATE', 'TECHNICAL'], description: "The student's highest qualification, matched to the closest of these from what they told you." },
          category: { type: 'string', description: "The student's self-reported reservation category (e.g. General/OBC/SC/ST/EWS)." },
        },
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'get_my_batch',
      description:
        "Get the student's own institute batch(es) — the next scheduled sessions, the last 3 class notes their teacher posted (topic covered, homework, attached file name), and their own attendance percentage and absence count over the last 14 days. Call this before answering a question about today's class, homework, or attendance — never guess. Returns { inBatch: false } for a student who isn't in any institute batch (e.g. an independent student); when they are in a batch, start from the topic their most recent class covered if it's relevant to their question.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'get_due_retests',
      description:
        "Get the student's own wrong answers now due for a re-test (the Mistake Coach schedules one 3 days and again 10 days after a wrong answer). Call this early in a conversation. If anything is due, offer a short re-test on those concepts in your own words — never create it yet. Only call create_practice_quiz, with up to 5 questions on these concepts, after the student clearly says yes; creating it also marks these re-tests done. An empty result means nothing is due right now.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'draft_syllabus',
      description:
        "Get the full syllabus of an exam or school class for the student to look through and save. Call it when they ask for a syllabus, or for a plan for an exam or class whose topics they haven't saved yet. It shows the institute's or RajyaRank's own syllabus when there is one, and otherwise writes a draft. The list appears in a card under your reply, sometimes after a minute, and the student ticks what to keep and saves it there: nothing is saved by calling this. Don't write the topics out yourself.",
      inputSchema: {
        type: 'object',
        properties: {
          exam: { type: 'string', description: "The exam or class by its usual short name and nothing else, e.g. 'SBI PO', 'UPSC Civil Services', 'Class 8 Science'. Never a person, school, place or date." },
          board: { type: 'string', description: "For a school class: the board, e.g. 'CBSE', 'ICSE', 'Bihar Board'. Leave out for an exam." },
          language: { type: 'string', enum: ['hi', 'en'], description: 'The language the student is writing in. Use en for a Hindi-English mix in Latin letters.' },
          fresh: { type: 'boolean', description: "true only when the student has seen RajyaRank's or their institute's own syllabus and asked for a different one." },
        },
        required: ['exam', 'language'],
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'set_goal',
      description:
        "Save the exam the student is working towards, beside their current class, which stays as it is. This changes their real profile: only call it after they have said, in their own words in this conversation, that this is their goal or asked you to set it. If the result names a previousGoal, tell them it was replaced.",
      inputSchema: {
        type: 'object',
        properties: {
          exam: { type: 'string', description: "The exam's usual short name, e.g. 'UPSC Civil Services'." },
          examDate: { type: 'string', description: 'YYYY-MM-DD, only if the student gave it or an official notice says it. Never a guess.' },
        },
        required: ['exam'],
        additionalProperties: false,
      },
      allowedFor: ['STUDENT_TUTOR'],
    },
    {
      name: 'build_study_plan',
      description:
        "Offer a study plan up to a date, made from the student's own saved topics, RajyaRank lessons they can open, a weekly test and revision. Call it when they ask for a plan. A card under your reply shows the plan with a button to use it: their current plan is only replaced if they press it. You can call it together with draft_syllabus; the plan fills in once they save the syllabus. If they didn't say how much time they have, use 120 minutes and tell them they can change it in the card. Give either months or until.",
      inputSchema: {
        type: 'object',
        properties: {
          months: { type: 'number', description: 'How long the plan runs, if the student said it as a length of time, e.g. 4.' },
          until: { type: 'string', description: 'YYYY-MM-DD, the last day, if the student gave a date.' },
          minutesPerDay: { type: 'integer', description: 'Minutes a day the student said they can study.' },
        },
        additionalProperties: false,
      },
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

  specsFor(kind: AgentChatKind, paused: readonly FeatureKey[] = []): ToolSpec[] {
    return this.specs.filter((s) => s.allowedFor.includes(kind) && !(TOOL_FEATURE[s.name] && paused.includes(TOOL_FEATURE[s.name]!)));
  }

  private studentId(principal: Principal): string {
    if (principal.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return principal.userId;
  }

  /** Drops a create_practice_quiz question the answer-check model can't
   *  confirm is right (OL-13 part 3). A no-op while the switch is off, or
   *  for an empty list, so today's behaviour is unchanged either way. */
  private async checkedQuestions(principal: Principal, questions: PersonalQuizQuestionInput[]): Promise<PersonalQuizQuestionInput[]> {
    if (!questions.length || !(await this.features.isOn('tutor_answer_check', principal))) return questions;
    const checkable = questions.map((q) => ({ text: q.options.length ? `${q.text}\nOptions: ${q.options.map((o) => `${o.key}) ${o.text}`).join('; ')}` : q.text, correctAnswer: answerText(q) }));
    const results = await this.answerCheck.checkQuestions(checkable, principal);
    return questions.filter((_, i) => results[i]!.ok !== false);
  }

  /** Word-by-word, case-insensitive exam match (code/nameEn/nameHi) — every
   *  query word must appear somewhere in the exam's own text, in any order,
   *  so "TRE BPSC" matches "BPSC Teacher Recruitment Examination (TRE)". */
  private async resolveExamCandidates(query: string) {
    const words = query.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
    if (!words.length) return [];
    const exams = await this.prisma.exam.findMany({
      select: { id: true, code: true, nameHi: true, nameEn: true, state: { select: { nameHi: true, nameEn: true } } },
    });
    return exams.filter((e) => {
      const haystack = `${e.code} ${e.nameEn} ${e.nameHi}`.toLowerCase();
      return words.every((w) => haystack.includes(w));
    });
  }

  /** Never throws for a permission denial — that's a normal ToolResult the
   *  model is told about, so it can say "I can't see that" rather than the
   *  request crashing. */
  async execute(toolName: string, principal: Principal, chatKind: AgentChatKind, input: Record<string, unknown>): Promise<ToolResult> {
    const spec = this.specs.find((s) => s.name === toolName);
    if (!spec || !spec.allowedFor.includes(chatKind)) {
      return { allowed: false, denyReason: 'Tool not available in this chat.' };
    }
    const feature = TOOL_FEATURE[toolName];
    if (feature && !(await this.features.isOn(feature, principal))) {
      return { allowed: false, denyReason: 'This feature is paused.' };
    }

    try {
      switch (toolName) {
        case 'get_learner_profile': {
          const studentId = this.studentId(principal);
          const profile = await this.prisma.studentProfile.findUnique({
            where: { userId: studentId },
            select: { fullName: true, qualification: true, dailyStudyMinutes: true, targetDate: true, preferredSubjects: true, targetExamId: true, customExamName: true, classLevel: true, board: true, collegeCourse: true },
          });
          return { allowed: true, result: profile };
        }
        case 'search_content': {
          this.studentId(principal);
          const query = String(input.query ?? '').trim();
          if (query.length < 2) return { allowed: true, result: [] };
          const words = query
            .split(/\s+/)
            .map((w) => w.trim())
            .filter((w) => w.length >= 2 && !SEARCH_STOP_WORDS.has(w.toLowerCase()));
          if (!words.length) return { allowed: true, result: [] };
          const candidates = await this.prisma.lessonVersion.findMany({
            where: {
              status: 'PUBLISHED',
              lesson: visibleLesson(principal),
              OR: words.flatMap((w) => [
                { titleEn: { contains: w, mode: 'insensitive' as const } },
                { titleHi: { contains: w } },
                { summaryEn: { contains: w, mode: 'insensitive' as const } },
                { summaryHi: { contains: w } },
              ]),
            },
            select: { titleEn: true, titleHi: true, summaryEn: true, summaryHi: true, lessonId: true, lesson: { select: { freePreview: true } } },
            take: 40,
          });
          const ranked = candidates
            .map((c) => {
              const haystack = `${c.titleEn} ${c.titleHi} ${c.summaryEn ?? ''} ${c.summaryHi ?? ''}`.toLowerCase();
              const score = words.filter((w) => haystack.includes(w.toLowerCase())).length;
              return { c, score };
            })
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score);
          const accessible: { title: string; summary: string | null; lessonId: string }[] = [];
          for (const { c } of ranked) {
            if (accessible.length >= 5) break;
            const ok = c.lesson.freePreview || (await this.entitlements.hasLessonAccess(principal.userId, c.lessonId));
            if (ok) accessible.push({ title: c.titleEn || c.titleHi, summary: c.summaryEn, lessonId: c.lessonId });
          }
          return { allowed: true, result: accessible };
        }
        case 'get_exam_syllabus': {
          const studentId = this.studentId(principal);
          const examQuery = typeof input.examQuery === 'string' ? input.examQuery.trim() : '';
          const conceptQuery = typeof input.conceptQuery === 'string' ? input.conceptQuery.trim() : '';
          let examId = typeof input.examId === 'string' && input.examId ? input.examId : undefined;

          if (!examId && examQuery) {
            const candidates = await this.resolveExamCandidates(examQuery);
            if (candidates.length === 0) return { allowed: true, result: { examResolved: false, candidates: [] } };
            if (candidates.length > 1) {
              return {
                allowed: true,
                result: { examResolved: false, candidates: candidates.slice(0, 5).map((c) => ({ id: c.id, nameEn: c.nameEn, nameHi: c.nameHi, state: c.state ? (c.state.nameEn || c.state.nameHi) : null })) },
              };
            }
            examId = candidates[0]!.id;
          }
          if (!examId) {
            const profile = await this.prisma.studentProfile.findUnique({ where: { userId: studentId }, select: { targetExamId: true } });
            examId = profile?.targetExamId ?? undefined;
            if (!examId) return { allowed: true, result: { examResolved: false, candidates: [], needsExam: true } };
          }

          const concepts = await this.prisma.concept.findMany({ where: { examId }, orderBy: { sequence: 'asc' } });
          if (concepts.length === 0) return { allowed: true, result: { examId, syllabusAvailable: false } };

          const conceptIds = concepts.map((c) => c.id);
          const masteries = await this.prisma.studentConceptMastery.findMany({ where: { studentId, conceptId: { in: conceptIds } } });
          const masteryByConcept = new Map(
            masteries.filter((m) => m.attemptsCount > 0).map((m) => [m.conceptId, Math.round((m.correctCount / m.attemptsCount) * 100)]),
          );

          const links = await this.prisma.lessonConcept.findMany({
            where: { conceptId: { in: conceptIds }, lesson: visibleLesson(principal) },
            select: { conceptId: true, lesson: { select: { id: true, freePreview: true, currentVersion: { select: { titleHi: true, titleEn: true, status: true } } } } },
          });
          const lessonsByConcept = new Map<string, typeof links>();
          for (const l of links) {
            if (l.lesson.currentVersion?.status !== 'PUBLISHED') continue;
            const list = lessonsByConcept.get(l.conceptId) ?? [];
            list.push(l);
            lessonsByConcept.set(l.conceptId, list);
          }

          const byParent = new Map<string, typeof concepts>();
          const roots: typeof concepts = [];
          for (const c of concepts) {
            if (c.parentConceptId) {
              const list = byParent.get(c.parentConceptId) ?? [];
              list.push(c);
              byParent.set(c.parentConceptId, list);
            } else {
              roots.push(c);
            }
          }

          let topLevel = roots;
          if (conceptQuery) {
            const q = conceptQuery.toLowerCase();
            topLevel = concepts.filter((c) => c.nameEn.toLowerCase().includes(q) || c.nameHi.includes(conceptQuery) || c.code.toLowerCase().includes(q));
          }

          let budget = MAX_SYLLABUS_CONCEPTS;
          const buildNode = async (c: (typeof concepts)[number]): Promise<Record<string, unknown> | null> => {
            if (budget <= 0) return null;
            budget -= 1;
            const lessonRows = lessonsByConcept.get(c.id) ?? [];
            const accessible: { lessonId: string; title: string }[] = [];
            let lockedLessonCount = 0;
            for (const l of lessonRows) {
              const ok = l.lesson.freePreview || (await this.entitlements.hasLessonAccess(studentId, l.lesson.id));
              if (ok && accessible.length < 3) accessible.push({ lessonId: l.lesson.id, title: l.lesson.currentVersion!.titleEn || l.lesson.currentVersion!.titleHi });
              else if (!ok) lockedLessonCount += 1;
            }
            const childRows = conceptQuery ? [] : (byParent.get(c.id) ?? []);
            const children: Record<string, unknown>[] = [];
            for (const child of childRows) {
              if (budget <= 0) break;
              const node = await buildNode(child);
              if (node) children.push(node);
            }
            return {
              id: c.id,
              code: c.code,
              nameEn: c.nameEn,
              nameHi: c.nameHi,
              syllabusVersion: c.syllabusVersion,
              masteryPercent: masteryByConcept.get(c.id) ?? null,
              lessons: accessible,
              lockedLessonCount,
              children,
            };
          };

          const tree: Record<string, unknown>[] = [];
          for (const root of topLevel) {
            if (budget <= 0) break;
            const node = await buildNode(root);
            if (node) tree.push(node);
          }

          return { allowed: true, result: { examId, syllabusAvailable: true, concepts: tree } };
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
        case 'get_exam_notices': {
          const studentId = this.studentId(principal);
          const examQuery = typeof input.examQuery === 'string' ? input.examQuery.trim() : '';
          let examId = typeof input.examId === 'string' && input.examId ? input.examId : undefined;

          // Same exam-resolution flow as get_exam_syllabus (AT-01), kept
          // intentionally duplicated here rather than extracted — each tool
          // case in this file is already self-contained, and this logic is
          // short enough that sharing it isn't worth coupling the two tools.
          if (!examId && examQuery) {
            const candidates = await this.resolveExamCandidates(examQuery);
            if (candidates.length === 0) return { allowed: true, result: { examResolved: false, candidates: [] } };
            if (candidates.length > 1) {
              return {
                allowed: true,
                result: { examResolved: false, candidates: candidates.slice(0, 5).map((c) => ({ id: c.id, nameEn: c.nameEn, nameHi: c.nameHi, state: c.state ? (c.state.nameEn || c.state.nameHi) : null })) },
              };
            }
            examId = candidates[0]!.id;
          }
          if (!examId) {
            const profile = await this.prisma.studentProfile.findUnique({ where: { userId: studentId }, select: { targetExamId: true } });
            examId = profile?.targetExamId ?? undefined;
            if (!examId) return { allowed: true, result: { examResolved: false, candidates: [], needsExam: true } };
          }

          const notices = await this.prisma.officialNotice.findMany({
            where: { examId, status: 'PUBLISHED' },
            orderBy: { publishedDate: 'desc' },
            take: 10,
          });
          return {
            allowed: true,
            result: {
              examId,
              notices: notices.map((n) => ({
                id: n.id,
                noticeNumber: n.noticeNumber,
                titleHi: n.titleHi,
                titleEn: n.titleEn,
                // Narrative text — any fee/vacancy figures staff wrote in are
                // here; null structured fields below mean that fact simply
                // isn't in the notice, never a value to guess at.
                bodyHi: n.bodyHi,
                bodyEn: n.bodyEn,
                applicationDeadline: n.proposedApplicationDeadline?.toISOString() ?? null,
                examDate: n.proposedExamDate?.toISOString() ?? null,
                minAge: n.minAge,
                maxAge: n.maxAge,
                eligibleQualifications: n.eligibleQualifications,
                eligibleCategories: n.eligibleCategories,
                sourceUrl: n.sourceUrl,
                // "The date RajyaRank last checked it" — when a checker
                // actually approved and published this notice, not the
                // notice's own (self-reported) publishedDate.
                checkedAt: n.publishedAt?.toISOString() ?? null,
              })),
            },
          };
        }
        case 'check_eligibility': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          const noticeId = typeof input.noticeId === 'string' ? input.noticeId : '';
          if (!noticeId) return { allowed: false, denyReason: 'noticeId is required.' };
          // checkNoticeEligibility derives the student id from principal
          // itself — there is no parameter to point it at anyone else's
          // profile, by construction (not just by convention).
          const result = await this.studentService.checkNoticeEligibility(principal, noticeId);
          return { allowed: true, result };
        }
        case 'save_eligibility_profile_field': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          const dto: UpdateGoals = {};
          const qualificationCheck = qualificationSchema.safeParse(input.qualification);
          if (qualificationCheck.success) dto.qualification = qualificationCheck.data;
          if (typeof input.category === 'string' && input.category.trim()) dto.category = input.category.trim().slice(0, 30);
          if (!dto.qualification && !dto.category) return { allowed: false, denyReason: 'Nothing to save — provide a valid qualification and/or category.' };
          const goals = await this.studentService.updateGoals(principal, dto);
          return { allowed: true, result: { saved: true, qualification: goals.qualification, category: goals.category } };
        }
        case 'get_my_batch': {
          const studentId = this.studentId(principal);
          const memberships = await this.prisma.batchMembership.findMany({ where: { studentId, status: 'ACTIVE' }, select: { batchId: true } });
          if (!memberships.length) return { allowed: true, result: { inBatch: false } };

          const batchIds = memberships.map((m) => m.batchId);
          const batchRows = await this.prisma.batch.findMany({ where: { id: { in: batchIds }, deletedAt: null }, select: { id: true, nameHi: true, nameEn: true } });

          const now = new Date();
          const windowStart = new Date(now);
          windowStart.setDate(windowStart.getDate() - 14);

          const batchResults = await Promise.all(
            batchRows.map(async (b) => {
              const [nextSessions, notes, windowSessions] = await Promise.all([
                this.prisma.batchSession.findMany({
                  where: { batchId: b.id, cancelled: false, startsAt: { gte: now } },
                  orderBy: { startsAt: 'asc' },
                  take: 3,
                  select: { id: true, startsAt: true, subject: { select: { nameHi: true, nameEn: true } } },
                }),
                // Membership-gated by AttendanceService itself — reused as-is
                // rather than duplicating its query/mapping here.
                this.attendance.myClassNotes(principal, b.id),
                this.prisma.batchSession.findMany({
                  where: { batchId: b.id, cancelled: false, startsAt: { gte: windowStart }, endsAt: { lt: now } },
                  select: { id: true },
                }),
              ]);

              const windowSessionIds = windowSessions.map((s) => s.id);
              const records = windowSessionIds.length
                ? await this.prisma.attendanceRecord.findMany({ where: { studentId, sessionId: { in: windowSessionIds } }, select: { sessionId: true, status: true } })
                : [];
              const statusBySession = new Map(records.map((r) => [r.sessionId, r.status]));
              const leaveCount = windowSessionIds.filter((id) => statusBySession.get(id) === 'LEAVE').length;
              const totalSessions = windowSessionIds.length - leaveCount;
              const presentCount = windowSessionIds.filter((id) => {
                const status = statusBySession.get(id);
                return status === 'PRESENT' || status === 'LATE';
              }).length;
              const absences = windowSessionIds.filter((id) => statusBySession.get(id) === 'ABSENT').length;

              return {
                batchId: b.id,
                batchNameHi: b.nameHi,
                batchNameEn: b.nameEn,
                nextSessions: nextSessions.map((s) => ({
                  sessionId: s.id,
                  startsAt: s.startsAt.toISOString(),
                  subjectNameHi: s.subject?.nameHi ?? null,
                  subjectNameEn: s.subject?.nameEn ?? null,
                })),
                recentClassNotes: notes.slice(0, 3),
                attendanceLast14Days: {
                  percentPresent: totalSessions > 0 ? Math.round((presentCount / totalSessions) * 100) : null,
                  absences,
                },
              };
            }),
          );

          return { allowed: true, result: { inBatch: true, batches: batchResults } };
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
          const capped = questions.slice(0, 10);
          const kept = await this.checkedQuestions(principal, capped);
          for (const q of kept) {
            await this.personalQuizzes.addQuestion(principal, quiz.id, q);
          }
          // AT-07 — the student's "yes" to this quiz is also the "yes" that
          // resolves any re-test the tutor just offered via get_due_retests;
          // a no-op when nothing of theirs is currently due.
          await this.mistakeRetests.advanceDue(principal);
          return { allowed: true, result: { quizId: quiz.id, questionsAdded: kept.length } };
        }
        case 'draft_syllabus': {
          const draft = await this.drafts.start(principal, { title: String(input.exam ?? ''), board: typeof input.board === 'string' ? input.board : undefined, hi: input.language === 'hi', fresh: input.fresh === true });
          const from = { OFFICIAL: 'an official page', AI: 'AI draft', RAJYARANK: 'RajyaRank’s own syllabus', INSTITUTE: 'the student’s institute’s own syllabus' };
          return {
            allowed: true,
            result: { shownInCard: true, exam: draft.title, state: draft.status === 'READY' ? 'ready' : 'being written, about a minute', source: draft.source ? from[draft.source] : null, subjects: [...new Set(draft.topics.map((t) => t.subject))].slice(0, 20), topicCount: draft.topics.length || null },
            card: { type: 'syllabus', draftId: draft.id },
          };
        }
        case 'set_goal': {
          const exam = String(input.exam ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
          if (exam.length < 2) return { allowed: false, denyReason: 'Which exam? Ask the student.' };
          const date = typeof input.examDate === 'string' ? dayFrom(input.examDate) : null;
          if (input.examDate && (!date || date <= new Date())) return { allowed: false, denyReason: 'examDate must be a future date as YYYY-MM-DD, or left out.' };
          return { allowed: true, result: await this.studentService.setGoal(principal, { exam, date }) };
        }
        case 'build_study_plan': {
          const studentId = this.studentId(principal);
          const goal = await this.prisma.studentProfile.findUnique({ where: { userId: studentId }, select: { targetDate: true } });
          const lastDay = new Date(Date.now() + (MAX_PLAN_DAYS - 1) * 86_400_000);
          const wanted = typeof input.until === 'string' ? dayFrom(input.until) : typeof input.months === 'number' && input.months > 0 ? new Date(Date.now() + input.months * 30.4 * 86_400_000) : goal?.targetDate;
          if (!wanted || Number.isNaN(wanted.getTime()) || wanted.getTime() < Date.now() + 86_400_000) return { allowed: false, denyReason: 'Ask the student when the plan should end, or how many months it should run.' };
          const until = (wanted > lastDay ? lastDay : wanted).toISOString().slice(0, 10);
          const minutesPerDay = Math.min(MAX_PLAN_MINUTES, Math.max(MIN_PLAN_MINUTES, Math.round(Number(input.minutesPerDay) || 120)));
          return {
            allowed: true,
            result: { shownInCard: true, until, minutesPerDay, ...(wanted > lastDay ? { note: 'The goal is more than a year away, so this plans the first year. Say so.' } : {}) },
            card: { type: 'plan', until, minutesPerDay },
          };
        }
        case 'get_due_retests': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          return { allowed: true, result: { due: await this.mistakeRetests.dueForStudent(principal) } };
        }
        case 'send_to_teacher': {
          if (principal.kind !== 'STUDENT') return { allowed: false, denyReason: 'Student account required.' };
          const dto = input as unknown as CreateDoubt;
          const result = await this.doubts.create(principal, dto);
          const { id, orgId } = result as { id: string; orgId: string | null };
          // AT-04 — grounded in the DOUBT's own resolved orgId (DoubtsService.create's
          // own lesson/course-ownership routing), not principal.orgId: a student can buy
          // an institute's course without joining it, and that doubt still routes to the
          // institute's queue even though the student has no orgId of their own.
          const respondedBy: 'teacher' | 'rajyarank_expert' = orgId ? 'teacher' : 'rajyarank_expert';
          return { allowed: true, result: { doubtId: id, respondedBy } };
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
