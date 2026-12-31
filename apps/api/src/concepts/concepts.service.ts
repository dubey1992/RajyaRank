import { Injectable } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import type {
  ConceptLessonLink,
  ConceptLessonSearchResult,
  ConceptQuestionLink,
  ConceptQuestionSearchResult,
  ConceptView,
  ExamSyllabusCoverage,
  PublicCheckedSyllabus,
  PublicSyllabusNode,
  PublicSyllabusView,
  SyllabusExamRow,
  SyllabusTopic,
  UpsertConcept,
} from '@rajyarank/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { notOtherInstitutes, ownOrShared } from '../common/org-scope';
import { NOT_SCHOOL_EXAM } from '../catalogue/school-courses';
import { nameKey } from '../student/topic-match';

/** Candidate `SyllabusLibrary.key`s (OL-12) this exam's kept AI draft, if
 *  any, could be filed under — the key is `nameKey(title+board)|locale` and
 *  a student may have typed the exam's code or either of its names, so try
 *  all three against both locales, same spirit as exam-match.ts's examKeys(). */
function libraryKeyCandidates(exam: { code: string; nameHi: string; nameEn: string }): string[] {
  const keys = new Set<string>();
  for (const name of [exam.code, exam.nameHi, exam.nameEn]) {
    const k = nameKey(name);
    if (!k) continue;
    keys.add(`${k}|hi`);
    keys.add(`${k}|en`);
  }
  return [...keys];
}

/** The kept draft shown for an exam: one in the reader's language if there is
 *  one, else the English one, else any. Within a language, the exam's code
 *  comes before its names, as in `keys`. */
function pickDraft<T extends { key: string; locale: string }>(rows: T[], keys: string[], locale: 'hi' | 'en'): T | undefined {
  const ordered = rows.filter((r) => keys.includes(r.key)).sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
  return ordered.find((r) => r.locale === locale) ?? ordered.find((r) => r.locale === 'en') ?? ordered[0];
}

/** Exam-syllabus-scoped concept graph — cross-cutting per-exam tags, not a
 *  node in any one course's Subject→Chapter→Topic tree, so this deliberately
 *  isn't part of the Course Studio curriculum-authoring flow. */
@Injectable()
export class ConceptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private toView(row: { _count: { lessons: number; questions: number } } & Omit<ConceptView, 'lessonCount' | 'questionCount'>): ConceptView {
    const { _count, ...c } = row;
    return { ...c, lessonCount: _count.lessons, questionCount: _count.questions };
  }

  /** An exam can belong to one institute, and its concepts with it. */
  private async ownConcept(principal: Principal, id: string) {
    const concept = await this.prisma.concept.findFirst({ where: { id, exam: ownOrShared(principal) } });
    if (!concept) throw AppError.notFound('Concept not found.');
    return concept;
  }

  private ownLesson(principal: Principal, id: string) {
    return this.prisma.lesson.findFirst({ where: { id, topic: { chapter: { subject: { course: ownOrShared(principal) } } } }, select: { id: true } });
  }

  private ownQuestion(principal: Principal, id: string) {
    return this.prisma.question.findFirst({ where: { id, subject: { course: ownOrShared(principal) } }, select: { id: true } });
  }

  async list(principal: Principal, examId: string): Promise<ConceptView[]> {
    // A missing examId must not silently fall through to Prisma treating
    // `where: { examId: undefined }` as "no filter" — that would return the
    // entire concept graph across every exam instead of failing cleanly.
    if (!examId) throw AppError.notFound('examId is required.');
    const rows = await this.prisma.concept.findMany({
      where: { examId, exam: ownOrShared(principal) },
      orderBy: { sequence: 'asc' },
      include: { _count: { select: { lessons: true, questions: true } } },
    });
    return rows.map((r) => this.toView(r));
  }

  async create(principal: Principal, dto: UpsertConcept): Promise<ConceptView> {
    const exam = await this.prisma.exam.findUnique({ where: { id: dto.examId } });
    if (!exam) throw AppError.notFound('Exam not found.');
    notOtherInstitutes(principal, exam.orgId, 'Exam');
    if (dto.parentConceptId) {
      const parent = await this.prisma.concept.findUnique({ where: { id: dto.parentConceptId } });
      if (!parent || parent.examId !== dto.examId) throw AppError.notFound('Parent concept not found for this exam.');
    }
    const concept = await this.prisma.concept.create({
      data: { ...dto, parentConceptId: dto.parentConceptId ?? null },
      include: { _count: { select: { lessons: true, questions: true } } },
    });
    await this.audit.record({ actorUserId: principal.userId, action: 'concept.created', targetType: 'Concept', targetId: concept.id, result: 'SUCCESS', after: { code: concept.code } });
    return this.toView(concept);
  }

  async update(principal: Principal, id: string, dto: Partial<UpsertConcept>): Promise<ConceptView> {
    const existing = await this.ownConcept(principal, id);
    if (dto.examId && dto.examId !== existing.examId) {
      const exam = await this.prisma.exam.findFirst({ where: { id: dto.examId, ...ownOrShared(principal) }, select: { id: true } });
      if (!exam) throw AppError.notFound('Exam not found.');
    }
    if (dto.parentConceptId !== undefined && dto.parentConceptId !== null) {
      if (dto.parentConceptId === id) throw AppError.conflict('A concept cannot be its own parent.');
      const parent = await this.prisma.concept.findUnique({ where: { id: dto.parentConceptId } });
      const examId = dto.examId ?? existing.examId;
      if (!parent || parent.examId !== examId) throw AppError.notFound('Parent concept not found for this exam.');
    }
    const concept = await this.prisma.concept.update({
      where: { id },
      data: dto,
      include: { _count: { select: { lessons: true, questions: true } } },
    });
    await this.audit.record({ actorUserId: principal.userId, action: 'concept.updated', targetType: 'Concept', targetId: id, result: 'SUCCESS', after: dto });
    return this.toView(concept);
  }

  async remove(principal: Principal, id: string): Promise<{ ok: true }> {
    await this.ownConcept(principal, id);
    const childCount = await this.prisma.concept.count({ where: { parentConceptId: id } });
    if (childCount > 0) throw AppError.conflict('Delete or reparent this concept’s child concepts first.');
    await this.prisma.concept.delete({ where: { id } });
    await this.audit.record({ actorUserId: principal.userId, action: 'concept.deleted', targetType: 'Concept', targetId: id, result: 'SUCCESS' });
    return { ok: true };
  }

  /** Backs the admin UI's "linked lessons" list — lets an admin see (and then
   *  detach) exactly which lessons a concept is tagged to, not just a count. */
  async listLessonLinks(principal: Principal, conceptId: string): Promise<ConceptLessonLink[]> {
    await this.ownConcept(principal, conceptId);
    const links = await this.prisma.lessonConcept.findMany({
      where: { conceptId, lesson: { topic: { chapter: { subject: { course: ownOrShared(principal) } } } } },
      include: { lesson: { include: { currentVersion: true } } },
    });
    return links.map((l) => ({
      lessonId: l.lessonId,
      titleHi: l.lesson.currentVersion?.titleHi ?? l.lessonId,
      titleEn: l.lesson.currentVersion?.titleEn ?? l.lessonId,
    }));
  }

  async listQuestionLinks(principal: Principal, conceptId: string): Promise<ConceptQuestionLink[]> {
    await this.ownConcept(principal, conceptId);
    const links = await this.prisma.questionConcept.findMany({
      where: { conceptId, question: { subject: { course: ownOrShared(principal) } } },
      include: { question: { include: { currentVersion: true } } },
    });
    return links.map((l) => ({
      questionId: l.questionId,
      textHi: l.question.currentVersion?.textHi ?? null,
      textEn: l.question.currentVersion?.textEn ?? null,
    }));
  }

  /** Typeahead search backing the Link-lesson picker — lesson ids are raw
   *  UUIDs never otherwise shown anywhere in the admin UI, so staff search by
   *  title instead of needing to already have one. Scoped to the concept's
   *  exam via topic -> chapter -> subject -> course. */
  async searchLessons(principal: Principal, examId: string, q: string): Promise<ConceptLessonSearchResult[]> {
    const query = q.trim();
    if (!examId || query.length < 2) return [];
    const rows = await this.prisma.lesson.findMany({
      where: {
        deletedAt: null,
        topic: { chapter: { subject: { course: { examId, ...ownOrShared(principal) } } } },
        currentVersion: { OR: [{ titleHi: { contains: query, mode: 'insensitive' } }, { titleEn: { contains: query, mode: 'insensitive' } }] },
      },
      take: 20,
      include: { currentVersion: true, topic: { include: { chapter: { include: { subject: { include: { course: true } } } } } } },
    });
    return rows
      .filter((l) => l.currentVersion)
      .map((l) => ({
        id: l.id,
        titleHi: l.currentVersion!.titleHi,
        titleEn: l.currentVersion!.titleEn,
        courseTitleHi: l.topic.chapter.subject.course.titleHi,
        courseTitleEn: l.topic.chapter.subject.course.titleEn,
      }));
  }

  /** Same idea as searchLessons() but for questions — scoped via subject -> course. */
  async searchQuestions(principal: Principal, examId: string, q: string): Promise<ConceptQuestionSearchResult[]> {
    const query = q.trim();
    if (!examId || query.length < 2) return [];
    const rows = await this.prisma.question.findMany({
      where: {
        deletedAt: null,
        subject: { course: { examId, ...ownOrShared(principal) } },
        currentVersion: { OR: [{ textHi: { contains: query, mode: 'insensitive' } }, { textEn: { contains: query, mode: 'insensitive' } }] },
      },
      take: 20,
      include: { currentVersion: true },
    });
    return rows
      .filter((row) => row.currentVersion)
      .map((row) => ({ id: row.id, textHi: row.currentVersion!.textHi, textEn: row.currentVersion!.textEn }));
  }

  async attachLesson(principal: Principal, conceptId: string, lessonId: string): Promise<{ ok: true }> {
    const [, lesson] = await Promise.all([
      this.ownConcept(principal, conceptId),
      this.ownLesson(principal, lessonId),
    ]);
    if (!lesson) throw AppError.notFound('Lesson not found.');
    await this.prisma.lessonConcept.upsert({
      where: { lessonId_conceptId: { lessonId, conceptId } },
      create: { lessonId, conceptId },
      update: {},
    });
    await this.audit.record({ actorUserId: principal.userId, action: 'concept.lesson_linked', targetType: 'Concept', targetId: conceptId, result: 'SUCCESS', after: { lessonId } });
    return { ok: true };
  }

  async detachLesson(principal: Principal, conceptId: string, lessonId: string): Promise<{ ok: true }> {
    await this.ownConcept(principal, conceptId);
    if (!(await this.ownLesson(principal, lessonId))) throw AppError.notFound('Lesson not found.');
    await this.prisma.lessonConcept.deleteMany({ where: { conceptId, lessonId } });
    await this.audit.record({ actorUserId: principal.userId, action: 'concept.lesson_unlinked', targetType: 'Concept', targetId: conceptId, result: 'SUCCESS', after: { lessonId } });
    return { ok: true };
  }

  async attachQuestion(principal: Principal, conceptId: string, questionId: string): Promise<{ ok: true }> {
    const [, question] = await Promise.all([
      this.ownConcept(principal, conceptId),
      this.ownQuestion(principal, questionId),
    ]);
    if (!question) throw AppError.notFound('Question not found.');
    await this.prisma.questionConcept.upsert({
      where: { questionId_conceptId: { questionId, conceptId } },
      create: { questionId, conceptId },
      update: {},
    });
    await this.audit.record({ actorUserId: principal.userId, action: 'concept.question_linked', targetType: 'Concept', targetId: conceptId, result: 'SUCCESS', after: { questionId } });
    return { ok: true };
  }

  async detachQuestion(principal: Principal, conceptId: string, questionId: string): Promise<{ ok: true }> {
    await this.ownConcept(principal, conceptId);
    if (!(await this.ownQuestion(principal, questionId))) throw AppError.notFound('Question not found.');
    await this.prisma.questionConcept.deleteMany({ where: { conceptId, questionId } });
    await this.audit.record({ actorUserId: principal.userId, action: 'concept.question_unlinked', targetType: 'Concept', targetId: conceptId, result: 'SUCCESS', after: { questionId } });
    return { ok: true };
  }

  /** Public, unauthenticated syllabus page (AT-01) — every published lesson
   *  linked to a concept is listed by title (no per-visitor entitlement
   *  check: the lesson page itself enforces access when actually opened),
   *  and nothing about any one student is ever included here. */
  async publicSyllabus(examId: string): Promise<PublicSyllabusView> {
    if (!examId) throw AppError.notFound('examId is required.');
    const concepts = await this.prisma.concept.findMany({
      where: { examId },
      orderBy: { sequence: 'asc' },
      select: { id: true, parentConceptId: true, code: true, nameHi: true, nameEn: true, syllabusVersion: true, updatedAt: true },
    });
    if (concepts.length === 0) return { examId, syllabusAvailable: false, latestSyllabusVersion: null, lastUpdatedAt: null, totalConcepts: 0, concepts: [] };

    const conceptIds = concepts.map((c) => c.id);
    const links = await this.prisma.lessonConcept.findMany({
      where: { conceptId: { in: conceptIds } },
      select: { conceptId: true, lesson: { select: { id: true, currentVersion: { select: { titleHi: true, titleEn: true, status: true } } } } },
    });
    const lessonsByConcept = new Map<string, PublicSyllabusNode['lessons']>();
    for (const l of links) {
      if (l.lesson.currentVersion?.status !== 'PUBLISHED') continue;
      const list = lessonsByConcept.get(l.conceptId) ?? [];
      list.push({ lessonId: l.lesson.id, titleHi: l.lesson.currentVersion.titleHi, titleEn: l.lesson.currentVersion.titleEn });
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
    const toNode = (c: (typeof concepts)[number]): PublicSyllabusNode => ({
      id: c.id,
      code: c.code,
      nameHi: c.nameHi,
      nameEn: c.nameEn,
      syllabusVersion: c.syllabusVersion,
      lessons: lessonsByConcept.get(c.id) ?? [],
      children: (byParent.get(c.id) ?? []).map(toNode),
    });

    const latestSyllabusVersion = concepts.reduce<string | null>((latest, c) => {
      if (!c.syllabusVersion) return latest;
      return !latest || c.syllabusVersion > latest ? c.syllabusVersion : latest;
    }, null);
    const lastUpdatedAt = concepts.reduce<Date | null>((latest, c) => (!latest || c.updatedAt > latest ? c.updatedAt : latest), null);

    return {
      examId,
      syllabusAvailable: true,
      latestSyllabusVersion,
      lastUpdatedAt: lastUpdatedAt ? lastUpdatedAt.toISOString() : null,
      totalConcepts: concepts.length,
      concepts: roots.map(toNode),
    };
  }

  /** Exam ids that have at least one concept — drives the sitemap, which
   *  must only list /exams/:id/syllabus once there's real content there.
   *  `includeCheckedDrafts` additionally lists exams with no concepts of
   *  RajyaRank's own but a checked AI draft (OL-12 follow-up), gated by the
   *  caller on the tutor_syllabus flag.
   *  `topics` is how many the page shows in its own language: RajyaRank's own
   *  concepts have both names, a draft has only the language it was written
   *  in. The website keeps short syllabuses out of search (IX-03). */
  async syllabusExams(includeCheckedDrafts = false): Promise<SyllabusExamRow[]> {
    const rows = await this.prisma.concept.groupBy({ by: ['examId'], where: { exam: NOT_SCHOOL_EXAM }, _max: { updatedAt: true }, _count: { _all: true } });
    const byExam = new Map(
      rows.map((r) => [r.examId, { updatedAt: r._max.updatedAt?.toISOString() ?? null, topics: { hi: r._count._all, en: r._count._all } }]),
    );
    if (includeCheckedDrafts) {
      const checked = await this.prisma.syllabusLibrary.findMany({ where: { checkedAt: { not: null } }, select: { key: true, locale: true, topics: true, checkedAt: true } });
      if (checked.length > 0) {
        const exams = await this.prisma.exam.findMany({ where: { ...NOT_SCHOOL_EXAM, id: { notIn: [...byExam.keys()] } }, select: { id: true, code: true, nameHi: true, nameEn: true } });
        for (const e of exams) {
          const keys = libraryKeyCandidates(e);
          const drafts = { hi: pickDraft(checked, keys, 'hi'), en: pickDraft(checked, keys, 'en') };
          if (!drafts.hi || !drafts.en) continue;
          const count = (l: 'hi' | 'en') => (drafts[l]!.locale === l && Array.isArray(drafts[l]!.topics) ? (drafts[l]!.topics as unknown[]).length : 0);
          const newest = Math.max(drafts.hi.checkedAt!.getTime(), drafts.en.checkedAt!.getTime());
          byExam.set(e.id, { updatedAt: new Date(newest).toISOString(), topics: { hi: count('hi'), en: count('en') } });
        }
      }
    }
    return [...byExam].map(([id, row]) => ({ id, ...row }));
  }

  /** A checked AI-drafted syllabus for an exam RajyaRank has none of its
   *  own concepts for yet (OL-12 follow-up) — null when no draft was ever
   *  kept for this exam, or none of its kept drafts are checked. The draft
   *  in `locale` is preferred, so a Hindi page doesn't show English topics
   *  when there is a Hindi draft. */
  async checkedAiDraftFor(examId: string, locale: 'hi' | 'en' = 'en'): Promise<PublicCheckedSyllabus | null> {
    const exam = await this.prisma.exam.findUnique({ where: { id: examId }, select: { code: true, nameHi: true, nameEn: true } });
    if (!exam) return null;
    const candidates = libraryKeyCandidates(exam);
    if (candidates.length === 0) return null;
    const rows = await this.prisma.syllabusLibrary.findMany({ where: { key: { in: candidates }, checkedAt: { not: null } } });
    const best = pickDraft(rows, candidates, locale);
    if (!best) return null;
    return {
      title: best.title,
      locale: best.locale === 'hi' ? 'hi' : 'en',
      source: best.source === 'AI' ? 'AI' : 'OFFICIAL',
      sourceTitle: best.sourceTitle,
      sourceUrl: best.sourceUrl,
      builtAt: best.builtAt.toISOString(),
      checkedAt: best.checkedAt!.toISOString(),
      topics: best.topics as unknown as SyllabusTopic[],
    };
  }

  /** Admin "syllabus coverage" summary (AT-01 item 8) — one row per exam
   *  that has any concepts at all, showing how many still have no lesson
   *  linked, so an authoring gap is visible without opening every exam's
   *  Concept Graph by hand. */
  async coverageByExam(principal: Principal): Promise<ExamSyllabusCoverage[]> {
    const concepts = await this.prisma.concept.findMany({
      where: { exam: ownOrShared(principal) },
      select: { id: true, examId: true, exam: { select: { nameHi: true, nameEn: true } }, _count: { select: { lessons: true } } },
    });
    const byExam = new Map<string, { nameHi: string; nameEn: string; conceptCount: number; conceptsWithNoLessonCount: number }>();
    for (const c of concepts) {
      const entry = byExam.get(c.examId) ?? { nameHi: c.exam.nameHi, nameEn: c.exam.nameEn, conceptCount: 0, conceptsWithNoLessonCount: 0 };
      entry.conceptCount += 1;
      if (c._count.lessons === 0) entry.conceptsWithNoLessonCount += 1;
      byExam.set(c.examId, entry);
    }
    return [...byExam.entries()]
      .map(([examId, v]) => ({ examId, ...v }))
      .sort((a, b) => b.conceptsWithNoLessonCount - a.conceptsWithNoLessonCount);
  }
}
