/** An institute's live class is either Internal (its own students, and members
 *  of the class's batch) or for every student with the course. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient, type ProductAudience } from '@prisma/client';
import type { Principal } from '@rajyarank/auth';
import { AnalyticsService } from '../src/analytics/analytics.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { LiveClassesService } from '../src/live-classes/live-classes.service';
import { LiveClassReminderScheduler } from '../src/live-classes/live-class-reminder.scheduler';
import { NotifierService } from '../src/notifications/notifier.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `lca-${Date.now()}`;
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);
let app: INestApplication;
let live: LiveClassesService;
let choosing = true;
let orgA: string, orgB: string, shared: string, ownA: string, batchA: string;
let headA: { userId: string; call: Call }, rajyaRank: { userId: string; call: Call };
/** own: of institute A; other: of B; alone: of none; guest: of none, in A's batch;
 *  none: of A without the course. */
const who: Record<'own' | 'other' | 'alone' | 'guest' | 'none', string> = { own: '', other: '', alone: '', guest: '', none: '' };
const EVERYONE = ['alone', 'guest', 'other', 'own'];
let n = 0;

const as = (userId: string) => ({ kind: 'STUDENT', userId }) as unknown as Principal;
const namesOf = (ids: string[]) => Object.entries(who).filter(([, id]) => ids.includes(id)).map(([name]) => name).sort();

async function schedule(by: Call, courseId: string, extra: object = {}) {
  const res = await by('post', 'admin/live-classes', { courseId, titleHi: `${tag}-${++n}`, titleEn: `${tag}-${n}`, startsAt: inMinutes(5).toISOString(), durationMinutes: 30, youtubeUrlOrId: 'aaaaaaaaaaa', ...extra });
  expect([res.status, res.text]).toEqual([201, expect.any(String)]);
  return res.body.data as { id: string; audience: ProductAudience };
}
/** Who sees it in their list; each must get the same answer from join and heartbeat. */
async function whoCanJoin(id: string) {
  const can: string[] = [];
  for (const [name, userId] of Object.entries(who)) {
    const listed = (await live.upcoming(as(userId))).some((c) => c.id === id);
    const joined = await live.join(as(userId), id).then(() => true, () => false);
    const counted = await live.heartbeat(as(userId), id).then(() => true, () => false);
    expect([name, joined, counted]).toEqual([name, listed, listed]);
    if (listed) can.push(name);
  }
  return can.sort();
}
async function told(id: string) {
  const rows = await prisma.notification.findMany({ where: { userId: { in: Object.values(who) }, data: { path: ['liveClassId'], equals: id } }, select: { userId: true } });
  await prisma.notification.deleteMany({ where: { data: { path: ['liveClassId'], equals: id } } });
  return namesOf(rows.map((r) => r.userId));
}

beforeAll(async () => {
  app = await startApi();
  live = app.get(LiveClassesService);
  jest.spyOn(app.get(FeatureFlagsService), 'isOn').mockImplementation(async (key) => key !== 'live_class_audience' || choosing);
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockResolvedValue(undefined as never);
  [orgA, orgB] = [(await institute(prisma, `${tag}-a`)).id, (await institute(prisma, `${tag}-b`)).id];
  headA = await signInStaff(app, prisma, `${tag}-head@example.com`, 'ACADEMIC_HEAD', orgA);
  rajyaRank = await signInStaff(app, prisma, `${tag}-own@example.com`, 'CONTENT_ADMIN', null);
  const state = await prisma.state.findFirstOrThrow();
  await prisma.staffAssignment.create({ data: { userId: rajyaRank.userId, scope: 'STATE', stateId: state.id } });
  const exam = await prisma.exam.findFirstOrThrow({ where: { orgId: null } });
  const course = async (code: string, orgId: string | null) =>
    (await prisma.course.create({ data: { code, stateId: state.id, examId: exam.id, orgId, titleHi: code, titleEn: code, products: { create: { kind: 'COURSE', titleHi: code, titleEn: code, priceMinor: 100 } } }, include: { products: true } }));
  const [s, o] = [await course(`${tag}-s`, null), await course(`${tag}-o`, orgA)];
  [shared, ownA] = [s.id, o.id];
  batchA = (await prisma.batch.create({ data: { courseId: shared, orgId: orgA, code: tag, nameHi: tag, nameEn: tag } })).id;
  for (const name of Object.keys(who) as (keyof typeof who)[]) {
    const orgId = name === 'own' || name === 'none' ? orgA : name === 'other' ? orgB : null;
    who[name] = (await prisma.user.create({ data: { kind: 'STUDENT', status: 'ACTIVE', email: `${tag}-${name}@example.com`, displayName: name, orgId, studentProfile: { create: { fullName: name } } } })).id;
    if (name !== 'none') for (const c of [s, o]) await prisma.entitlement.create({ data: { userId: who[name], productId: c.products[0]!.id, courseId: c.id, source: 'PURCHASE' } });
  }
  await prisma.batchMembership.create({ data: { batchId: batchA, studentId: who.guest, status: 'ACTIVE' } });
}, 60_000);
beforeEach(() => { choosing = true; });
afterAll(async () => {
  // They start soon, so the next test file's API would send their reminders.
  await prisma.liveClass.deleteMany({ where: { courseId: { in: [shared, ownA] } } });
  await app.close();
  await prisma.$disconnect();
});

describe('who can see and join', () => {
  it('Internal: only the institute’s own students who have the course', async () => {
    const c = await schedule(headA.call, shared, { audience: 'INSTITUTE' });
    expect(c.audience).toBe('INSTITUTE');
    expect(await whoCanJoin(c.id)).toEqual(['own']);
  });

  it('Internal for a batch: its members too, until they leave it', async () => {
    const c = await schedule(headA.call, shared, { audience: 'INSTITUTE', batchId: batchA });
    expect(await whoCanJoin(c.id)).toEqual(['guest', 'own']);
    await prisma.batchMembership.updateMany({ where: { batchId: batchA }, data: { status: 'REMOVED' } });
    expect(await whoCanJoin(c.id)).toEqual(['own']);
    await prisma.batchMembership.updateMany({ where: { batchId: batchA }, data: { status: 'ACTIVE' } });
  });

  it('Internal + External: every student with the course', async () => {
    expect(await whoCanJoin((await schedule(headA.call, shared, { audience: 'PUBLIC' })).id)).toEqual(EVERYONE);
  });

  it('others are told it doesn’t exist, not to buy the course', async () => {
    const c = await schedule(headA.call, shared, { audience: 'INSTITUTE' });
    for (const name of ['other', 'alone'] as const) await expect(live.join(as(who[name]), c.id)).rejects.toMatchObject({ status: 404 });
    await expect(live.join(as(who.none), c.id)).rejects.not.toMatchObject({ status: 404 });
  });

  it('a suspended institute’s own students can’t join its Internal class', async () => {
    const c = await schedule(headA.call, shared, { audience: 'INSTITUTE', batchId: batchA });
    await prisma.organization.update({ where: { id: orgA }, data: { status: 'SUSPENDED' } });
    const can = await whoCanJoin(c.id);
    await prisma.organization.update({ where: { id: orgA }, data: { status: 'ACTIVE' } });
    expect(can).toEqual(['guest']);
  });
});

describe('what is chosen', () => {
  it('left out: Internal on a shared course, everyone on the institute’s own, switch on or off', async () => {
    for (choosing of [true, false]) {
      expect((await schedule(headA.call, shared)).audience).toBe('INSTITUTE');
      expect((await schedule(headA.call, ownA)).audience).toBe('PUBLIC');
    }
  });

  it('can be changed later, and who can join follows', async () => {
    const c = await schedule(headA.call, ownA);
    expect(await whoCanJoin(c.id)).toEqual(EVERYONE);
    expect((await headA.call('patch', `admin/live-classes/${c.id}`, { audience: 'INSTITUTE' })).body.data.audience).toBe('INSTITUTE');
    expect(await whoCanJoin(c.id)).toEqual(['own']);
    // An edit that doesn't mention it leaves it alone.
    expect((await headA.call('patch', `admin/live-classes/${c.id}`, { titleEn: `${tag}-new` })).body.data.audience).toBe('INSTITUTE');
  });

  it('switch off: nothing can be chosen, but what was saved still applies', async () => {
    const c = await schedule(headA.call, shared);
    choosing = false;
    const res = await headA.call('patch', `admin/live-classes/${c.id}`, { audience: 'PUBLIC' });
    expect([res.status < 300, res.text]).toEqual([false, expect.stringContaining('FEATURE_PAUSED')]);
    const made = await headA.call('post', 'admin/live-classes', { courseId: shared, titleHi: 'x', titleEn: 'x', startsAt: inMinutes(5).toISOString(), durationMinutes: 30, youtubeUrlOrId: 'aaaaaaaaaaa', audience: 'PUBLIC' });
    expect(made.text).toContain('FEATURE_PAUSED');
    expect(await whoCanJoin(c.id)).toEqual(['own']);
  });

  it('RajyaRank’s own class is for everyone and can’t be Internal', async () => {
    const c = await schedule(rajyaRank.call, shared);
    expect(c.audience).toBe('PUBLIC');
    expect(await whoCanJoin(c.id)).toEqual(EVERYONE);
    expect((await rajyaRank.call('patch', `admin/live-classes/${c.id}`, { audience: 'INSTITUTE' })).status).toBe(409);
  });

  it('“Go live” offers the default and keeps the teacher’s choice', async () => {
    const teacher = await signInStaff(app, prisma, `${tag}-teacher@example.com`, 'TEACHER', orgA);
    for (const [audience, want, people] of [[undefined, 'INSTITUTE', ['guest', 'own']], ['PUBLIC', 'PUBLIC', EVERYONE]] as const) {
      const s = await prisma.batchSession.create({ data: { batchId: batchA, startsAt: new Date(), endsAt: inMinutes(60), teacherId: teacher.userId } });
      const row = (await teacher.call('get', 'teacher/today')).body.data.find((r: { sessionId: string }) => r.sessionId === s.id);
      expect(row.goLiveAudience).toBe('INSTITUTE');
      const c = (await teacher.call('post', `teacher/sessions/${s.id}/go-live`, { youtubeUrlOrId: 'aaaaaaaaaaa', audience })).body.data;
      expect(c.audience).toBe(want);
      expect(await told(c.id)).toEqual(people);
    }
  });
});

describe('who is told', () => {
  it.each([['INSTITUTE', ['own']], ['PUBLIC', EVERYONE]] as const)('%s: reminder, new time and cancellation reach only them', async (audience, people) => {
    const c = await schedule(headA.call, shared, { audience });
    await (app.get(LiveClassReminderScheduler) as unknown as { sweep(): Promise<void> }).sweep();
    expect(await told(c.id)).toEqual(people);
    await headA.call('patch', `admin/live-classes/${c.id}`, { startsAt: inMinutes(50).toISOString() });
    expect(await told(c.id)).toEqual(people);
    await headA.call('post', `admin/live-classes/${c.id}/cancel`);
    expect(await told(c.id)).toEqual(people);
  });

  it('the attendance rate counts only the students it was for', async () => {
    const [mine, all] = [await schedule(headA.call, shared, { audience: 'INSTITUTE' }), await schedule(headA.call, shared, { audience: 'PUBLIC' })];
    await prisma.liveClass.updateMany({ where: { id: { in: [mine.id, all.id] } }, data: { startsAt: inMinutes(-60) } });
    const rows = await app.get(AnalyticsService).liveClassEngagement({ kind: 'STAFF', userId: headA.userId, orgId: orgA } as unknown as Principal);
    const count = (id: string) => rows.find((r) => r.id === id)!.entitledCount;
    expect(count(mine.id)).toBe(1);
    expect(count(all.id)).toBeGreaterThanOrEqual(4);
  });
});

it('the migration makes institutes’ classes on shared courses Internal, and no others', async () => {
  const make = async (courseId: string, orgId: string | null) =>
    (await prisma.liveClass.create({ data: { courseId, orgId, hostUserId: headA.userId, titleHi: 'x', titleEn: 'x', startsAt: inMinutes(600), durationMinutes: 30, embedUrl: 'x', createdBy: headA.userId } })).id;
  const want: [string, ProductAudience][] = [[await make(shared, orgA), 'INSTITUTE'], [await make(ownA, orgA), 'PUBLIC'], [await make(shared, null), 'PUBLIC']];
  const sql = readFileSync(path.join(__dirname, '../prisma/migrations/20270122090000_live_class_audience/migration.sql'), 'utf8').replace(/^--.*$/gm, '');
  const update = sql.split(';').find((x) => x.includes('UPDATE'))!;
  await prisma.$executeRawUnsafe(update);
  for (const [id, audience] of want) expect((await prisma.liveClass.findUniqueOrThrow({ where: { id } })).audience).toBe(audience);
});
