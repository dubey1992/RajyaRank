import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { OVERSIGHT_PAGE, type ContentStatus, type OversightPage, type OversightTestDetail, type OversightTestRow, type OversightTestsQuery, type TestTypeValue } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { CSV_START, EXPORT_BATCH, FINISHED, INSTITUTE, INSTITUTE_SELECT, csvDate, csvLine, instituteOf, ofInstitute, toInstitute, type InstituteColumns } from './oversight.util';

interface Row extends InstituteColumns {
  id: string; title_hi: string; title_en: string; type: TestTypeValue; status: ContentStatus | null; version_id: string | null; created_at: Date; published_at: Date | null; questions: number; attempts: number; average: number | null;
}

const FROM = Prisma.sql`FROM tests t LEFT JOIN test_versions v ON v.id = t.current_version_id LEFT JOIN organizations o ON o.id = t.org_id`;
const COLUMNS = Prisma.sql`t.id, t.title_hi, t.title_en, t.type::text AS type, v.id AS version_id, v.status::text AS status, t.created_at, v.published_at, ${INSTITUTE}`;
/** Counted only for the rows shown. Demo students try RajyaRank's own tests
 *  too; they count only in a test of the demo institute itself. */
const withNumbers = (rows: Prisma.Sql) => Prisma.sql`
  SELECT r.*, a.attempts, a.average,
    (SELECT COUNT(*)::int FROM test_sections s JOIN test_questions q ON q.test_section_id = s.id WHERE s.test_version_id = r.version_id) AS questions
  FROM (${rows}) r CROSS JOIN LATERAL (
    SELECT COUNT(*)::int AS attempts, (AVG(COALESCE(x.score, 0) / x.max_score * 100) FILTER (WHERE x.max_score > 0))::float AS average
    FROM test_versions tv JOIN attempts x ON x.test_version_id = tv.id JOIN users u ON u.id = x.student_id LEFT JOIN organizations uo ON uo.id = u.org_id
    WHERE tv.test_id = r.id AND x.status::text IN (${Prisma.join([...FINISHED])}) AND (r.org_demo IS TRUE OR uo.is_demo IS NOT TRUE)
  ) a`;

function matching({ org, status, type }: Omit<OversightTestsQuery, 'page'>): Prisma.Sql {
  const all = [Prisma.sql`t.deleted_at IS NULL`];
  if (org) all.push(ofInstitute(Prisma.sql`t.org_id`, org));
  if (status) all.push(Prisma.sql`v.status::text = ${status}`);
  if (type) all.push(Prisma.sql`t.type::text = ${type}`);
  return Prisma.join(all, ' AND ');
}

const view = (r: Row): OversightTestRow => ({
  id: r.id, titleHi: r.title_hi, titleEn: r.title_en, type: r.type, institute: instituteOf(r), questions: r.questions, status: r.status,
  attempts: r.attempts, averagePercent: r.average === null ? null : Math.round(r.average), createdAt: r.created_at.toISOString(), publishedAt: r.published_at?.toISOString() ?? null,
});

/** All Tests. Reads only. Tests a student made for themselves are kept in
 *  other tables and are not shown. */
@Injectable()
export class OversightTestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: OversightTestsQuery): Promise<OversightPage<OversightTestRow>> {
    const where = matching(query);
    const [rows, [count]] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${withNumbers(Prisma.sql`SELECT ${COLUMNS} ${FROM} WHERE ${where} ORDER BY t.created_at DESC, t.id LIMIT ${OVERSIGHT_PAGE} OFFSET ${(query.page - 1) * OVERSIGHT_PAGE}`)} ORDER BY r.created_at DESC, r.id`,
      this.prisma.$queryRaw<{ total: number; demo: number }[]>`SELECT COUNT(*) FILTER (WHERE o.is_demo IS NOT TRUE)::int AS total, COUNT(*) FILTER (WHERE o.is_demo)::int AS demo ${FROM} WHERE ${where}`,
    ]);
    return { rows: rows.map(view), page: query.page, ...count! };
  }

  async csv(actor: Principal, query: OversightTestsQuery): Promise<AsyncGenerator<string>> {
    const { org = null, status = null, type = null } = query;
    await this.log(actor, 'oversight.tests_exported', 'TestList', null, { org, status, type });
    const { prisma } = this;
    const where = matching(query);
    return (async function* () {
      yield CSV_START + csvLine(['Test', 'Test (Hindi)', 'Type', 'Institute', 'Demo institute', 'Questions', 'Status', 'Attempts', 'Average score (%)', 'Created', 'Published']);
      for (let after = ''; ; ) {
        const rows = await prisma.$queryRaw<Row[]>`${withNumbers(Prisma.sql`SELECT ${COLUMNS} ${FROM} WHERE ${where} AND t.id > ${after} ORDER BY t.id LIMIT ${EXPORT_BATCH}`)} ORDER BY r.id`;
        yield rows.map(view).map((r) => csvLine([r.titleEn, r.titleHi, r.type, r.institute?.name ?? 'RajyaRank', r.institute?.isDemo ? 'Yes' : 'No', r.questions, r.status, r.attempts, r.averagePercent, csvDate(r.createdAt), csvDate(r.publishedAt)])).join('');
        if (rows.length < EXPORT_BATCH) return;
        after = rows.at(-1)!.id;
      }
    })();
  }

  async detail(actor: Principal, id: string, page: number): Promise<OversightTestDetail> {
    const finished = { testVersion: { testId: id }, status: { in: [...FINISHED] } };
    const [[row], test, attempts, total] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${withNumbers(Prisma.sql`SELECT ${COLUMNS} ${FROM} WHERE t.deleted_at IS NULL AND t.id = ${id}`)}`,
      this.prisma.test.findUnique({
        where: { id },
        select: {
          exam: { select: { nameHi: true, nameEn: true } },
          currentVersion: { select: { durationMinutes: true, sections: { orderBy: { sequence: 'asc' }, include: { questions: { orderBy: { sequence: 'asc' }, include: { questionVersion: true } } } } } },
        },
      }),
      this.prisma.attempt.findMany({
        where: finished, orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * OVERSIGHT_PAGE, take: OVERSIGHT_PAGE,
        select: { id: true, score: true, maxScore: true, submittedAt: true, student: { select: { id: true, displayName: true, deletedAt: true, studentProfile: { select: { fullName: true } }, org: { select: INSTITUTE_SELECT } } } },
      }),
      this.prisma.attempt.count({ where: finished }),
    ]);
    if (!row || !test) throw AppError.notFound('Test not found.');
    await this.log(actor, 'oversight.test_opened', 'Test', id, { orgId: row.org_id });
    return {
      ...view(row),
      examHi: test.exam.nameHi,
      examEn: test.exam.nameEn,
      durationMinutes: test.currentVersion?.durationMinutes ?? null,
      sections: (test.currentVersion?.sections ?? []).map((s) => ({
        id: s.id, nameHi: s.nameHi, nameEn: s.nameEn,
        questions: s.questions.map(({ questionVersion: q, ...link }) => ({
          id: link.id, type: q.type, textHi: q.textHi, textEn: q.textEn, marks: link.marks ?? q.marks, negativeMarks: link.negativeMarks ?? q.negativeMarks,
          options: Array.isArray(q.options) ? (q.options as { key: string; hi?: string; en?: string }[]) : [], correctAnswer: q.correctAnswer, explanationHi: q.explanationHi, explanationEn: q.explanationEn,
        })),
      })),
      results: {
        page, total,
        // A deleted student's saved name stays in their profile; don't show it.
        rows: attempts.map(({ student: s, ...a }) => ({
          id: a.id, score: a.score ?? 0, maxScore: a.maxScore, submittedAt: a.submittedAt?.toISOString() ?? null,
          studentId: s.deletedAt ? null : s.id, studentName: s.deletedAt ? null : (s.studentProfile?.fullName ?? s.displayName), institute: toInstitute(s.org),
        })),
      },
    };
  }

  private log(actor: Principal, action: string, targetType: string, targetId: string | null, after: object) {
    return this.audit.record({ actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action, targetType, targetId, result: 'SUCCESS', after });
  }
}
