/** Many institutes run batches and live classes on the same RajyaRank course.
 *  Each belongs to the institute that made it, and no other institute can see
 *  or change it, or its students. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `scb-${Date.now()}`;
const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000);
type Staff = { userId: string; call: Call };
let app: INestApplication;
let orgA: string, orgB: string, courseId: string, course2Id: string, course3Id: string;
let headA: Staff, headB: Staff, teacherA: Staff, teacherB: Staff, rajyaRank: Staff;
let studentA: string, studentB: string;
let n = 0;

const student = async (orgId: string, name: string) =>
  (await prisma.user.create({ data: { kind: 'STUDENT', status: 'ACTIVE', email: `${tag}-${name}@example.com`, displayName: `${tag}-${name}`, orgId, studentProfile: { create: { fullName: `${tag}-${name}`, qualification: 'GRADUATE' } } } })).id;
/** A batch made over HTTP, with one student and one session. */
async function batchOf(who: Staff, studentId: string, teacherId: string | null) {
  const res = await who.call('post', 'admin/batches', { courseId, code: `${tag}-${++n}`, nameHi: `${tag}-b${n}`, nameEn: `${tag}-b${n}`, studentIdentifiers: [studentId], schedules: [{ dayOfWeek: 1, startMinute: 0, endMinute: 1 }] });
  expect([res.status, res.text]).toEqual([201, expect.any(String)]);
  const id: string = res.body.data.id;
  const schedule = await prisma.batchSchedule.findFirstOrThrow({ where: { batchId: id } });
  const membership = await prisma.batchMembership.findFirstOrThrow({ where: { batchId: id } });
  const session = await prisma.batchSession.create({ data: { batchId: id, startsAt: soon(48), endsAt: soon(49), teacherId } });
  return { id, name: `${tag}-b${n}`, schedule, membership, session };
}
async function liveOf(who: Staff) {
  const res = await who.call('post', 'admin/live-classes', { courseId, titleHi: `${tag}-l${++n}`, titleEn: `${tag}-l${n}`, startsAt: soon(24).toISOString(), durationMinutes: 30, youtubeUrlOrId: 'aaaaaaaaaaa' });
  expect([res.status, res.text]).toEqual([201, expect.any(String)]);
  return { id: res.body.data.id as string, title: `${tag}-l${n}` };
}
type B = Awaited<ReturnType<typeof batchOf>>;

beforeAll(async () => {
  app = await startApi();
  jest.spyOn(app.get(FeatureFlagsService), 'isOn').mockResolvedValue(true);
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockResolvedValue(undefined as never);
  [orgA, orgB] = [(await institute(prisma, `${tag}-a`)).id, (await institute(prisma, `${tag}-b`)).id];
  const add = (name: string, role: Parameters<typeof signInStaff>[3], orgId: string | null) => signInStaff(app, prisma, `${tag}-${name}@example.com`, role, orgId);
  headA = await add('head-a', 'ACADEMIC_HEAD', orgA);
  headB = await add('head-b', 'ACADEMIC_HEAD', orgB);
  teacherA = await add('teacher-a', 'TEACHER', orgA);
  teacherB = await add('teacher-b', 'TEACHER', orgB);
  rajyaRank = await add('own', 'CONTENT_ADMIN', null);
  const state = await prisma.state.findFirstOrThrow();
  await prisma.staffAssignment.create({ data: { userId: rajyaRank.userId, scope: 'STATE', stateId: state.id } });
  const exam = await prisma.exam.findFirstOrThrow({ where: { orgId: null } });
  const shared = async (code: string) => (await prisma.course.create({ data: { code, stateId: state.id, examId: exam.id, orgId: null, titleHi: code, titleEn: code } })).id;
  [courseId, course2Id, course3Id] = [await shared(`c-${tag}`), await shared(`c2-${tag}`), await shared(`c3-${tag}`)];
  studentA = await student(orgA, 'pupil-a');
  studentB = await student(orgB, 'pupil-b');
}, 60_000);
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const RULE = { conditions: [{ field: 'qualification', value: 'GRADUATE' }] };
/** Every route that takes a batch, or one of its sessions, as `who` would call it. */
const ROUTES: Record<string, (b: B, who: { teacher: string; student: string }) => Parameters<Call>> = {
  'open it': (b) => ['get', `admin/batches/${b.id}`],
  'edit it': (b) => ['patch', `admin/batches/${b.id}`, { nameEn: 'Mine now' }],
  'attach a course': (b) => ['post', `admin/batches/${b.id}/courses`, { courseId: course2Id }],
  'detach a course': (b) => ['delete', `admin/batches/${b.id}/courses/${course3Id}`],
  'list its students': (b) => ['get', `admin/batches/${b.id}/members`],
  'add a student': (b, w) => ['post', `admin/batches/${b.id}/members`, { identifiers: [w.student] }],
  'remove a student': (b) => ['delete', `admin/batches/${b.id}/members/${b.membership.id}`],
  'preview a rule': (b) => ['post', `admin/batches/${b.id}/smart-rule/preview`, RULE],
  'apply a rule': (b) => ['post', `admin/batches/${b.id}/smart-rule/apply`, { ...RULE, mode: 'AUTO' }],
  'add to the timetable': (b) => ['post', `admin/batches/${b.id}/schedules`, { dayOfWeek: 2, startMinute: 60, endMinute: 90 }],
  'check for a clash': (b, w) => ['post', `admin/batches/${b.id}/schedules/clash-check`, { teacherId: w.teacher, dayOfWeek: 2, startMinute: 60, endMinute: 90 }],
  'edit the timetable': (b) => ['patch', `admin/batches/${b.id}/schedules/${b.schedule.id}`, { room: '9' }],
  'remove from the timetable': (b) => ['delete', `admin/batches/${b.id}/schedules/${b.schedule.id}`],
  'see who needs parent consent': (b) => ['get', `admin/batches/${b.id}/parent-consent`],
  'record parent consent': (b) => ['post', `admin/batches/${b.id}/parent-consent`],
  'read the register': (b) => ['get', `admin/attendance/batches/${b.id}/register?weekStart=2026-12-28`],
  'download the register': (b) => ['get', `admin/attendance/batches/${b.id}/register/export?weekStart=2026-12-28`],
  'read the report': (b) => ['get', `admin/attendance/batches/${b.id}/report`],
  'download the report': (b) => ['get', `admin/attendance/batches/${b.id}/report/export`],
  'read the tutor summary': (b) => ['get', `admin/attendance/batches/${b.id}/tutor-insights`],
  'open a session': (b) => ['get', `admin/attendance/sessions/${b.session.id}`],
  'mark a session': (b) => ['post', `admin/attendance/sessions/${b.session.id}/mark`, { records: [{ studentId: b.membership.studentId, status: 'PRESENT' }] }],
  'write a class note': (b) => ['post', `admin/attendance/sessions/${b.session.id}/note`, { topicCoveredEn: 'x' }],
  'cancel a session': (b) => ['post', `admin/attendance/sessions/${b.session.id}/cancel`, { reason: 'Holiday' }],
  'move a session': (b) => ['post', `admin/attendance/sessions/${b.session.id}/reschedule`, { startsAt: soon(50).toISOString(), endsAt: soon(51).toISOString() }],
  'go live': (b) => ['post', `teacher/sessions/${b.session.id}/go-live`, { youtubeUrlOrId: 'aaaaaaaaaaa' }],
};

describe('a batch on a shared course', () => {
  it.each(Object.keys(ROUTES))('another institute’s Head can’t %s; its own Head can', async (what) => {
    const b = await batchOf(headA, studentA, null);
    await prisma.batchCourse.create({ data: { batchId: b.id, courseId: course3Id } });
    const theirs = await headB.call(...ROUTES[what]!(b, { teacher: teacherB.userId, student: studentB }));
    expect([theirs.status, theirs.text]).toEqual([404, expect.not.stringContaining(tag)]);
    const own = await headA.call(...ROUTES[what]!(b, { teacher: teacherA.userId, student: studentA }));
    expect([own.status < 300, own.text]).toEqual([true, expect.any(String)]);
  });

  it('shows up only in its own institute’s lists', async () => {
    const b = await batchOf(headA, studentA, teacherA.userId);
    await prisma.batchSession.create({ data: { batchId: b.id, startsAt: new Date(), endsAt: soon(1) } });
    await prisma.teacherLeaveRequest.create({ data: { teacherId: teacherA.userId, sessionId: b.session.id, reason: `${tag} unwell` } });
    for (const route of ['admin/batches', `admin/batches?courseId=${courseId}`, `admin/courses/${courseId}`, 'admin/attendance/today', 'admin/leave-requests']) {
      const [a, other] = [await headA.call('get', route), await headB.call('get', route)];
      expect([route, a.status, a.text.includes(b.name)]).toEqual([route, 200, true]);
      expect([route, other.status, other.text.includes(b.name)]).toEqual([route, 200, false]);
    }
  });

  it('a leave request on it can be answered only by its own Head', async () => {
    for (const how of ['approve', 'reject']) {
      const b = await batchOf(headA, studentA, teacherA.userId);
      const { id } = await prisma.teacherLeaveRequest.create({ data: { teacherId: teacherA.userId, sessionId: b.session.id, reason: 'Unwell' } });
      expect((await headB.call('post', `admin/leave-requests/${id}/${how}`, {})).status).toBe(404);
      expect((await headA.call('post', `admin/leave-requests/${id}/${how}`, {})).status).toBe(201);
    }
  });

  it('nobody can move a student into another institute’s batch', async () => {
    const [a, b] = [await batchOf(headA, studentA, null), await batchOf(headB, studentB, null)];
    expect((await headB.call('patch', `admin/batches/${b.id}/members/${b.membership.id}/move`, { targetBatchId: a.id })).status).toBe(404);
  });

  it('a rule finds only its own institute’s students', async () => {
    const b = await batchOf(headA, studentA, null);
    await student(orgA, `more-${++n}`);
    const found = (await headA.call('post', `admin/batches/${b.id}/smart-rule/preview`, RULE)).body.data;
    expect(found.matchCount).toBe(await prisma.user.count({ where: { orgId: orgA, kind: 'STUDENT', id: { not: studentA } } }));
    expect(found.students.map((s: { id: string }) => s.id)).not.toContain(studentB);
    await headA.call('post', `admin/batches/${b.id}/smart-rule/apply`, { ...RULE, mode: 'AUTO' });
    expect(await prisma.batchMembership.count({ where: { batchId: b.id, student: { NOT: { orgId: orgA } } } })).toBe(0);
  });

  it('made in Course Studio, it belongs to that institute too', async () => {
    const res = await headA.call('post', `admin/courses/${courseId}/batches`, { code: `${tag}-${++n}`, nameHi: 'x', nameEn: 'x' });
    expect([res.status, res.body.data?.orgId]).toEqual([201, orgA]);
  });

  it('RajyaRank’s own batch is closed to institutes, but a teacher keeps the class they teach', async () => {
    const b = await batchOf(rajyaRank, studentA, teacherA.userId);
    expect(await prisma.batch.findUnique({ where: { id: b.id }, select: { orgId: true } })).toEqual({ orgId: null });
    expect((await headA.call('get', `admin/batches/${b.id}/members`)).status).toBe(404);
    expect((await headA.call('get', 'admin/batches')).text).not.toContain(b.name);
    expect((await teacherA.call('get', `admin/attendance/sessions/${b.session.id}`)).status).toBe(200);
    expect((await teacherB.call('get', `admin/attendance/sessions/${b.session.id}`)).status).toBe(404);
    expect((await rajyaRank.call('get', `admin/batches/${b.id}/members`)).status).toBe(200);
  });

  it('RajyaRank’s staff can still open an institute’s batch', async () => {
    const b = await batchOf(headA, studentA, null);
    expect((await rajyaRank.call('get', `admin/batches/${b.id}`)).status).toBe(200);
  });

  it('counts in its own Head’s teacher summary, and nobody else’s', async () => {
    const b = await batchOf(headA, studentA, null);
    await prisma.batchSession.create({ data: { batchId: b.id, teacherId: teacherA.userId, startsAt: soon(-3), endsAt: soon(-2) } });
    const [a, other] = [await headA.call('get', 'admin/attendance/teachers/summary'), await headB.call('get', 'admin/attendance/teachers/summary')];
    expect([a.text.includes(teacherA.userId), other.text.includes(teacherA.userId)]).toEqual([true, false]);
  });
});

describe('a live class on a shared course', () => {
  it('is listed and changed only by its own institute', async () => {
    const live = await liveOf(headA);
    await prisma.liveClassAttendance.create({ data: { liveClassId: live.id, studentId: studentA } });
    const calls: Parameters<Call>[] = [['get', `admin/live-classes/${live.id}/attendance`], ['patch', `admin/live-classes/${live.id}`, { titleEn: 'New' }], ['post', `admin/live-classes/${live.id}/cancel`]];
    expect((await headB.call('get', `admin/live-classes?courseId=${courseId}`)).text).not.toContain(live.title);
    expect((await headA.call('get', `admin/live-classes?courseId=${courseId}`)).text).toContain(live.title);
    for (const c of calls) expect((await headB.call(...c)).status).toBe(404);
    for (const c of calls) expect((await headA.call(...c)).status).toBeLessThan(300);
  });

  it('can’t be tagged with another institute’s batch', async () => {
    const [live, b] = [await liveOf(headB), await batchOf(headA, studentA, null)];
    expect((await headB.call('patch', `admin/live-classes/${live.id}`, { batchId: b.id })).status).toBe(404);
  });
});

it('the migration finds the institute of batches and live classes saved without one', async () => {
  const made = await batchOf(headA, studentA, null);
  const bare = async (data: { teacher?: string; students?: string[]; courseId?: string }) => {
    const b = await prisma.batch.create({ data: { courseId: data.courseId ?? courseId, code: `${tag}-${++n}`, nameHi: 'x', nameEn: 'x' } });
    if (data.teacher) await prisma.batchSchedule.create({ data: { batchId: b.id, dayOfWeek: 1, startMinute: 0, endMinute: 1, teacherId: data.teacher } });
    for (const studentId of data.students ?? []) await prisma.batchMembership.create({ data: { batchId: b.id, studentId, status: 'ACTIVE' } });
    return b.id;
  };
  const { stateId, examId } = await prisma.course.findUniqueOrThrow({ where: { id: courseId } });
  const ownCourse = await prisma.course.create({ data: { code: `${tag}-own`, stateId, examId, orgId: orgB, titleHi: 'x', titleEn: 'x' } });
  const want: Record<string, [string, string | null]> = {
    'who made it': [made.id, orgA],
    'its course': [await bare({ courseId: ownCourse.id, teacher: teacherA.userId }), orgB],
    'its teacher': [await bare({ teacher: teacherB.userId, students: [studentA] }), orgB],
    'its students': [await bare({ students: [studentA] }), orgA],
    'students of two institutes': [await bare({ students: [studentA, studentB] }), null],
    'no sign at all': [await bare({}), null],
  };
  const live = (hostUserId: string, batchId?: string) => prisma.liveClass.create({ data: { courseId, hostUserId, batchId, titleHi: 'x', titleEn: 'x', startsAt: soon(1), durationMinutes: 30, embedUrl: 'x', createdBy: hostUserId } });
  const lives: [string, string | null][] = [[(await live(rajyaRank.userId, made.id)).id, orgA], [(await live(teacherB.userId)).id, orgB], [(await live(rajyaRank.userId)).id, null]];
  await prisma.batch.updateMany({ where: { id: made.id }, data: { orgId: null } });

  const sql = readFileSync(path.join(__dirname, '../prisma/migrations/20270121090000_batches_belong_to_institute/migration.sql'), 'utf8').replace(/^--.*$/gm, '');
  for (const one of sql.split(';').filter((x) => x.trim())) await prisma.$executeRawUnsafe(one);

  for (const [why, [id, orgId]] of Object.entries(want)) expect([why, (await prisma.batch.findUniqueOrThrow({ where: { id } })).orgId]).toEqual([why, orgId]);
  for (const [id, orgId] of lives) expect((await prisma.liveClass.findUniqueOrThrow({ where: { id } })).orgId).toBe(orgId);
});
