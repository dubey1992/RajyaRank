/**
 * CL-02 — an Academic Head sees who used their own institute's AI credits,
 * never another institute's, and a teacher sees nothing.
 *
 * Leaves its own institutes behind (the audit log can't be deleted from), so
 * use a disposable database. Requires Postgres + a seeded DB. Run:
 * pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { AiActivityPage, AiActivitySummary } from '@rajyarank/contracts';
import { AppModule } from '../src/app.module';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';

const prisma = new PrismaClient();
const tag = `cl02-${randomUUID().slice(0, 8)}`;
const PASSWORD = 'Test@12345';
let app: INestApplication;
let switchOn = true;
type Agent = { get: (path: string) => request.Test };
let head: Agent;
let otherHead: Agent;
let teacher: Agent;
let ledgerId: string;
let batchId: string;

async function staff(orgId: string, role: 'ACADEMIC_HEAD' | 'TEACHER', name: string) {
  const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { key: role } });
  const email = `${tag}-${name.replace(/\W/g, '').toLowerCase()}@example.com`;
  const user = await prisma.user.create({
    data: { kind: 'STAFF', status: 'ACTIVE', email, emailVerified: true, displayName: name, orgId, passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }), roles: { create: { roleId } } },
  });
  const res = await request(app.getHttpServer()).post('/api/v1/auth/staff/login').send({ workEmail: email, password: PASSWORD });
  if (res.status >= 400) throw new Error(`login ${res.status}: ${JSON.stringify(res.body)}`);
  // By hand: the cookies are for localhost, and supertest calls 127.0.0.1.
  const cookie = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  return { id: user.id, agent: { get: (path: string) => request(app.getHttpServer()).get(path).set('Cookie', cookie) } };
}
const ids = { asha: `${tag}-asha`, teacher: '', formula: `${tag}-formula` };

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => (key === 'ai_activity_log' ? switchOn : real(key, viewer)));
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();

  const [org, other] = await Promise.all(['a', 'b'].map((x) => prisma.organization.create({ data: { name: `${tag}-${x}`, code: `${tag}-${x}` } })));
  ({ agent: head } = await staff(org!.id, 'ACADEMIC_HEAD', 'Head One'));
  ({ agent: otherHead } = await staff(other!.id, 'ACADEMIC_HEAD', 'Head Two'));
  ({ agent: teacher, id: ids.teacher } = await staff(org!.id, 'TEACHER', 'Teacher One'));
  await prisma.user.createMany({
    data: [
      { id: ids.asha, kind: 'STUDENT', status: 'ACTIVE', displayName: 'आशा "A"', orgId: org!.id },
      { id: ids.formula, kind: 'STUDENT', status: 'ACTIVE', displayName: '=HYPERLINK("x")', orgId: org!.id },
    ],
  });
  const batch = await prisma.batch.findFirstOrThrow();
  batchId = batch.id;
  const topic = await prisma.topic.findFirstOrThrow();
  ledgerId = (await prisma.orgAiCreditLedger.create({ data: { orgId: org!.id, balance: 50, studentDailyTutorLimit: 7 } })).id;
  const otherLedger = (await prisma.orgAiCreditLedger.create({ data: { orgId: other!.id } })).id;

  const student = { kind: 'DEBIT' as const, amount: 1, reason: 'student_tutor_turn', action: 'student_tutor', role: 'STUDENT' };
  const byStaff = { kind: 'DEBIT' as const, amount: 1, reason: 'staff_assistant_turn', role: 'TEACHER', userId: ids.teacher };
  const at = (iso: string) => new Date(iso);
  await prisma.aiCreditTransaction.createMany({
    data: [
      // 18:29 UTC is 23:59 in India; one minute later it is the next day there.
      { ...student, ledgerId, userId: ids.asha, batchId, topicId: topic.id, createdAt: at('2026-03-10T18:29:00Z') },
      { ...student, ledgerId, userId: ids.asha, batchId, createdAt: at('2026-03-10T18:30:00Z') },
      { ...student, ledgerId, userId: ids.formula, createdAt: at('2026-03-11T06:00:00Z') },
      { ...byStaff, ledgerId, action: 'draft_nudge', batchId, createdAt: at('2026-03-12T06:00:00Z') },
      { ...byStaff, ledgerId, action: 'draft_questions', createdAt: at('2026-03-12T07:00:00Z') },
      { ...byStaff, ledgerId, action: 'get_radar_alerts', createdAt: at('2026-03-12T08:00:00Z') },
      { ...byStaff, ledgerId, action: null, createdAt: at('2026-03-12T09:00:00Z') },
      { ledgerId, kind: 'DEBIT', amount: 1, reason: 'staff_assistant_turn', action: 'draft_nudge', createdAt: at('2026-03-09T06:00:00Z') }, // before CL-01
      { ledgerId, kind: 'CREDIT', amount: 40, reason: 'top_up', createdAt: at('2026-03-11T06:00:00Z') },
      { ...student, ledgerId: otherLedger, userId: `${tag}-elsewhere`, createdAt: at('2026-03-11T06:00:00Z') },
    ],
  });
  await prisma.user.create({ data: { id: `${tag}-elsewhere`, kind: 'STUDENT', status: 'ACTIVE', displayName: 'Other Institute Child', orgId: other!.id } });
  const failed = await prisma.aiCreditTransaction.create({ data: { ...student, ledgerId, userId: ids.asha, createdAt: at('2026-03-11T06:00:00Z') } });
  await prisma.aiCreditTransaction.create({ data: { ledgerId, kind: 'CREDIT', amount: 1, reason: 'failed_turn_refund', refundOfId: failed.id, createdAt: at('2026-03-11T06:01:00Z') } });
}, 60_000);

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

const MARCH = { from: '2026-03-01', to: '2026-03-31' };
const url = (path: string, q: object) => `/api/v1/academic/ai-credits/${path}?${new URLSearchParams({ ...MARCH, ...q } as Record<string, string>)}`;
async function get<T>(path: string, q: object = {}, as = head): Promise<T> {
  const res = await as.get(url(path, q));
  expect(res.status).toBe(200);
  return res.body.data as T;
}

it('lists each credit with its person, batch, feature and topic, newest first', async () => {
  const page = await get<AiActivityPage>('activity');
  expect(page.total).toBe(8); // the refunded one is left out
  expect(page.rows.map((r) => r.feature)).toEqual(['STAFF_CHAT', 'RADAR_EXPLANATION', 'QUESTION_DRAFT', 'NUDGE_DRAFT', 'TUTOR_QUESTION', 'TUTOR_QUESTION', 'TUTOR_QUESTION', 'NUDGE_DRAFT']);
  expect(page.rows[6]).toMatchObject({ userName: 'आशा "A"', role: 'STUDENT', batch: { id: batchId }, topic: { nameEn: expect.any(String) }, credits: 1 });
  expect(page.rows[7]).toMatchObject({ userId: null, userName: null, role: null });
});

it.each([
  ['person', () => ({ userId: ids.asha }), 2],
  ['name', () => ({ name: 'teach' }), 4],
  ['Hindi name', () => ({ name: 'आशा' }), 2],
  ['name of someone elsewhere', () => ({ name: 'Other Institute' }), 0],
  ['role', () => ({ role: 'STUDENT' }), 3],
  ['batch', () => ({ batchId }), 3],
  ['tutor questions', () => ({ feature: 'TUTOR_QUESTION' }), 3],
  ['nudge drafts', () => ({ feature: 'NUDGE_DRAFT' }), 2],
  ['staff chat', () => ({ feature: 'STAFF_CHAT' }), 1],
  ['one Indian day', () => ({ from: '2026-03-10', to: '2026-03-10' }), 1],
  ['the next Indian day', () => ({ from: '2026-03-11', to: '2026-03-11' }), 2],
  ['several at once', () => ({ role: 'TEACHER', batchId, name: 'teach' }), 1],
])('filter by %s: the table, totals, daily chart and CSV agree', async (_name, q, want) => {
  const filter = q();
  const [page, sum, csv] = await Promise.all([get<AiActivityPage>('activity', filter), get<AiActivitySummary>('summary', filter), head.get(url('activity/export', filter))]);
  expect(page.total).toBe(want);
  expect(sum.creditsUsed).toBe(want);
  expect(sum.byDay.reduce((n, d) => n + d.credits, 0)).toBe(want);
  expect(sum.byFeature.reduce((n, f) => n + f.credits, 0)).toBe(want);
  expect(csv.text.trim().split('\r\n')).toHaveLength(want + 1);
});

it('sums up the range', async () => {
  const sum = await get<AiActivitySummary>('summary');
  expect(sum).toMatchObject({ creditsUsed: 8, creditsAdded: 40, person: null });
  expect(sum.byDay).toHaveLength(31);
  expect(sum.byDay.filter((d) => d.credits)).toEqual([{ day: '2026-03-09', credits: 1 }, { day: '2026-03-10', credits: 1 }, { day: '2026-03-11', credits: 2 }, { day: '2026-03-12', credits: 4 }]);
  expect(sum.topPeople.map((p) => [p.userName, p.role, p.credits])).toEqual([['Teacher One', 'TEACHER', 4], ['आशा "A"', 'STUDENT', 2], ['=HYPERLINK("x")', 'STUDENT', 1]]);
  expect(sum.byRole).toContainEqual({ role: null, credits: 1 });
  expect((await get<AiActivitySummary>('summary', { userId: ids.asha })).person).toMatchObject({ userName: 'आशा "A"', dailyLimit: 7 });
  expect((await get<AiActivitySummary>('summary', { userId: ids.teacher })).person).toMatchObject({ role: 'TEACHER', dailyLimit: null });
});

it('a Head never sees another institute, even by asking for its people', async () => {
  expect((await get<AiActivityPage>('activity', {}, otherHead)).rows.map((r) => r.userName)).toEqual(['Other Institute Child']);
  expect(await get<AiActivityPage>('activity', { userId: ids.asha }, otherHead)).toMatchObject({ total: 0, rows: [] });
  const sum = await get<AiActivitySummary>('summary', { userId: ids.asha }, otherHead);
  expect(sum).toMatchObject({ creditsUsed: 0, creditsAdded: 0, person: null });
  expect((await otherHead.get(url('activity/export', {}))).text).not.toContain('आशा');
});

it.each(['activity', 'summary', 'activity/export'])('%s: a teacher and a visitor are refused, and so is the Head while the switch is off', async (path) => {
  expect((await teacher.get(url(path, {}))).status).toBe(403);
  expect((await request(app.getHttpServer()).get(url(path, {}))).status).toBe(401);
  switchOn = false;
  const paused = await head.get(url(path, {}));
  switchOn = true;
  expect(paused.status).toBe(409);
});

it('the CSV opens safely in a spreadsheet, in both languages', async () => {
  const en = await head.get(url('activity/export', { role: 'STUDENT' }));
  expect(en.headers['content-type']).toContain('text/csv');
  expect(en.text).toContain(`"'=HYPERLINK(""x"")"`);
  expect(en.text).toContain('"आशा ""A"""');
  expect(en.text).toContain('"2026-03-10","23:59"');
  const hi = await head.get(url('activity/export', { locale: 'hi' }));
  expect(hi.text).toContain('"ट्यूटर से सवाल"');
  expect(hi.text).toContain('"ट्रैकिंग शुरू होने से पहले"');
});

it('refuses wrong or too long ranges, and records looks and downloads', async () => {
  for (const q of [{ from: '2026-04-01' }, { from: '2025-01-01' }, { from: '2026-02-31' }, { from: 'x' }]) expect((await head.get(url('activity', q))).status).toBe(422);
  const orgId = (await prisma.orgAiCreditLedger.findUniqueOrThrow({ where: { id: ledgerId } })).orgId;
  const audits = await prisma.auditLog.findMany({ where: { targetId: orgId, action: { startsWith: 'ai_credits.' } } });
  expect(new Set(audits.map((a) => a.action))).toEqual(new Set(['ai_credits.activity_viewed', 'ai_credits.summary_viewed', 'ai_credits.activity_exported']));
  expect(JSON.stringify(audits)).not.toContain('आशा');
});
