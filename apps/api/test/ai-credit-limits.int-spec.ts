/** CL-03: an Academic Head limits one staff member or one batch, switches AI
 *  credits off for one person, and is told about unusual use once a day.
 *  Requires Postgres + a seeded DB (a copy). Run: pnpm test:integration
 *  ai-credit-limits. */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { AiCreditLimitsView } from '@rajyarank/contracts';
import { AiCreditLimitsService } from '../src/billing/ai-credit-limits.service';
import { AiCreditsService } from '../src/billing/ai-credits.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService, type EmailJob } from '../src/notifications/notifier.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `cl03-${randomUUID().slice(0, 8)}`;
const mine = new Set<string>();
const emails: EmailJob[] = [];
let switchOn = true;
let app: INestApplication;
let credits: AiCreditsService;
let limits: AiCreditLimitsService;
let n = 0;

interface Staff { userId: string; call: Call; email: string }
interface Institute { orgId: string; ledgerId: string; head: Staff; teacher: Staff }
const staff = async (name: string, role: 'ACADEMIC_HEAD' | 'TEACHER', orgId: string): Promise<Staff> => {
  const email = `${tag}-${name}@example.com`;
  return { ...(await signInStaff(app, prisma, email, role, orgId)), email };
};
async function newInstitute(): Promise<Institute> {
  const org = await institute(prisma, `${tag}-${++n}`);
  mine.add(org.id);
  const ledger = await prisma.orgAiCreditLedger.create({ data: { orgId: org.id, balance: 1000 } });
  return { orgId: org.id, ledgerId: ledger.id, head: await staff(`head${n}`, 'ACADEMIC_HEAD', org.id), teacher: await staff(`teacher${n}`, 'TEACHER', org.id) };
}
async function batch(a: Institute, students: number) {
  const { id: courseId } = await prisma.course.findFirstOrThrow({ select: { id: true } });
  const b = await prisma.batch.create({ data: { courseId, orgId: a.orgId, code: randomUUID(), nameHi: 'सुबह', nameEn: 'Morning' } });
  const ids: string[] = [];
  for (let i = 0; i < students; i++) {
    const u = await prisma.user.create({ data: { kind: 'STUDENT', status: 'ACTIVE', email: `${randomUUID()}@example.com`, displayName: `Student ${i}`, orgId: a.orgId } });
    await prisma.batchMembership.create({ data: { batchId: b.id, studentId: u.id } });
    ids.push(u.id);
  }
  return { batchId: b.id, ids };
}
const ask = (a: Institute, who = a.teacher) => credits.debitOneForTurn(a.orgId, { userId: who.userId, roleKeys: ['TEACHER'] }, 'chat');
const question = (a: Institute, studentId: string) => credits.debitOneForStudentTurn(a.orgId, studentId, null);
const balance = async (a: Institute) => (await prisma.orgAiCreditLedger.findUniqueOrThrow({ where: { id: a.ledgerId } })).balance;
const path = (rest: string) => `academic/ai-credits/limits/${rest}`;
const view = async (a: Institute): Promise<AiCreditLimitsView> => { const { body } = await a.head.call('get', 'academic/ai-credits/limits').expect(200); return body.data ?? body; };
const use = (a: Institute, userId: string, at: string, times: number) =>
  prisma.aiCreditTransaction.createMany({ data: Array.from({ length: times }, () => ({ ledgerId: a.ledgerId, kind: 'DEBIT' as const, amount: 1, reason: 'x', role: 'TEACHER', userId, createdAt: new Date(at) })) });

beforeAll(async () => {
  app = await startApi();
  const flags = app.get(FeatureFlagsService);
  const real = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => (key === 'ai_credit_person_limits' ? switchOn && mine.has(viewer?.orgId ?? '') : key === 'ai_activity_log' || real(key, viewer)));
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockImplementation(async (job) => void emails.push(job));
  credits = app.get(AiCreditsService);
  limits = app.get(AiCreditLimitsService);
});
beforeEach(() => void (switchOn = true));
afterAll(async () => {
  await prisma.orgAiCreditLedger.deleteMany({ where: { orgId: { in: [...mine] } } });
  await app.close();
  await prisma.$disconnect();
});

it('a staff limit holds for questions asked together, and only for that person', async () => {
  const a = await newInstitute();
  const other = await staff(`other${n}`, 'TEACHER', a.orgId);
  await use(a, a.teacher.userId, '2020-01-05T00:00:00Z', 9); // another month never counts
  await a.head.call('put', path(`staff/${a.teacher.userId}`), { monthlyLimit: 3 }).expect(200);
  const asked = await Promise.all(Array.from({ length: 8 }, () => ask(a)));
  expect(asked.filter((r) => r.ok)).toHaveLength(3);
  expect(asked.filter((r) => !r.ok).every((r) => !r.ok && r.reason === 'staff_limit')).toBe(true);
  expect(await balance(a)).toBe(997);
  expect((await ask(a, other)).ok).toBe(true);
  expect((await view(a)).people.find((p) => p.userId === a.teacher.userId)).toMatchObject({ used: 3, monthlyLimit: 3, role: 'TEACHER', off: null });

  // A failed question's credit comes back, and so does its place in the limit.
  const used = asked.find((r) => r.ok) as { transactionId: string };
  await credits.refundFailedTurn(used.transactionId);
  expect((await ask(a)).ok).toBe(true);
  expect(await ask(a)).toEqual({ ok: false, reason: 'staff_limit' });
  await a.head.call('put', path(`staff/${a.teacher.userId}`), { monthlyLimit: null }).expect(200);
  expect((await ask(a)).ok).toBe(true);
});

it('a batch limit counts its students together, and not the staff', async () => {
  const a = await newInstitute();
  const b = await batch(a, 2);
  const free = await batch(a, 1);
  await a.head.call('put', path(`batches/${b.batchId}`), { monthlyLimit: 2 }).expect(200);
  await prisma.aiCreditTransaction.create({ data: { ledgerId: a.ledgerId, kind: 'DEBIT', amount: 1, reason: 'staff_assistant_turn', role: 'TEACHER', userId: a.teacher.userId, batchId: b.batchId } });
  const asked = await Promise.all([b.ids[0]!, b.ids[1]!, b.ids[0]!, b.ids[1]!].map((id) => question(a, id)));
  expect(asked.filter((r) => r.ok)).toHaveLength(2);
  expect(asked.filter((r) => !r.ok)).toEqual([{ ok: false, reason: 'batch_limit' }, { ok: false, reason: 'batch_limit' }]);
  expect((await question(a, free.ids[0]!)).ok).toBe(true);
  expect((await view(a)).batches.find((x) => x.batchId === b.batchId)).toMatchObject({ used: 2, monthlyLimit: 2 });

  // The student hears once a month.
  await Promise.all([1, 2].map(() => limits.tellStudent(a.orgId, b.ids[0]!, 'batch_limit')));
  expect(await prisma.notification.findMany({ where: { userId: b.ids[0]! }, select: { titleEn: true } })).toEqual([{ titleEn: 'Your batch has reached your institute’s AI limit for this month' }]);
});

it('switched off: nothing is taken, the reason is saved, and it can be switched back on', async () => {
  const a = await newInstitute();
  const { ids: [student] } = await batch(a, 1);
  for (const id of [a.teacher.userId, student!]) {
    await a.head.call('post', path(`people/${id}/off`), { reason: 'no' }).expect(422);
    await a.head.call('post', path(`people/${id}/off`), { reason: 'Used for another job' }).expect(200);
  }
  expect([await ask(a), await question(a, student!)]).toEqual([{ ok: false, reason: 'off' }, { ok: false, reason: 'off' }]);
  expect(await balance(a)).toBe(1000);
  expect(await prisma.aiCreditTransaction.count({ where: { ledgerId: a.ledgerId } })).toBe(0);
  expect((await view(a)).people.filter((p) => p.off?.reason === 'Used for another job')).toHaveLength(2); // the student too, with no use
  expect(await prisma.auditLog.findFirstOrThrow({ where: { action: 'ai_credits.person_switched_off', targetId: student! } })).toMatchObject({ actorUserId: a.head.userId, after: { reason: 'Used for another job' } });
  await limits.tellStudent(a.orgId, student!, 'off');
  await limits.tellStudent(a.orgId, student!, 'off');
  expect(await prisma.notification.count({ where: { userId: student! } })).toBe(1);

  await a.head.call('post', path(`people/${student}/on`)).expect(200);
  expect((await question(a, student!)).ok).toBe(true);
  // With the feature switched off, nothing set here applies.
  switchOn = false;
  expect((await ask(a)).ok).toBe(true);
  await a.head.call('get', 'academic/ai-credits/limits').expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
});

it('a Head can’t switch themselves off, limit a student, or reach another institute; a teacher can do nothing', async () => {
  const [a, b] = [await newInstitute(), await newInstitute()];
  const { batchId, ids: [student] } = await batch(b, 1);
  await a.head.call('post', path(`people/${a.head.userId}/off`), { reason: 'Testing this' }).expect(409);
  await b.head.call('put', path(`staff/${student}`), { monthlyLimit: 5 }).expect(404);
  await a.head.call('put', path(`staff/${b.teacher.userId}`), { monthlyLimit: 5 }).expect(404);
  await a.head.call('put', path(`batches/${batchId}`), { monthlyLimit: 5 }).expect(404);
  await a.head.call('post', path(`people/${student}/off`), { reason: 'Not yours' }).expect(404);
  for (const monthlyLimit of [0, -1, 1.5, 'x']) await b.head.call('put', path(`batches/${batchId}`), { monthlyLimit }).expect(422);
  await b.teacher.call('get', 'academic/ai-credits/limits').expect(403);
  await b.teacher.call('post', path(`people/${b.teacher.userId}/on`)).expect(403);
  expect(await prisma.aiCreditLimit.count({ where: { orgId: { in: [a.orgId, b.orgId] } } })).toBe(0);
});

it('the Head hears about each person’s unusual use once a day, even with two API copies', async () => {
  const a = await newInstitute();
  const steady = await staff(`steady${n}`, 'TEACHER', a.orgId);
  for (let d = 1; d <= 14; d++) await use(a, steady.userId, `2031-03-${String(d).padStart(2, '0')}T06:00:00Z`, 20);
  await use(a, steady.userId, '2031-03-15T06:00:00Z', 40); // twice their average
  await use(a, a.teacher.userId, '2031-03-15T06:00:00Z', 29);
  const sweep = (at: string) => limits.sweep(new Date(at));
  const mail = () => emails.filter((e) => e.to === a.head.email);
  await sweep('2031-03-15T07:00:00Z');
  expect(mail()).toHaveLength(0);

  await use(a, a.teacher.userId, '2031-03-15T07:00:00Z', 1);
  await Promise.all([sweep('2031-03-15T08:00:00Z'), sweep('2031-03-15T08:00:00Z')]);
  await sweep('2031-03-15T18:00:00Z');
  expect(mail().map((e) => e.subject)).toEqual(['RajyaRank: Unusual use of AI credits']);
  expect(mail()[0]!.html).toContain('30 credits today. Daily average over 14 days: 0.');
  expect(await prisma.notification.count({ where: { userId: a.head.userId, category: 'PAYMENT' } })).toBe(1);

  // Another person the same day, and the same person the next day.
  await use(a, steady.userId, '2031-03-15T09:00:00Z', 21);
  await sweep('2031-03-15T10:00:00Z');
  await use(a, a.teacher.userId, '2031-03-16T06:00:00Z', 50);
  await sweep('2031-03-16T07:00:00Z');
  expect(mail()).toHaveLength(3);
  expect(emails.some((e) => e.to === a.teacher.email)).toBe(false);

  await prisma.organization.update({ where: { id: a.orgId }, data: { isDemo: true } });
  await use(a, a.teacher.userId, '2031-03-17T06:00:00Z', 200);
  await sweep('2031-03-17T07:00:00Z');
  expect(mail()).toHaveLength(3);
});
