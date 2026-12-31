import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import type {
  CreateStudentPaper,
  PyqPaperDownload,
  StartStudentPaperAttempt,
  StudentPaperAttemptResult,
  StudentPaperMarkNote,
  StudentPaperQuestion,
  StudentPaperView,
  SubmitStudentPaperAttempt,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/errors/app-error';
import { AssetsService } from '../assets/assets.service';
import { S3Service } from '../s3/s3.service';
import { assertPlanOpen } from '../billing/student-plan-access';
import { isOpen, readPlan } from '../billing/student-plan.util';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AgentQuotaService } from '../agent/agent-quota.service';
import { AnswerCheckService } from '../agent/answer-check.service';
import { matchAnswerKey } from './paper-answer-key';

/** Parses a lenient free-text answer key ("1:A, 2:C, 3:B" or one per line,
 *  "1) A" / "1. A" / "1 - A" all accepted) into { [questionNumber]: key },
 *  keyed by the printed question number exactly as the paper reader (or the
 *  student) wrote it — not only a plain digit: "Q.1:A", "1(a):A" and similar
 *  are all accepted too (AU-05 fix), since a paper that starts at question
 *  31, or numbers a part "1(a)", needs its own numbers kept, not a
 *  sequential 1..n a student never typed. Unparseable lines are silently
 *  skipped rather than rejecting the whole paste — a student typo in one
 *  line shouldn't block the other 49. */
export function parseAnswerKeyText(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = raw.split(/[,\n]/);
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    // Lazily takes the shortest prefix before a separator (: . ) -) followed
    // by a short key (a letter, digit, or Hindi option letter) at the very
    // end — so "Q.1" and "1(a)" stay whole even though they contain a "."
    // or ")" themselves. The key may be in brackets of its own: "1:(A)".
    const m = trimmed.match(/^(.+?)\s*[:.)-]\s*(?:\(\s*([A-Za-z0-9\u0915-\u0939]{1,3})\s*\)|\[\s*([A-Za-z0-9\u0915-\u0939]{1,3})\s*\]|([A-Za-z0-9\u0915-\u0939]{1,3}))$/);
    if (m && m[1]!.trim()) out[m[1]!.trim()] = (m[2] ?? m[3] ?? m[4])!.toUpperCase();
  }
  return out;
}

/**
 * Student-uploaded previous-year papers — deliberately separate from
 * PreviousYearPaper/staff/pyq-papers: no exam-catalog requirement, no
 * approval workflow, see StudentPaper's own schema.prisma comment. Reuses
 * AssetsService's upload-intent/complete methods unmodified (same ones
 * staff/assets already calls) — only the controller route differs.
 */
@Injectable()
export class StudentPapersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assets: AssetsService,
    private readonly s3: S3Service,
    private readonly features: FeatureFlagsService,
    private readonly answerCheck: AnswerCheckService,
    private readonly quota: AgentQuotaService,
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  /** The explicit count if the student set one, else the tutor's own
   *  extracted question count (AU-05 fix: checked before the key's length,
   *  since a key that only covers some questions is shorter than the real
   *  total), else the answer key's own length, so the answer sheet always
   *  knows how many slots to render as long as ANY of the three was ever
   *  provided. */
  private effectiveQuestionCount(paper: { questionCount: number | null; answerKey: unknown; questions?: unknown }): number | null {
    if (paper.questionCount) return paper.questionCount;
    const questions = paper.questions as unknown[] | null;
    if (questions && questions.length) return questions.length;
    const key = paper.answerKey as Record<string, string> | null;
    return key && Object.keys(key).length ? Object.keys(key).length : null;
  }

  createUploadIntent(p: Principal, dto: { fileName: string; mimeType: string; sizeBytes: number }) {
    this.studentId(p); // just the account-kind check; AssetsService scopes by principal.userId itself
    // AU-05: a paper can now be a photo of the page, not just a PDF — same
    // mime-to-type ternary settlements.service.ts already uses.
    return this.assets.createIntent(p, { assetType: dto.mimeType === 'application/pdf' ? 'DOCUMENT' : 'IMAGE', ...dto });
  }

  completeUpload(p: Principal, assetId: string, checksum?: string) {
    this.studentId(p);
    return this.assets.complete(p, assetId, checksum);
  }

  async list(p: Principal): Promise<StudentPaperView[]> {
    const studentId = this.studentId(p);
    const papers = await this.prisma.studentPaper.findMany({
      where: { studentId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { attempts: { where: { score: { not: null } }, select: { score: true, maxScore: true } } },
    });
    return papers.map((pap) => ({
      id: pap.id,
      title: pap.title,
      year: pap.year,
      questionCount: this.effectiveQuestionCount(pap),
      hasAnswerKey: !!pap.answerKey && Object.keys(pap.answerKey as object).length > 0,
      hasQuestions: Array.isArray(pap.questions) && pap.questions.length > 0,
      assetId: pap.assetId,
      bestScore: pap.attempts.length
        ? Math.max(...pap.attempts.map((a) => (a.maxScore! > 0 ? (a.score! / a.maxScore!) * 100 : 0)))
        : null,
      createdAt: pap.createdAt.toISOString(),
    }));
  }

  async create(p: Principal, dto: CreateStudentPaper): Promise<StudentPaperView> {
    const studentId = this.studentId(p);
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id: dto.assetId } });
    if (!asset || asset.ownerUserId !== studentId) throw AppError.notFound('Uploaded file not found.');
    if (asset.status !== 'READY') throw AppError.conflict('Upload is not ready yet.');

    const answerKey = dto.answerKeyText ? parseAnswerKeyText(dto.answerKeyText) : null;
    const hasKey = !!(answerKey && Object.keys(answerKey).length);
    // AU-05 fix: kept whenever given, regardless of the key — a key may only
    // cover some questions, and the rest still need these to be marked by
    // the tutor itself at submit time (see submitAttempt below).
    const questions = dto.questions?.length ? dto.questions : null;
    const paper = await this.prisma.studentPaper.create({
      data: {
        studentId,
        title: dto.title,
        examId: dto.examId ?? null,
        year: dto.year ?? null,
        questionCount: dto.questionCount ?? null,
        assetId: dto.assetId,
        answerKey: hasKey ? answerKey : undefined,
        questions: questions ?? undefined,
      },
    });
    return {
      id: paper.id,
      title: paper.title,
      year: paper.year,
      questionCount: this.effectiveQuestionCount(paper),
      hasAnswerKey: !!paper.answerKey,
      hasQuestions: Array.isArray(paper.questions) && paper.questions.length > 0,
      assetId: paper.assetId,
      bestScore: null,
      createdAt: paper.createdAt.toISOString(),
    };
  }

  private async requireOwnedPaper(studentId: string, paperId: string) {
    const paper = await this.prisma.studentPaper.findFirst({ where: { id: paperId, studentId, deletedAt: null } });
    if (!paper) throw AppError.notFound('Paper not found.');
    return paper;
  }

  /** Removes the paper's own written answers (rows and photo files) too —
   *  they aren't reachable through the API once the paper is gone (list()
   *  already 404s), but previously stayed in storage forever (AU-06 fix).
   *  Deleting the whole account cascades everything through the DB's own
   *  foreign keys instead; this only covers deleting one paper. */
  async deletePaper(p: Principal, paperId: string) {
    const studentId = this.studentId(p);
    await this.requireOwnedPaper(studentId, paperId);
    const written = await this.prisma.studentWrittenAnswer.findMany({
      where: { paperId },
      select: { id: true, answerImageAssetId: true, answerImageAssetId2: true },
    });
    const assetIds = written.flatMap((w) => [w.answerImageAssetId, w.answerImageAssetId2].filter((id): id is string => !!id));
    if (assetIds.length) {
      const photoAssets = await this.prisma.mediaAsset.findMany({ where: { id: { in: assetIds } }, select: { id: true, storageKey: true } });
      await Promise.all(photoAssets.map((a) => (a.storageKey ? this.s3.remove(a.storageKey).catch(() => undefined) : undefined)));
      await this.prisma.mediaAsset.deleteMany({ where: { id: { in: photoAssets.map((a) => a.id) } } });
    }
    if (written.length) await this.prisma.studentWrittenAnswer.deleteMany({ where: { paperId } });
    await this.prisma.studentPaper.update({ where: { id: paperId }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  /** A short-lived read URL for the uploaded PDF — same presigned-GET
   *  convention as PreviousYearPapersService.downloadForStudent: fresh per
   *  request, never a permanently public URL. */
  async downloadUrl(p: Principal, paperId: string): Promise<PyqPaperDownload> {
    const studentId = this.studentId(p);
    const paper = await this.requireOwnedPaper(studentId, paperId);
    const asset = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id: paper.assetId } });
    const expiresInSeconds = 300;
    const url = await this.s3.presignAsset(asset, expiresInSeconds);
    return { url, expiresInSeconds };
  }

  async startAttempt(p: Principal, paperId: string): Promise<StartStudentPaperAttempt> {
    const studentId = this.studentId(p);
    await assertPlanOpen(this.prisma, this.features, studentId);
    const paper = await this.requireOwnedPaper(studentId, paperId);
    const questionCount = this.effectiveQuestionCount(paper);
    if (!questionCount) throw AppError.conflict('Set a question count or answer key before taking a timed practice.');
    const attempt = await this.prisma.studentPaperAttempt.create({
      data: { paperId, studentId },
    });
    // AU-05 fix: the paper's own printed numbers and options, when the
    // reader extracted them, so the answer sheet can render real boxes
    // instead of a sequential 1..n that never matches the key. Null for a
    // hand-typed paper with only a question count, which keeps 1..n.
    const questions = this.answerSheet(paper, questionCount);
    return { attemptId: attempt.id, assetId: paper.assetId, questionCount: questions?.length ?? questionCount, questions };
  }

  /** Every question that will be scored gets a box to answer in: the reader's
   *  own questions, then any the key has but the reader left out (one dropped
   *  for privacy, say), whose text is only in the paper itself. Null keeps
   *  1..n, for a hand-typed paper whose key, if any, is numbered that way. */
  private answerSheet(paper: { questions: unknown; answerKey: unknown }, questionCount: number): StudentPaperQuestion[] | null {
    const questions = (paper.questions as StudentPaperQuestion[] | null) ?? [];
    const answerKey = (paper.answerKey as Record<string, string> | null) ?? {};
    const numbers = questions.length ? questions.map((q) => q.number) : Array.from({ length: questionCount }, (_, i) => String(i + 1));
    const { keyFor, keyOnly } = matchAnswerKey(numbers, answerKey);
    if (!questions.length && !keyOnly.length) return null;
    // A hand-typed key that starts at 31 is the paper's own numbering, so 1..n
    // isn't shown beside it.
    const known = questions.length ? questions : keyFor.size ? numbers.map((number) => ({ number, text: '' })) : [];
    return [...known, ...keyOnly.map((number) => ({ number, text: '' }))];
  }

  /** Builds one question's text for AnswerCheckService, its own printed
   *  option labels included (never re-lettered) so an MCQ answer is judged
   *  against the same labels the student saw (AU-05 fix). */
  private formatQuestionForCheck(q: StudentPaperQuestion): string {
    const options = q.options?.length ? `\nOptions: ${q.options.map((o) => `${o.label}. ${o.text}`).join(' ')}` : '';
    return `${q.text}${options}`;
  }

  private async papersMarkedPerDay(studentId: string): Promise<number | null> {
    const sub = await readPlan(this.prisma, studentId);
    const plan = sub && isOpen(sub) ? sub.plan : await this.prisma.studentSubscriptionPlan.findUniqueOrThrow({ where: { code: 'FREE' } });
    return plan.papersMarkedPerDay;
  }

  /**
   * Scores when the paper has an answer key — a question-by-question key
   * comparison for whichever questions it covers — and, for any question it
   * doesn't (including every question when there's no key at all), has the
   * tutor mark it itself (AU-05): AnswerCheckService solves each one
   * independently and judges the student's own answer, the same "solve it
   * yourself, never trust what's given" check AU-02 already uses. A question
   * neither can judge is left 'not_marked' — never guessed, and never
   * counted in maxScore (AU-05 fix: previously all-or-nothing, so a key
   * covering only some questions, or the tutor missing even one, discarded
   * the whole attempt's score). Against its own daily papersMarkedPerDay cap
   * (a separate counter from the tutor-chat quota); a marking attempt that
   * checks nothing real gives the day back, same as a straight failure.
   */
  async submitAttempt(p: Principal, attemptId: string, dto: SubmitStudentPaperAttempt): Promise<StudentPaperAttemptResult> {
    const studentId = this.studentId(p);
    const attempt = await this.prisma.studentPaperAttempt.findFirst({ where: { id: attemptId, studentId } });
    if (!attempt) throw AppError.notFound('Attempt not found.');
    if (attempt.submittedAt) throw AppError.conflict('This attempt was already submitted.');

    const paper = await this.prisma.studentPaper.findUniqueOrThrow({ where: { id: attempt.paperId } });
    const answerKey = (paper.answerKey as Record<string, string> | null) ?? {};
    const questions = (paper.questions as StudentPaperQuestion[] | null) ?? [];

    // Paper order first (the reader's own printed sequence), then any
    // key-only number not also among the extracted questions. A hand-typed
    // paper has no questions of its own, so its boxes are the numbers answered.
    const numbers = questions.length ? questions.map((q) => q.number) : Object.keys(dto.answers);
    const { keyFor, keyOnly } = matchAnswerKey(numbers, answerKey);
    const order: string[] = [];
    const seen = new Set<string>();
    for (const q of questions) if (!seen.has(q.number)) { seen.add(q.number); order.push(q.number); }
    for (const num of [...keyFor.keys(), ...keyOnly]) if (!seen.has(num)) { seen.add(num); order.push(num); }
    for (const num of keyOnly) keyFor.set(num, answerKey[num]!);

    const byNumber = new Map(questions.map((q) => [q.number, q]));
    const toAiCheck = order.filter((num) => !keyFor.has(num) && byNumber.has(num));

    let score = 0;
    let maxScore = 0;
    let markedByAi = false;
    const notes = new Map<string, StudentPaperMarkNote['status']>();
    for (const num of order) {
      if (keyFor.has(num)) {
        maxScore += 1;
        const correct = (dto.answers[num] ?? '').trim().toUpperCase() === keyFor.get(num);
        if (correct) score += 1;
        notes.set(num, correct ? 'correct' : 'incorrect');
      }
    }

    if (toAiCheck.length && (await this.features.isOn('ai_paper_reading', p))) {
      const dailyCap = await this.papersMarkedPerDay(studentId);
      const askedAt = new Date();
      if (await this.quota.takePaperMark(studentId, dailyCap)) {
        const results = await this.answerCheck.checkQuestions(
          toAiCheck.map((num) => ({ text: this.formatQuestionForCheck(byNumber.get(num)!), correctAnswer: (dto.answers[num] ?? '').trim() })),
          p,
        );
        if (!results.some((r) => r.checked)) await this.quota.giveBackPaperMark(studentId, askedAt);
        toAiCheck.forEach((num, i) => {
          const r = results[i];
          if (r?.checked) {
            markedByAi = true;
            maxScore += 1;
            if (r.ok) score += 1;
            notes.set(num, r.ok ? 'correct' : 'incorrect');
          } else {
            notes.set(num, 'not_marked');
          }
        });
      } else {
        toAiCheck.forEach((num) => notes.set(num, 'not_marked'));
      }
    } else {
      toAiCheck.forEach((num) => notes.set(num, 'not_marked'));
    }

    // Never a score out of only the questions that happened to be judged
    // when nothing was actually judged at all (AU-05 fix) — "submitted for
    // manual review", not a guessed zero.
    const finalScore = maxScore > 0 ? score : null;
    const finalMaxScore = maxScore > 0 ? maxScore : null;
    // A per-question breakdown only makes sense once AI marking (or a gap
    // neither the key nor the tutor could fill) is actually part of the
    // picture — a pure, fully-keyed attempt shows just the score, as always.
    const markNotes: StudentPaperMarkNote[] | undefined = toAiCheck.length ? order.map((number) => ({ number, status: notes.get(number) ?? 'not_marked' })) : undefined;

    const updated = await this.prisma.studentPaperAttempt.update({
      where: { id: attemptId },
      data: { answers: dto.answers, score: finalScore, maxScore: finalMaxScore, markedByAi, markNotes: (markNotes as unknown as Prisma.InputJsonValue) ?? undefined, submittedAt: new Date() },
    });
    return {
      id: updated.id,
      paperId: updated.paperId,
      score: updated.score,
      maxScore: updated.maxScore,
      submittedAt: updated.submittedAt!.toISOString(),
      aiMarked: updated.markedByAi,
      markNotes: (updated.markNotes as StudentPaperMarkNote[] | null) ?? undefined,
    };
  }
}
