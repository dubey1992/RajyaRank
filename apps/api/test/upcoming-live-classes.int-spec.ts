/** A student's list of upcoming live classes is found with one filter
 *  (EntitlementService.liveClassesFor). It must always agree with the checks
 *  made for one class at a time when they join. */
import { PrismaClient, type Prisma } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { LiveClassesService } from '../src/live-classes/live-classes.service';
import { EntitlementService } from '../src/payments/entitlement.service';

const db = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] });
let queries = 0;
db.$on('query', () => { queries += 1; });
const access = new EntitlementService(db as never, {} as never, {} as never);
const live = new LiveClassesService(db as never, {} as never, {} as never, access, {} as never, {} as never, {} as never);

const tag = `ulc-${Date.now()}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);
const org: Record<'a' | 'b' | 'closed', string> = { a: '', b: '', closed: '' };
const course: Record<string, { id: string; productId: string }> = {};
const student: Record<string, string> = {};
let host: string, stateId: string, examA: string, examB: string, subject: string;
let n = 0;

const addClass = async (courseId: string, data: Partial<Prisma.LiveClassUncheckedCreateInput> = {}) =>
  (await db.liveClass.create({ data: { courseId, hostUserId: host, createdBy: host, titleHi: tag, titleEn: `${tag}-${++n}`, startsAt: new Date(Date.now() + HOUR), durationMinutes: 30, embedUrl: 'x', ...data } })).id;
const addCourse = async (examId: string, orgId: string | null) => {
  const code = `${tag}-c${++n}`;
  const c = await db.course.create({ data: { code, stateId, examId, orgId, titleHi: code, titleEn: code, products: { create: { kind: 'COURSE', titleHi: code, titleEn: code, priceMinor: 100 } } }, include: { products: true } });
  return { id: c.id, productId: c.products[0]!.id };
};
const listed = async (userId: string) => (await live.upcoming({ kind: 'STUDENT', userId } as unknown as Principal)).filter((c) => c.titleEn.startsWith(tag)).map((c) => c.id).sort();
/** What checking every class one at a time says. */
async function oneByOne(userId: string) {
  const ids: string[] = [];
  for (const lc of await db.liveClass.findMany({ where: { titleHi: tag, status: 'SCHEDULED', deletedAt: null } })) {
    if (lc.startsAt.getTime() + lc.durationMinutes * 60_000 > Date.now() && (await access.isForStudent(userId, lc)) && (await access.hasCourseAccess(userId, lc.courseId))) ids.push(lc.id);
  }
  return ids.sort();
}

beforeAll(async () => {
  for (const key of ['a', 'b', 'closed'] as const) org[key] = (await db.organization.create({ data: { name: `${tag}-${key}`, code: `${tag}-${key}`, status: key === 'closed' ? 'SUSPENDED' : 'ACTIVE' } })).id;
  stateId = (await db.state.findFirstOrThrow()).id;
  const body = await db.examBody.findFirstOrThrow();
  const exam = async (x: string) => (await db.exam.create({ data: { code: `${tag}-${x}`, nameHi: x, nameEn: x, examBodyId: body.id } })).id;
  [examA, examB] = [await exam('A'), await exam('B')];
  host = (await db.user.create({ data: { kind: 'STAFF', status: 'ACTIVE', email: `${tag}-host@example.com`, displayName: 'Host' } })).id;
  Object.assign(course, { ownA: await addCourse(examA, null), ownB: await addCourse(examB, null), a: await addCourse(examA, org.a), b: await addCourse(examB, org.b), closed: await addCourse(examA, org.closed) });

  const add = async (name: string, orgId: string | null = null, buys: string[] = [], more: Partial<Prisma.EntitlementUncheckedCreateInput> = {}) => {
    student[name] = (await db.user.create({ data: { kind: 'STUDENT', status: 'ACTIVE', email: `${tag}-${name}@example.com`, displayName: name, orgId, studentProfile: { create: { fullName: name } } } })).id;
    for (const c of buys) await db.entitlement.create({ data: { userId: student[name]!, productId: course[c]!.productId, courseId: course[c]!.id, source: 'PURCHASE', ...more } });
  };
  const all = Object.keys(course);
  await add('nothing');
  await add('bought one', null, ['ownA']);
  await add('bought all', null, all);
  await add('bought, ended', null, all, { endsAt: ago(HOUR) });
  await add('bought, taken back', null, all, { status: 'REVOKED' });
  await add('of A', org.a, all);
  await add('of A, no course', org.a);
  await add('of B, in a batch of A', org.b, all);
  await add('of none, in a batch of A', null, all);
  await add('left the batch of A', null, all);
  await add('of a suspended institute', org.closed, all);
  await add('of a suspended institute, all exams', org.closed);

  // Exam subscriptions, sold before "one student plan".
  for (const [name, examId] of [['one exam', examA], ['all exams', null], ['of a suspended institute, all exams', null]] as const) {
    if (!student[name]) await add(name);
    const product = await db.product.create({ data: { kind: 'SUBSCRIPTION', examId, titleHi: name, titleEn: name, priceMinor: 100 } });
    await db.entitlement.create({ data: { userId: student[name]!, productId: product.id, source: 'PURCHASE' } });
  }

  // Student plans, which open RajyaRank's own courses only.
  const plan = async (maxChildren: number | null) => (await db.studentSubscriptionPlan.create({ data: { code: `${tag}-${++n}`, nameHi: 'x', nameEn: 'x', priceMonthlyMinor: 100, maxChildren, active: false } })).id;
  const [classPlan, familyPlan] = [await plan(null), await plan(3)];
  const onPlan = async (name: string, data: Partial<Prisma.StudentSubscriptionUncheckedCreateInput>, planId = classPlan) => {
    await add(name);
    await db.studentSubscription.create({ data: { userId: student[name]!, planId, billingCycle: 'MONTHLY', months: 1, status: 'ACTIVE', currentPeriodStart: ago(20 * DAY), currentPeriodEnd: new Date(Date.now() + 10 * DAY), examAccess: 'ALL_EXAMS', ...data } });
  };
  await onPlan('plan, one exam', { examAccess: 'ONE_EXAM', examId: examA });
  await onPlan('plan, all exams', {});
  await onPlan('plan, no exams', { examAccess: 'NONE' });
  await onPlan('plan, its exam was removed', { examAccess: 'ONE_EXAM', examId: null });
  await onPlan('plan, in its 3 extra days', { currentPeriodEnd: ago(DAY) });
  await onPlan('plan, ended', { currentPeriodEnd: ago(5 * DAY) });
  await onPlan('family holder', {}, familyPlan);
  await add('family child');
  await db.studentFamily.create({ data: { holderId: student['family holder']!, maxChildren: 3, members: { create: { userId: student['family child']! } } } });

  const batch = (await db.batch.create({ data: { courseId: course.ownA!.id, orgId: org.a, code: tag, nameHi: tag, nameEn: tag } })).id;
  for (const name of ['of B, in a batch of A', 'of none, in a batch of A', 'of a suspended institute', 'left the batch of A']) {
    await db.batchMembership.create({ data: { batchId: batch, studentId: student[name]!, status: name.startsWith('left') ? 'REMOVED' : 'ACTIVE' } });
  }
  // Every course: a class for everyone, and an Internal one of each institute, with and without the batch.
  for (const c of Object.values(course)) {
    await addClass(c.id);
    for (const orgId of Object.values(org)) for (const batchId of [null, batch]) await addClass(c.id, { orgId, batchId, audience: 'INSTITUTE' });
  }
  subject = student['bought all']!;
}, 60_000);
afterAll(async () => {
  // Not left for other test files' reminders.
  await db.liveClass.deleteMany({ where: { titleHi: tag } });
  await db.$disconnect();
});

it('the list has exactly the classes each kind of student may join', async () => {
  const counts: Record<string, number> = {};
  for (const [name, id] of Object.entries(student)) {
    const ids = await listed(id);
    expect([name, ids]).toEqual([name, await oneByOne(id)]);
    counts[name] = ids.length;
  }
  // Written out too, so the two can't be wrong together.
  expect(counts).toEqual({
    'nothing': 0, 'bought one': 1, 'bought all': 5, 'bought, ended': 0, 'bought, taken back': 0,
    'of A': 15, 'of A, no course': 0, 'of B, in a batch of A': 5 * 5, 'of none, in a batch of A': 5 * 4, 'left the batch of A': 5,
    'of a suspended institute': 4 * 3, 'of a suspended institute, all exams': 4,
    'one exam': 3, 'all exams': 5,
    'plan, one exam': 1, 'plan, all exams': 2, 'plan, no exams': 0, 'plan, its exam was removed': 0, 'plan, in its 3 extra days': 2, 'plan, ended': 0,
    'family holder': 2, 'family child': 2,
  });
});

it('leaves out classes that ended, were cancelled or deleted, and keeps a long one still going', async () => {
  const c = course.ownA!.id;
  const before = await listed(subject);
  await addClass(c, { startsAt: ago(HOUR), durationMinutes: 30 });
  await addClass(c, { startsAt: ago(3 * DAY), durationMinutes: 30 });
  await addClass(c, { startsAt: ago(3 * DAY), durationMinutes: 2 * 24 * 60 });
  await addClass(c, { status: 'CANCELLED' });
  await addClass(c, { deletedAt: new Date() });
  const going = [await addClass(c, { startsAt: ago(HOUR / 2), durationMinutes: 45 }), await addClass(c, { startsAt: ago(2 * DAY), durationMinutes: 3 * 24 * 60 })];
  expect(await listed(subject)).toEqual([...before, ...going].sort());
  expect(await listed(subject)).toEqual(await oneByOne(subject));
});

it('takes the same number of queries however many courses have classes', async () => {
  const count = async () => { queries = 0; await listed(subject); return queries; };
  const before = await count();
  for (let i = 0; i < 25; i++) {
    const c = await addCourse(examA, null);
    await db.entitlement.create({ data: { userId: subject, productId: c.productId, courseId: c.id, source: 'PURCHASE' } });
    await addClass(c.id);
  }
  expect(await count()).toBe(before);
  expect(before).toBeLessThan(20);
});
