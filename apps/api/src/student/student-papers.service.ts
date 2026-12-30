import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type {
  CreateStudentPaper,
  PyqPaperDownload,
  StudentPaperAttemptResult,
  StudentPaperQuestion,
  StudentPaperView,
  SubmitStudentPaperAttempt,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AppError } from '../common/errors/app-error';
import { AssetsService } from '../assets/assets.service';
import { S3Service } from '../s3/s3.service';
import { assertPlanOpen } from '../billing/student-plan-access';
import { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { AnswerCheckService } from '../agent/answer-check.service';

/** Parses a lenient free-text answer key ("1:A, 2:C, 3:B" or one per line,
 *  "1) A" / "1. A" / "1 - A" all accepted) into { [questionNumber]: key }.
 *  Unparseable lines are silently skipped rather than rejecting the whole
 *  paste — a student typo in one line shouldn't block the other 49. */
export function parseAnswerKeyText(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = raw.split(/[,\n]/);
  for (const part of parts) {
    const m = part.trim().match(/^(\d+)\s*[:.)-]?\s*([A-Za-z0-9]+)$/);
    if (m) out[m[1]!] = m[2]!.toUpperCase();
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
  ) {}

  private studentId(p: Principal): string {
    if (p.kind !== 'STUDENT') throw AppError.permissionDenied('Student account required.');
    return p.userId;
  }

  /** The explicit count if the student set one, else derived from the
   *  answer key's own length, else — AU-05 — from the tutor's own extracted
   *  question count, so the answer sheet always knows how many slots to
   *  render as long as ANY of the three was ever provided. */
  private effectiveQuestionCount(paper: { questionCount: number | null; answerKey: unknown; questions?: unknown }): number | null {
    if (paper.questionCount) return paper.questionCount;
    const key = paper.answerKey as Record<string, string> | null;
    if (key && Object.keys(key).length) return Object.keys(key).length;
    const questions = paper.questions as unknown[] | null;
    return questions && questions.length ? questions.length : null;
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
    // AU-05: extracted questions are only kept when there's no key to mark
    // with — a key makes them pointless, since scoring never needs the
    // question text itself.
    const questions = !hasKey && dto.questions?.length ? dto.questions : null;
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

  async deletePaper(p: Principal, paperId: string) {
    const studentId = this.studentId(p);
    await this.requireOwnedPaper(studentId, paperId);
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

  async startAttempt(p: Principal, paperId: string) {
    const studentId = this.studentId(p);
    await assertPlanOpen(this.prisma, this.features, studentId);
    const paper = await this.requireOwnedPaper(studentId, paperId);
    const questionCount = this.effectiveQuestionCount(paper);
    if (!questionCount) throw AppError.conflict('Set a question count or answer key before taking a timed practice.');
    const attempt = await this.prisma.studentPaperAttempt.create({
      data: { paperId, studentId },
    });
    return { attemptId: attempt.id, assetId: paper.assetId, questionCount };
  }

  /** Builds one question's text for AnswerCheckService, options included so
   *  an MCQ answer can be judged against them. */
  private formatQuestionForCheck(q: StudentPaperQuestion): string {
    const options = q.options?.length ? `\nOptions: ${q.options.map((o, i) => `${String.fromCharCode(65 + i)}. ${o}`).join(' ')}` : '';
    return `${q.text}${options}`;
  }

  /** AU-05: with no answer key but questions the tutor extracted, marks the
   *  attempt by having AnswerCheckService solve each question itself and
   *  judge whether the student's own answer is the right one — the same
   *  "solve it yourself, never trust what's given" check AU-02 already uses,
   *  just with the student's answer standing in for a test-maker's claimed
   *  one. Scores only if EVERY question was actually checked (none fell
   *  back/fails-open) — never a score mixing confirmed and merely-assumed
   *  correctness. Returns null when marking didn't happen or isn't possible. */
  private async markByAi(p: Principal, questions: StudentPaperQuestion[], answers: Record<string, string>): Promise<{ score: number; maxScore: number; markNotes: { number: string; ok: boolean }[] } | null> {
    if (!questions.length || !(await this.features.isOn('ai_paper_reading', p))) return null;
    const results = await this.answerCheck.checkQuestions(
      questions.map((q) => ({ text: this.formatQuestionForCheck(q), correctAnswer: (answers[q.number] ?? '').trim() })),
      p,
    );
    if (!results.length || !results.every((r) => r.checked)) return null;
    return {
      score: results.filter((r) => r.ok).length,
      maxScore: questions.length,
      markNotes: questions.map((q, i) => ({ number: q.number, ok: results[i]!.ok })),
    };
  }

  /** Scores when the paper has an answer key — a question-by-question key
   *  comparison, no question bank involved — or, failing that, when the
   *  tutor itself can mark it (AU-05, see markByAi). Neither = submitted
   *  but left unscored (score/maxScore stay null), surfaced to the student
   *  as "submit for manual review", never guessed at. */
  async submitAttempt(p: Principal, attemptId: string, dto: SubmitStudentPaperAttempt): Promise<StudentPaperAttemptResult> {
    const studentId = this.studentId(p);
    const attempt = await this.prisma.studentPaperAttempt.findFirst({ where: { id: attemptId, studentId } });
    if (!attempt) throw AppError.notFound('Attempt not found.');
    if (attempt.submittedAt) throw AppError.conflict('This attempt was already submitted.');

    const paper = await this.prisma.studentPaper.findUniqueOrThrow({ where: { id: attempt.paperId } });
    const answerKey = paper.answerKey as Record<string, string> | null;

    let score: number | null = null;
    let maxScore: number | null = null;
    let markedByAi = false;
    let markNotes: { number: string; ok: boolean }[] | undefined;
    if (answerKey && Object.keys(answerKey).length) {
      maxScore = Object.keys(answerKey).length;
      score = 0;
      for (const [qNum, correctKey] of Object.entries(answerKey)) {
        if ((dto.answers[qNum] ?? '').trim().toUpperCase() === correctKey) score += 1;
      }
    } else {
      const questions = paper.questions as StudentPaperQuestion[] | null;
      const marked = questions?.length ? await this.markByAi(p, questions, dto.answers) : null;
      if (marked) {
        markedByAi = true;
        score = marked.score;
        maxScore = marked.maxScore;
        markNotes = marked.markNotes;
      }
    }

    const updated = await this.prisma.studentPaperAttempt.update({
      where: { id: attemptId },
      data: { answers: dto.answers, score, maxScore, markedByAi, markNotes: markNotes ?? undefined, submittedAt: new Date() },
    });
    return {
      id: updated.id,
      paperId: updated.paperId,
      score: updated.score,
      maxScore: updated.maxScore,
      submittedAt: updated.submittedAt!.toISOString(),
      aiMarked: updated.markedByAi,
      markNotes: (updated.markNotes as { number: string; ok: boolean }[] | null) ?? undefined,
    };
  }
}
