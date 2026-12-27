import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { examTitle, type AskedExam, type AskedExamsView } from '@rajyarank/contracts';
import { EXAM_NAMES, examKey, examKeys } from '../catalogue/exam-match';
import { NOT_SCHOOL_EXAM } from '../catalogue/school-courses';
import { AppError } from '../common/errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { classIn } from './own-syllabus';

const SHOWN = 100;
/** Demo institutes aren't real demand. */
const REAL_STUDENT: Prisma.UserWhereInput = { kind: 'STUDENT', deletedAt: null, OR: [{ orgId: null }, { org: { isDemo: false } }] };

/** Exams students study for that have no RajyaRank syllabus (OL-09), so the
 *  content team knows which page to publish next. Holds no student's name. */
@Injectable()
export class AskedExamsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(p: Principal): Promise<AskedExamsView> {
    if (!p.isSuperAdmin) throw AppError.permissionDenied('Super Admin only.');
    const [goals, saved, exams, covered, library] = await Promise.all([
      this.prisma.studentProfile.findMany({
        where: { user: REAL_STUDENT, OR: [{ customExamName: { not: null } }, { targetExam: { ...NOT_SCHOOL_EXAM, orgId: null } }] },
        select: { userId: true, customExamName: true, targetExamId: true },
      }),
      this.prisma.syllabusDraft.findMany({ where: { status: 'SAVED', source: { in: ['OFFICIAL', 'AI'] }, student: REAL_STUDENT }, distinct: ['studentId', 'title'], select: { studentId: true, title: true } }),
      this.prisma.exam.findMany({ where: { ...NOT_SCHOOL_EXAM, orgId: null }, select: EXAM_NAMES }),
      this.prisma.concept.groupBy({ by: ['examId'] }),
      this.prisma.syllabusLibrary.findMany({ select: { title: true, sourceUrl: true, checkedAt: true } }),
    ]);

    const hasSyllabus = new Set(covered.map((c) => c.examId));
    const examById = new Map(exams.map((e) => [e.id, e]));
    const examByKey = new Map(exams.flatMap((e) => examKeys(e).map((k) => [k, e] as const)));
    const found = new Map<string, { examId: string | null; students: Set<string>; names: Map<string, number> }>();
    const count = (studentId: string, name: string, exam = examByKey.get(examKey(name))) => {
      if (exam && hasSyllabus.has(exam.id)) return;
      const key = exam?.id ?? examKey(name);
      // A school class isn't an exam, and nobody's email or number belongs here.
      if (!key || (!exam && (classIn(name) || /@|\p{Nd}{6,}/u.test(name)))) return;
      const entry = found.get(key) ?? { examId: exam?.id ?? null, students: new Set(), names: new Map() };
      found.set(key, entry);
      entry.students.add(studentId);
      const shown = exam ? examTitle(exam, false) : name.replace(/\s+/g, ' ').trim();
      entry.names.set(shown, (entry.names.get(shown) ?? 0) + 1);
    };
    for (const g of goals) {
      const exam = g.targetExamId ? examById.get(g.targetExamId) : undefined;
      if (g.customExamName) count(g.userId, g.customExamName);
      else if (exam) count(g.userId, '', exam);
    }
    for (const d of saved) count(d.studentId, d.title);

    const kept = new Map(library.map((l) => [examByKey.get(examKey(l.title))?.id ?? examKey(l.title), l]));
    const rows = [...found]
      .map(([key, e]): AskedExam => {
        const own = kept.get(key);
        return {
          name: [...e.names].sort((a, b) => b[1] - a[1])[0]![0],
          students: e.students.size,
          examId: e.examId,
          kept: own ? { sourceUrl: own.sourceUrl, checked: !!own.checkedAt } : null,
        };
      })
      .sort((a, b) => b.students - a.students || a.name.localeCompare(b.name));
    return { exams: rows.slice(0, SHOWN), more: Math.max(0, rows.length - SHOWN) };
  }
}
