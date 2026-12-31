import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { OVERSIGHT_PAGE, classLabel, type AccountStatusValue, type AttendanceMark, type OversightChoices, type OversightPage, type OversightStudentDetail, type OversightStudentRow, type OversightStudentsQuery } from '@rajyarank/contracts';
import { AuditService } from '../audit/audit.service';
import { AppError } from '../common/errors/app-error';
import { PrismaService } from '../prisma/prisma.service';
import { PlanStudentsService, maskMobile, planStudentsSql } from '../student-plans/plan-students.service';
import { CSV_START, EXPORT_BATCH, FINISHED, INSTITUTE, INSTITUTE_SELECT, csvDate, csvLine, instituteOf, maskEmail, ofInstitute, toInstitute, type InstituteColumns } from './oversight.util';

interface Row extends InstituteColumns {
  id: string; name: string | null; email: string | null; phone: string | null; status: AccountStatusValue; created_at: Date; last_login_at: Date | null; used_at: Date | null;
  class_level: string | null; exam_hi: string | null; exam_en: string | null;
}

/** `bc` is the course of the student's newest batch: an institute adds
 *  students without asking what they study. */
const FROM = Prisma.sql`
  FROM users u
  LEFT JOIN student_profiles p ON p.user_id = u.id
  LEFT JOIN organizations o ON o.id = u.org_id
  LEFT JOIN exams e ON e.id = p.target_exam_id
  LEFT JOIN LATERAL (
    SELECT c.class_level::text AS class_level, x.id AS exam_id, x.name_hi, x.name_en
    FROM batch_memberships m JOIN batches b ON b.id = m.batch_id JOIN courses c ON c.id = b.course_id JOIN exams x ON x.id = c.exam_id
    WHERE m.student_id = u.id AND m.status = 'ACTIVE' AND b.deleted_at IS NULL ORDER BY m.joined_at DESC, m.id LIMIT 1
  ) bc ON p.class_level IS NULL AND p.target_exam_id IS NULL AND p.custom_exam_name IS NULL`;
/** A deleted account is never listed: its owner asked for it to go. */
const LISTED = Prisma.sql`u.kind = 'STUDENT' AND u.deleted_at IS NULL`;
const COLUMNS = Prisma.sql`u.id, COALESCE(p.full_name, u.display_name) AS name, u.email, u.phone, u.status::text AS status, u.created_at, u.last_login_at, ${INSTITUTE},
  COALESCE(p.class_level, bc.class_level) AS class_level,
  COALESCE(e.name_hi, p.custom_exam_name, CASE WHEN bc.class_level IS NULL THEN bc.name_hi END) AS exam_hi,
  COALESCE(e.name_en, p.custom_exam_name, CASE WHEN bc.class_level IS NULL THEN bc.name_en END) AS exam_en`;
/** Read only for the rows shown, not for every student. */
const withLastUse = (rows: Prisma.Sql) => Prisma.sql`SELECT r.*, (SELECT MAX(l.last_used_at) FROM login_sessions l WHERE l.user_id = r.id) AS used_at FROM (${rows}) r`;

/** The plan filter reads the same rows as the Student plans page. */
function onPlan(plan: string): Prisma.Sql {
  if (plan === 'INSTITUTE') return Prisma.sql`u.org_id IS NOT NULL`;
  const match = plan === 'FREE' ? Prisma.sql`s.status = 'FREE'`
    : plan === 'ENDED' ? Prisma.sql`s.status IN ('FREE_ENDED', 'ENDED')`
      : Prisma.sql`s.status IN ('ACTIVE', 'ENDING', 'GRACE', 'PAYMENT_FAILED') AND s.plan_code = ${plan}`;
  return Prisma.sql`u.id IN (${planStudentsSql()} SELECT s.id FROM s WHERE ${match})`;
}

function matching({ q, org, status, study, plan }: Omit<OversightStudentsQuery, 'page'>): Prisma.Sql {
  const all = [LISTED];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = q.replace(/\D/g, '');
    all.push(Prisma.sql`(p.full_name ILIKE ${like} OR u.display_name ILIKE ${like} OR u.email ILIKE ${like} ${digits.length >= 4 ? Prisma.sql`OR u.phone LIKE ${`%${digits}%`}` : Prisma.empty})`);
  }
  if (org) all.push(ofInstitute(Prisma.sql`u.org_id`, org));
  if (status) all.push(Prisma.sql`u.status::text = ${status}`);
  if (study?.startsWith('class:')) all.push(Prisma.sql`COALESCE(p.class_level, bc.class_level) = ${study.slice(6)}`);
  else if (study === 'exam:OTHER') all.push(Prisma.sql`p.target_exam_id IS NULL AND p.custom_exam_name IS NOT NULL`);
  else if (study) all.push(Prisma.sql`COALESCE(p.target_exam_id, CASE WHEN bc.class_level IS NULL THEN bc.exam_id END) = ${study.slice(5)}`);
  if (plan) all.push(onPlan(plan));
  return Prisma.join(all, ' AND ');
}

const later = (a: Date | null, b: Date | null) => (a && b ? (a > b ? a : b) : (a ?? b));
const view = (r: Row): OversightStudentRow => ({
  id: r.id, name: r.name, email: maskEmail(r.email), phone: maskMobile(r.phone), institute: instituteOf(r),
  classLevel: r.class_level, exam: r.exam_en || r.exam_hi ? { nameHi: r.exam_hi ?? r.exam_en!, nameEn: r.exam_en ?? r.exam_hi! } : null,
  status: r.status, joinedAt: r.created_at.toISOString(), lastActiveAt: later(r.last_login_at, r.used_at)?.toISOString() ?? null,
});

/** All Students. Reads only. Tutor chats, photos, passwords and codes are
 *  never selected here, so they can't reach the page. */
@Injectable()
export class OversightStudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlanStudentsService,
  ) {}

  /** What the filters on both pages offer. */
  async choices(): Promise<OversightChoices> {
    const [institutes, exams, plans] = await Promise.all([
      this.prisma.organization.findMany({ select: INSTITUTE_SELECT, orderBy: { name: 'asc' } }),
      this.prisma.exam.findMany({
        where: { OR: [{ students: { some: {} } }, { courses: { some: { classLevel: null, batches: { some: { memberships: { some: {} } } } } } }] },
        select: { id: true, nameHi: true, nameEn: true, organization: { select: { name: true } } },
        orderBy: { nameEn: 'asc' },
      }),
      this.prisma.studentSubscriptionPlan.findMany({ where: { code: { not: 'FREE' } }, select: { code: true, nameHi: true, nameEn: true }, orderBy: { sequence: 'asc' } }),
    ]);
    return { institutes: institutes.map((o) => toInstitute(o)!), exams: exams.map(({ organization, ...e }) => ({ ...e, instituteName: organization?.name ?? null })), plans };
  }

  async list(query: OversightStudentsQuery): Promise<OversightPage<OversightStudentRow>> {
    const where = matching(query);
    const [rows, [count]] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${withLastUse(Prisma.sql`SELECT ${COLUMNS} ${FROM} WHERE ${where} ORDER BY u.created_at DESC, u.id LIMIT ${OVERSIGHT_PAGE} OFFSET ${(query.page - 1) * OVERSIGHT_PAGE}`)} ORDER BY r.created_at DESC, r.id`,
      this.prisma.$queryRaw<{ total: number; demo: number }[]>`SELECT COUNT(*) FILTER (WHERE o.is_demo IS NOT TRUE)::int AS total, COUNT(*) FILTER (WHERE o.is_demo)::int AS demo ${FROM} WHERE ${where}`,
    ]);
    return { rows: rows.map(view), page: query.page, ...count! };
  }

  /** The filtered list as CSV, with the same hidden mobile numbers and emails. */
  async csv(actor: Principal, query: OversightStudentsQuery): Promise<AsyncGenerator<string>> {
    const { q, org = null, status = null, study = null, plan = null } = query;
    // The search text can be a student's own details, so only that there was one.
    await this.log(actor, 'oversight.students_exported', 'StudentList', null, { org, status, study, plan, searched: Boolean(q) });
    const { prisma } = this;
    const where = matching(query);
    return (async function* () {
      yield CSV_START + csvLine(['Name', 'Email', 'Mobile', 'Institute', 'Demo institute', 'Class', 'Exam', 'Status', 'Joined', 'Last active']);
      for (let after = ''; ; ) {
        const rows = await prisma.$queryRaw<Row[]>`${withLastUse(Prisma.sql`SELECT ${COLUMNS} ${FROM} WHERE ${where} AND u.id > ${after} ORDER BY u.id LIMIT ${EXPORT_BATCH}`)} ORDER BY r.id`;
        yield rows.map(view).map((r) => csvLine([r.name, r.email, r.phone, r.institute?.name ?? '', r.institute?.isDemo ? 'Yes' : 'No', r.classLevel && classLabel(r.classLevel, false), r.exam?.nameEn ?? '', r.status, csvDate(r.joinedAt), csvDate(r.lastActiveAt)])).join('');
        if (rows.length < EXPORT_BATCH) return;
        after = rows.at(-1)!.id;
      }
    })();
  }

  async detail(actor: Principal, id: string, page: number): Promise<OversightStudentDetail> {
    const finished = { studentId: id, status: { in: [...FINISHED] } };
    const [[row], user, counts, recent, attempts, attemptCount, plan] = await Promise.all([
      this.prisma.$queryRaw<Row[]>`${withLastUse(Prisma.sql`SELECT ${COLUMNS} ${FROM} WHERE ${LISTED} AND u.id = ${id}`)}`,
      this.prisma.user.findUnique({
        where: { id },
        select: {
          email: true, phone: true, locale: true,
          studentProfile: { select: { board: true, collegeCourse: true, qualification: true, isMinor: true, dateOfBirth: true, state: { select: { nameHi: true, nameEn: true } } } },
          entitlements: {
            where: { product: { kind: { in: ['COURSE', 'BUNDLE', 'TEST_SERIES'] } } }, orderBy: { startsAt: 'desc' },
            select: { id: true, status: true, startsAt: true, endsAt: true, product: { select: { titleHi: true, titleEn: true, course: { select: { titleHi: true, titleEn: true } } } } },
          },
          batchMemberships: { orderBy: { joinedAt: 'desc' }, select: { id: true, status: true, joinedAt: true, batch: { select: { nameHi: true, nameEn: true, course: { select: { titleHi: true, titleEn: true } } } } } },
          studentSubscription: { select: { currentPeriodEnd: true, plan: { select: { nameHi: true, nameEn: true, priceMonthlyMinor: true } } } },
        },
      }),
      this.prisma.attendanceRecord.groupBy({ by: ['status'], where: { studentId: id }, _count: { _all: true } }),
      this.prisma.attendanceRecord.findMany({
        where: { studentId: id }, orderBy: { session: { startsAt: 'desc' } }, take: 20,
        select: { id: true, status: true, session: { select: { startsAt: true, batch: { select: { nameHi: true, nameEn: true } } } } },
      }),
      this.prisma.attempt.findMany({
        where: finished, orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * OVERSIGHT_PAGE, take: OVERSIGHT_PAGE,
        select: { id: true, score: true, maxScore: true, submittedAt: true, testVersion: { select: { test: { select: { id: true, titleHi: true, titleEn: true, type: true } } } } },
      }),
      this.prisma.attempt.count({ where: finished }),
      this.plans.row(id),
    ]);
    if (!row || !user) throw AppError.notFound('Student not found.');
    // Written before anything is shown, so nobody can look without a record.
    await this.log(actor, 'oversight.student_opened', 'User', id, { orgId: row.org_id });

    const now = new Date();
    const profile = user.studentProfile;
    const own = user.studentSubscription;
    const marks: Record<AttendanceMark, number> = { PRESENT: 0, ABSENT: 0, LATE: 0, LEAVE: 0 };
    for (const c of counts) marks[c.status] = c._count._all;
    return {
      ...view(row),
      email: user.email,
      phone: user.phone,
      profile: {
        stateHi: profile?.state?.nameHi ?? null, stateEn: profile?.state?.nameEn ?? null, board: profile?.board ?? null, collegeCourse: profile?.collegeCourse ?? null,
        qualification: profile?.qualification ?? null, isMinor: profile?.isMinor || (profile?.dateOfBirth ? false : null), language: user.locale,
      },
      courses: user.entitlements.map((e) => ({
        id: e.id, titleHi: (e.product.course ?? e.product).titleHi, titleEn: (e.product.course ?? e.product).titleEn,
        active: e.status === 'ACTIVE' && (!e.endsAt || e.endsAt > now), startsAt: e.startsAt.toISOString(), endsAt: e.endsAt?.toISOString() ?? null,
      })),
      batches: user.batchMemberships.map((m) => ({
        id: m.id, nameHi: m.batch.nameHi, nameEn: m.batch.nameEn, courseHi: m.batch.course.titleHi, courseEn: m.batch.course.titleEn, status: m.status, joinedAt: m.joinedAt.toISOString(),
      })),
      attendance: { counts: marks, recent: recent.map((a) => ({ id: a.id, status: a.status, startsAt: a.session.startsAt.toISOString(), batchHi: a.session.batch.nameHi, batchEn: a.session.batch.nameEn })) },
      tests: {
        page, total: attemptCount,
        rows: attempts.map((a) => ({ id: a.id, score: a.score ?? 0, maxScore: a.maxScore, submittedAt: a.submittedAt?.toISOString() ?? null, testId: a.testVersion.test.id, titleHi: a.testVersion.test.titleHi, titleEn: a.testVersion.test.titleEn, type: a.testVersion.test.type })),
      },
      plan: plan && { plan: plan.plan, status: plan.status, endsAt: plan.endsAt, autopay: plan.autopay },
      ownPlan: row.org_id && own?.currentPeriodEnd && own.currentPeriodEnd > now && own.plan.priceMonthlyMinor > 0
        ? { nameHi: own.plan.nameHi, nameEn: own.plan.nameEn, endsAt: own.currentPeriodEnd.toISOString() } : null,
    };
  }

  private log(actor: Principal, action: string, targetType: string, targetId: string | null, after: object) {
    return this.audit.record({ actorUserId: actor.userId, actorRole: actor.roleKeys.join(','), action, targetType, targetId, result: 'SUCCESS', after });
  }
}
