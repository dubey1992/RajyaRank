/**
 * All Students and All Tests: who may read them, the filters and paging, a
 * suspended and a demo institute, a deleted student, what is hidden, what is
 * logged, and the switch. The real API and database run.
 *
 * Leaves its own rows behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration super-admin-oversight.
 */
// Ten sign-ins a minute per address is the real limit; this file and the one before it can pass that together.
process.env.AUTH_DEV_SKIP_RATE_LIMIT = 'true';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { OversightChoices, OversightPage, OversightStudentDetail, OversightStudentRow, OversightTestDetail, OversightTestRow } from '@rajyarank/contracts';
import type { RoleKey } from '@rajyarank/auth';
import request from 'supertest';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `ovs${randomUUID().slice(0, 8)}`;
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);
let app: INestApplication;
let admin: { userId: string; call: Call };
let org: Record<'a' | 'suspended' | 'demo', string>;
let student: Record<'riya' | 'solo' | 'halted' | 'demo' | 'gone', string>;
let tests: Record<'a' | 'demo' | 'ours' | 'deleted', string>;
let exam: { id: string };
let phoneEnd: string;
let signInWasOn = false;

async function setSwitch(enabled: boolean, key = 'super_admin_oversight') {
  await prisma.featureFlag.upsert({ where: { key }, create: { key, enabled }, update: { enabled } });
  (app.get(FeatureFlagsService) as unknown as { loadedAt: number }).loadedAt = 0; // don't wait for the 15-second cache
}
const get = async <T>(path: string): Promise<T> => {
  const res = await admin.call('get', `admin/oversight/${path}`);
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
};
const students = (query: string) => get<OversightPage<OversightStudentRow>>(`students?${query}`);
const names = (p: OversightPage<OversightStudentRow>) => p.rows.map((r) => r.name).sort();
const logged = (action: string, targetId?: string) => prisma.auditLog.findMany({ where: { action, actorUserId: admin.userId, ...(targetId ? { targetId } : {}) }, orderBy: { createdAt: 'desc' } });

async function addStudent(name: string, orgId: string | null, more: object = {}, profile: object = {}) {
  const user = await prisma.user.create({
    data: {
      kind: 'STUDENT', status: 'ACTIVE', email: `${tag}-${name}@example.com`, displayName: `${tag} ${name}`, orgId, passwordHash: `${tag}-secret-hash`,
      studentProfile: { create: { fullName: `${tag} ${name}`, ...profile } }, ...more,
    },
  });
  return user.id;
}
async function addTest(name: string, orgId: string | null, more: object = {}) {
  const question = await prisma.question.findFirstOrThrow({ where: { currentVersionId: { not: null } } });
  const test = await prisma.test.create({ data: { examId: exam.id, orgId, type: 'CHAPTER', titleHi: `${tag} ${name} हिंदी`, titleEn: `${tag} ${name}`, createdBy: 'x', ...more } });
  const version = await prisma.testVersion.create({
    data: { testId: test.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy: 'x', publishedAt: new Date(), sections: { create: { nameHi: 'खंड', nameEn: 'Section', questions: { create: { questionVersionId: question.currentVersionId!, marks: 2 } } } } },
  });
  await prisma.test.update({ where: { id: test.id }, data: { currentVersionId: version.id } });
  return test.id;
}
async function attempt(testId: string, studentId: string, score: number, status: 'SUBMITTED' | 'IN_PROGRESS' = 'SUBMITTED') {
  const { currentVersionId } = await prisma.test.findUniqueOrThrow({ where: { id: testId } });
  await prisma.attempt.create({ data: { studentId, testVersionId: currentVersionId!, status, score, maxScore: 10, expiresAt: new Date(), submittedAt: status === 'SUBMITTED' ? new Date() : null } });
}

beforeAll(async () => {
  app = await startApi();
  await setSwitch(true);
  signInWasOn = await app.get(FeatureFlagsService).isOn('sign_in_options');
  await setSwitch(true, 'sign_in_options'); // the student below signs in with an email code
  admin = await signInStaff(app, prisma, `${tag}-super@example.com`, 'SUPER_ADMIN', null);
  exam = await prisma.exam.findFirstOrThrow({ where: { orgId: null } });
  const [a, b, c] = [await institute(prisma, `${tag}-A`), await institute(prisma, `${tag}-B`), await institute(prisma, `${tag}-C`)];
  org = { a: a.id, suspended: b.id, demo: c.id };
  await prisma.organization.update({ where: { id: b.id }, data: { status: 'SUSPENDED' } });
  await prisma.organization.update({ where: { id: c.id }, data: { isDemo: true } });

  phoneEnd = String(Date.now()).slice(-8);
  const riya = await addStudent('riya', a.id, { phone: `+9198${phoneEnd}`, lastLoginAt: ago(5) });
  const solo = await addStudent('solo', null, { status: 'SUSPENDED', studentFreeDays: { create: { startsAt: ago(1), endsAt: ago(-20) } } }, { classLevel: '7', isMinor: true });
  const halted = await addStudent('halted', b.id, {}, { targetExamId: exam.id });
  const demo = await addStudent('demo', c.id);
  const gone = await addStudent('gone', a.id, { deletedAt: new Date(), status: 'DISABLED', email: null });
  student = { riya, solo, halted, demo, gone };
  await prisma.loginSession.create({ data: { userId: riya, refreshTokenHash: `${tag}-token`, familyId: tag, lastUsedAt: ago(1), expiresAt: ago(-1) } });

  const state = await prisma.state.findFirstOrThrow();
  const course = await prisma.course.create({ data: { code: `${tag}-C`, stateId: state.id, examId: exam.id, titleHi: 'कोर्स', titleEn: `${tag} course`, orgId: a.id } });
  const batch = await prisma.batch.create({ data: { courseId: course.id, orgId: a.id, code: 'B1', nameHi: 'बैच', nameEn: `${tag} batch`, memberships: { create: { studentId: riya } } } });
  await prisma.batchSession.create({ data: { batchId: batch.id, startsAt: ago(2), endsAt: ago(2), attendance: { create: { studentId: riya, status: 'PRESENT' } } } });
  const product = await prisma.product.create({ data: { kind: 'COURSE', courseId: course.id, titleHi: 'कोर्स', titleEn: 'Course', priceMinor: 100 } });
  await prisma.entitlement.create({ data: { userId: riya, productId: product.id, courseId: course.id, source: 'PURCHASE' } });

  tests = { a: await addTest('ta', a.id), demo: await addTest('tdemo', c.id), ours: await addTest('tours', null, { type: 'FULL_MOCK' }), deleted: await addTest('tdel', a.id, { deletedAt: new Date() }) };
  await attempt(tests.a, riya, 8);
  await attempt(tests.a, gone, 4);
  await attempt(tests.a, solo, 0, 'IN_PROGRESS');
  await attempt(tests.ours, riya, 5);
  await attempt(tests.ours, demo, 10);
  await attempt(tests.demo, demo, 9);
}, 120_000);
afterAll(async () => {
  await setSwitch(false);
  await setSwitch(signInWasOn, 'sign_in_options');
  await app.close();
  await prisma.$disconnect();
});

const ROUTES = () => ['choices', 'students', 'students/export', `students/${student.riya}`, 'tests', 'tests/export', `tests/${tests.a}`];

describe('who may read it', () => {
  it.each<RoleKey>(['TEACHER', 'QUESTION_SETTER', 'ACADEMIC_REVIEWER', 'CONTENT_ADMIN', 'SUPPORT_AGENT', 'ACADEMIC_HEAD'])('refuses %s everywhere', async (role) => {
    const { call } = await signInStaff(app, prisma, `${tag}-${role.toLowerCase()}@example.com`, role, role === 'CONTENT_ADMIN' || role === 'SUPPORT_AGENT' ? null : org.a);
    for (const path of ROUTES()) expect([path, (await call('get', `admin/oversight/${path}`)).status]).toEqual([path, 403]);
  });

  it('refuses a role that was given the code on Roles & Permissions', async () => {
    const [role, permission] = [await prisma.role.findUniqueOrThrow({ where: { key: 'ACADEMIC_HEAD' } }), await prisma.permission.findUniqueOrThrow({ where: { code: 'oversight.view' } })];
    const ids = { roleId: role.id, permissionId: permission.id };
    const bump = () => prisma.role.update({ where: { id: role.id }, data: { permVersion: { increment: 1 } } });
    await prisma.rolePermission.create({ data: ids });
    await bump();
    try {
      const { call } = await signInStaff(app, prisma, `${tag}-granted@example.com`, 'ACADEMIC_HEAD', org.a);
      expect((await call('get', 'auth/me')).body.data.permissionCodes).toContain('oversight.view');
      for (const path of ROUTES()) expect([path, (await call('get', `admin/oversight/${path}`)).status]).toEqual([path, 403]);
    } finally {
      await prisma.rolePermission.delete({ where: { roleId_permissionId: ids } });
      await bump();
    }
  });

  it('refuses a student and a visitor', async () => {
    const http = app.getHttpServer();
    const email = `me-${randomUUID()}@example.com`; // not `tag`, which the lists below search for
    await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: ago(-1) } });
    const verified = await request(http).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' });
    const cookie = ((verified.headers['set-cookie'] ?? []) as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
    expect(cookie).toContain('rr_');
    for (const path of ROUTES()) {
      expect([path, (await request(http).get(`/api/v1/admin/oversight/${path}`).set({ Cookie: cookie })).status]).toEqual([path, 403]);
      expect([path, (await request(http).get(`/api/v1/admin/oversight/${path}`)).status]).toEqual([path, 401]);
    }
  });

  it('still shows an Academic Head only their own institute on the old pages', async () => {
    const { call } = await signInStaff(app, prisma, `${tag}-head2@example.com`, 'ACADEMIC_HEAD', org.a);
    const found = (await call('get', `admin/students?search=${tag}`)).body.data as { id: string }[];
    expect(found.map((s) => s.id)).toEqual([student.riya]);
    expect((await call('get', `staff/tests/versions/${(await prisma.test.findUniqueOrThrow({ where: { id: tests.demo } })).currentVersionId}/detail`)).status).toBe(404);
  });
});

describe('all students', () => {
  it('lists every institute, marks demo and suspended ones, and leaves out demo and deleted students', async () => {
    const page = await students(`q=${tag}`);
    expect(names(page)).toEqual(['demo', 'halted', 'riya', 'solo'].map((n) => `${tag} ${n}`));
    expect(page).toMatchObject({ total: 3, demo: 1 });
    const by = (id: string) => page.rows.find((r) => r.id === id)!;
    expect(by(student.demo).institute).toMatchObject({ isDemo: true, suspended: false });
    expect(by(student.halted)).toMatchObject({ status: 'ACTIVE', institute: { suspended: true } });
    expect(by(student.solo)).toMatchObject({ institute: null, status: 'SUSPENDED', classLevel: '7' });
  });

  it('hides most of the phone and email in the list, and takes class or exam from the batch when needed', async () => {
    const [row] = (await students(`q=${tag} riya`)).rows;
    expect(row).toMatchObject({ email: `ov•••@example.com`, exam: { nameEn: expect.any(String) }, classLevel: null });
    expect(row!.phone).toBe(`+91 98•••••${phoneEnd.slice(-3)}`);
    expect(Date.parse(row!.lastActiveAt!)).toBeGreaterThan(ago(2).getTime()); // the session, not the older sign-in
  });

  it.each([
    ['email', () => `q=${tag}-riya@example`, ['riya']],
    ['phone', () => `q=${phoneEnd}`, ['riya']],
    ['institute', () => `org=${org.a}`, ['riya']],
    ['suspended institute', () => `org=${org.suspended}`, ['halted']],
    ['no institute', () => `q=${tag} &org=NONE`, ['solo']],
    ['status', () => `q=${tag} &status=SUSPENDED`, ['solo']],
    ['class', () => `q=${tag} &study=class:7`, ['solo']],
    ['exam, from the profile or the batch', () => `q=${tag} &study=exam:${exam.id}`, ['halted', 'riya']],
    ['free days', () => `q=${tag}&plan=FREE&status=SUSPENDED`, ['solo']],
    ['plan through an institute', () => `q=${tag}&plan=INSTITUTE`, ['demo', 'halted', 'riya']],
    ['a plan nobody here has', () => `q=${tag}&plan=PRO`, []],
  ])('filters by %s', async (_name, query, expected) => {
    expect(names(await students(query()))).toEqual(expected.map((n) => `${tag} ${n}`));
  });

  it('treats % and _ as letters, and refuses a filter it does not know', async () => {
    expect((await students('q=%25%25%25')).rows).toEqual([]);
    expect((await admin.call('get', 'admin/oversight/students?status=GONE')).status).toBe(422);
  });

  it('gives 50 a page, each student once', async () => {
    const paged = await institute(prisma, `${tag}-P`);
    await prisma.user.createMany({ data: Array.from({ length: 53 }, (_, i) => ({ kind: 'STUDENT' as const, status: 'ACTIVE' as const, displayName: `${tag} p${i}`, orgId: paged.id })) });
    const [one, two, three] = [await students(`org=${paged.id}`), await students(`org=${paged.id}&page=2`), await students(`org=${paged.id}&page=3`)];
    expect([one.rows.length, two.rows.length, three.rows.length, one.total]).toEqual([50, 3, 0, 53]);
    expect(new Set([...one.rows, ...two.rows].map((r) => r.id)).size).toBe(53);
  });

  it('opens a student with everything promised, nothing secret, and a log entry', async () => {
    const s = await get<OversightStudentDetail>(`students/${student.riya}`);
    expect(s).toMatchObject({
      email: `${tag}-riya@example.com`, phone: `+9198${phoneEnd}`, institute: { id: org.a }, plan: null, ownPlan: null,
      profile: { isMinor: null }, courses: [{ titleEn: `${tag} course`, active: true }], batches: [{ nameEn: `${tag} batch`, status: 'ACTIVE' }],
      attendance: { counts: { PRESENT: 1, ABSENT: 0, LATE: 0, LEAVE: 0 }, recent: [{ status: 'PRESENT' }] }, tests: { total: 2 },
    });
    expect(JSON.stringify(s)).not.toMatch(/secret-hash|passwordHash|token|chat|photo/i);
    expect(await logged('oversight.student_opened', student.riya)).toMatchObject([{ actorRole: 'SUPER_ADMIN', result: 'SUCCESS', targetType: 'User', after: { orgId: org.a } }]);
    const solo = await get<OversightStudentDetail>(`students/${student.solo}`);
    expect(solo).toMatchObject({ profile: { isMinor: true }, plan: { status: 'FREE', plan: null } });
    expect(JSON.stringify(solo)).not.toMatch(/dateOfBirth/);
  });

  it('answers "not found" for a deleted student, a staff member and an unknown id', async () => {
    for (const id of [student.gone, admin.userId, 'nobody']) expect((await admin.call('get', `admin/oversight/students/${id}`)).status).toBe(404);
    expect(await logged('oversight.student_opened', student.gone)).toEqual([]);
  });

  it('exports the filtered list with hidden contacts, and logs it without the search text', async () => {
    const res = await admin.call('get', `admin/oversight/students/export?q=${tag} riya`);
    expect(res.status).toBe(200);
    expect(res.text.trim().split('\r\n')).toHaveLength(2);
    expect(res.text).toContain('ov•••@example.com');
    expect(res.text).not.toContain(phoneEnd);
    const [entry] = await logged('oversight.students_exported');
    expect(entry!.after).toMatchObject({ searched: true });
    expect(JSON.stringify(entry!.after)).not.toContain(tag);
  });

  it('offers every institute and the exams students study for', async () => {
    const c = await get<OversightChoices>('choices');
    expect(c.institutes).toEqual(expect.arrayContaining([expect.objectContaining({ id: org.demo, isDemo: true }), expect.objectContaining({ id: org.suspended, suspended: true })]));
    expect(c.exams.map((e) => e.id)).toContain(exam.id);
    expect(c.plans.map((p) => p.code)).not.toContain('FREE');
  });
});

describe('all tests', () => {
  const list = (query: string) => get<OversightPage<OversightTestRow>>(`tests?${query}`);

  it('shows questions, attempts and the average, by institute', async () => {
    const page = await list(`org=${org.a}`);
    expect(page).toMatchObject({ total: 1, demo: 0, rows: [{ id: tests.a, questions: 1, status: 'PUBLISHED', attempts: 2, averagePercent: 60, institute: { id: org.a } }] });
    expect(await list(`org=${org.demo}`)).toMatchObject({ total: 0, demo: 1, rows: [{ id: tests.demo, attempts: 1, averagePercent: 90, institute: { isDemo: true } }] });
  });

  it('leaves demo students out of the numbers of RajyaRank’s own test', async () => {
    const row = (await list('org=NONE&type=FULL_MOCK&status=PUBLISHED')).rows.find((t) => t.id === tests.ours);
    expect(row).toMatchObject({ institute: null, attempts: 1, averagePercent: 50 });
  });

  it('filters by status and type', async () => {
    expect((await list(`org=${org.a}&status=DRAFT`)).rows).toEqual([]);
    expect((await list(`org=${org.a}&type=FULL_MOCK`)).rows).toEqual([]);
    expect((await list(`org=${org.a}&type=CHAPTER&status=PUBLISHED`)).rows).toHaveLength(1);
  });

  it('opens a test with its answers and results, never naming a deleted student', async () => {
    const t = await get<OversightTestDetail>(`tests/${tests.a}`);
    expect(t.sections[0]!.questions[0]).toMatchObject({ marks: 2, correctAnswer: expect.anything() });
    expect(t.results.total).toBe(2);
    expect(t.results.rows).toEqual(expect.arrayContaining([expect.objectContaining({ studentId: student.riya, score: 8 }), expect.objectContaining({ studentId: null, studentName: null, score: 4 })]));
    expect(JSON.stringify(t)).not.toContain(`${tag} gone`);
    expect(await logged('oversight.test_opened', tests.a)).toHaveLength(1);
    expect((await admin.call('get', `admin/oversight/tests/${tests.deleted}`)).status).toBe(404);
  });

  it('exports, and logs it', async () => {
    const res = await admin.call('get', `admin/oversight/tests/export?org=${org.a}`);
    expect(res.text.trim().split('\r\n')).toHaveLength(2);
    expect((await logged('oversight.tests_exported'))[0]!.after).toEqual({ org: org.a, status: null, type: null });
  });
});

it('can only read: nothing here takes a change', async () => {
  for (const method of ['post', 'patch', 'put', 'delete'] as const) for (const path of [`students/${student.riya}`, `tests/${tests.a}`]) expect((await admin.call(method, `admin/oversight/${path}`)).status).toBe(404);
});

it('answers "paused" everywhere while the switch is off, and opens nothing', async () => {
  const before = (await logged('oversight.student_opened')).length;
  await setSwitch(false);
  for (const path of ROUTES()) {
    const res = await admin.call('get', `admin/oversight/${path}`);
    expect([path, res.status, res.body.error?.code]).toEqual([path, 409, 'FEATURE_PAUSED']);
  }
  expect(await logged('oversight.student_opened')).toHaveLength(before);
  expect((await admin.call('get', 'admin/students/independent')).status).toBe(200); // the old page still works
});
