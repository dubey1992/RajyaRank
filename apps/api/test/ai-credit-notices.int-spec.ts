/** UF-06: an Academic Head is warned once a month at 80% used and when credits
 *  run out, and gets a statement that adds up. Requires Postgres + a seeded
 *  DB (a copy). Run: pnpm test:integration ai-credit-notices. */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { AiCreditNoticesView } from '@rajyarank/contracts';
import { AiCreditNoticesService } from '../src/billing/ai-credit-notices.service';
import { AiCreditsService } from '../src/billing/ai-credits.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService, type EmailJob } from '../src/notifications/notifier.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `uf06-${randomUUID().slice(0, 8)}`;
const mine = new Set<string>();
const emails: EmailJob[] = [];
let switchOn = true;
let app: INestApplication;
let notices: AiCreditNoticesService;
let batch: { id: string; nameEn: string };
let n = 0;

interface Institute { orgId: string; ledgerId: string; headId: string; head: Call; email: string }
async function newInstitute(): Promise<Institute> {
  const code = `${tag}-${++n}`;
  const org = await institute(prisma, code);
  mine.add(org.id);
  const email = `${code}-head@example.com`;
  const { userId, call } = await signInStaff(app, prisma, email, 'ACADEMIC_HEAD', org.id);
  const ledger = await prisma.orgAiCreditLedger.create({ data: { orgId: org.id } });
  return { orgId: org.id, ledgerId: ledger.id, headId: userId, head: call, email };
}
/** Adds to the log and the balance together, as the product does. */
async function add(ledgerId: string, at: string, amount: number, reason = 'monthly_allotment') {
  await prisma.aiCreditTransaction.create({ data: { ledgerId, kind: 'CREDIT', amount, reason, createdAt: new Date(at) } });
  await prisma.orgAiCreditLedger.update({ where: { id: ledgerId }, data: { balance: { increment: amount } } });
}
async function use(ledgerId: string, at: string, times: number, more: { action?: string; batchId?: string } = {}) {
  await prisma.aiCreditTransaction.createMany({ data: Array.from({ length: times }, () => ({ ledgerId, kind: 'DEBIT' as const, amount: 1, reason: 'student_tutor_turn', role: 'STUDENT', action: 'student_tutor', createdAt: new Date(at), ...more })) });
  await prisma.orgAiCreditLedger.update({ where: { id: ledgerId }, data: { balance: { decrement: times } } });
}
const sweep = (at: string) => notices.sweep(new Date(at));
const mail = ({ email }: Institute) => emails.filter((e) => e.to === email).map((e) => e.subject);
const alerts = ({ orgId }: Institute) => prisma.aiCreditAlert.findMany({ where: { orgId }, orderBy: { createdAt: 'asc' } }).then((rows) => rows.map((r) => `${r.month} ${r.threshold}`));

beforeAll(async () => {
  app = await startApi();
  const flags = app.get(FeatureFlagsService);
  const real = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => (key === 'ai_credit_notices' ? switchOn && mine.has(viewer?.orgId ?? '') : key === 'ai_activity_log' || real(key, viewer)));
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockImplementation(async (job) => void emails.push(job));
  notices = app.get(AiCreditNoticesService);
  batch = await prisma.batch.findFirstOrThrow({ select: { id: true, nameEn: true } });
});
beforeEach(() => void (switchOn = true));
afterAll(async () => {
  await prisma.orgAiCreditLedger.deleteMany({ where: { orgId: { in: [...mine] } } });
  await app.close();
  await prisma.$disconnect();
});

describe('alerts', () => {
  it('come once a month each, at 80% and at 0, even with two API copies', async () => {
    const a = await newInstitute();
    await add(a.ledgerId, '2031-03-01T00:00:00Z', 100);
    await use(a.ledgerId, '2031-03-05T00:00:00Z', 79);
    await sweep('2031-03-05T01:00:00Z');
    expect(await alerts(a)).toEqual([]);

    await use(a.ledgerId, '2031-03-06T00:00:00Z', 2);
    await Promise.all([sweep('2031-03-06T01:00:00Z'), sweep('2031-03-06T01:00:00Z')]);
    await sweep('2031-03-06T02:00:00Z');
    expect(mail(a)).toEqual(['RajyaRank: 81% of AI credits used']);

    await use(a.ledgerId, '2031-03-07T00:00:00Z', 19);
    await Promise.all([sweep('2031-03-07T01:00:00Z'), sweep('2031-03-07T01:00:00Z')]);
    await sweep('2031-03-20T01:00:00Z');
    expect(mail(a)).toEqual(['RajyaRank: 81% of AI credits used', 'RajyaRank: AI credits are used up']);
    expect(await prisma.notification.count({ where: { userId: a.headId, category: 'PAYMENT' } })).toBe(2);

    // Empty since last month: no new alert until something is used again.
    await sweep('2031-04-01T00:00:00Z');
    expect(await alerts(a)).toEqual(['2031-03 80', '2031-03 100']);
    await add(a.ledgerId, '2031-04-02T00:00:00Z', 10, 'top_up');
    await use(a.ledgerId, '2031-04-03T00:00:00Z', 8);
    await sweep('2031-04-03T01:00:00Z');
    expect(await alerts(a)).toEqual(['2031-03 80', '2031-03 100', '2031-04 80']);
  });

  it('only say "used up" when both limits are passed at once, in the Head’s language', async () => {
    const a = await newInstitute();
    await prisma.user.update({ where: { id: a.headId }, data: { locale: 'hi' } });
    await add(a.ledgerId, '2031-03-01T00:00:00Z', 5);
    await use(a.ledgerId, '2031-03-02T00:00:00Z', 5);
    await sweep('2031-03-02T01:00:00Z');
    expect(mail(a)).toEqual(['RajyaRank: AI क्रेडिट खत्म हो गए हैं']);
    expect(emails.at(-1)!.html).toContain('/hi/admin/ai-credits');
  });

  it('ignore a credit that came back after a failed question', async () => {
    const a = await newInstitute();
    await add(a.ledgerId, '2031-03-01T00:00:00Z', 5);
    await use(a.ledgerId, '2031-03-02T00:00:00Z', 4);
    const failed = await prisma.aiCreditTransaction.findFirstOrThrow({ where: { ledgerId: a.ledgerId, kind: 'DEBIT' } });
    await app.get(AiCreditsService).refundFailedTurn(failed.id);
    await sweep('2031-03-02T01:00:00Z'); // 2 left of 5
    expect(await alerts(a)).toEqual([]);
  });

  it('skip demo and suspended institutes, and everyone while the switch is off', async () => {
    const [demo, suspended, off] = [await newInstitute(), await newInstitute(), await newInstitute()];
    await prisma.organization.update({ where: { id: demo.orgId }, data: { isDemo: true } });
    await prisma.organization.update({ where: { id: suspended.orgId }, data: { status: 'SUSPENDED' } });
    for (const { ledgerId } of [demo, suspended, off]) {
      await add(ledgerId, '2031-02-10T00:00:00Z', 1);
      await use(ledgerId, '2031-03-02T00:00:00Z', 1);
    }
    switchOn = false;
    await sweep('2031-03-02T01:00:00Z');
    expect(await alerts(off)).toEqual([]);
    switchOn = true;
    await sweep('2031-03-02T01:00:00Z');
    expect([await alerts(demo), await alerts(suspended), await alerts(off)]).toEqual([[], [], ['2031-03 100']]);
    expect(await prisma.aiCreditStatement.count({ where: { orgId: { in: [demo.orgId, suspended.orgId] } } })).toBe(0);
  });
});

describe('monthly statement', () => {
  let a: Institute;
  beforeAll(async () => {
    a = await newInstitute();
    await add(a.ledgerId, '2031-04-10T00:00:00Z', 100);
    await use(a.ledgerId, '2031-04-30T18:29:59Z', 10); // the last second of April in India
    await use(a.ledgerId, '2031-04-30T18:30:00Z', 7, { batchId: batch.id }); // the first second of May
    await add(a.ledgerId, '2031-05-01T00:00:00Z', 50);
    await add(a.ledgerId, '2031-05-10T00:00:00Z', 200, 'top_up');
    await add(a.ledgerId, '2031-05-11T00:00:00Z', 3, 'admin_adjustment');
    await use(a.ledgerId, '2031-05-12T00:00:00Z', 4, { action: 'draft_nudge' });
    await use(a.ledgerId, '2031-05-31T18:29:59Z', 1, { action: 'something_new' });
    // Asked in May, given back in June: counts in neither.
    await use(a.ledgerId, '2031-05-31T18:29:58Z', 1, { action: 'failed' });
    const failed = await prisma.aiCreditTransaction.findFirstOrThrow({ where: { ledgerId: a.ledgerId, action: 'failed' } });
    await app.get(AiCreditsService).refundFailedTurn(failed.id);
    await prisma.aiCreditTransaction.updateMany({ where: { refundOfId: failed.id }, data: { createdAt: new Date('2031-05-31T18:30:20Z') } });
    await use(a.ledgerId, '2031-06-01T00:00:00Z', 2);
  });

  it('is made once, an hour into the new month, and adds up', async () => {
    await sweep('2031-05-31T19:00:00Z'); // 00:30 on 1 June in India
    expect(await prisma.aiCreditStatement.count({ where: { orgId: a.orgId } })).toBe(0);
    await Promise.all([sweep('2031-05-31T19:30:00Z'), sweep('2031-05-31T19:30:00Z')]);
    await sweep('2031-06-15T00:00:00Z');
    const rows = await prisma.aiCreditStatement.findMany({ where: { orgId: a.orgId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      month: '2031-05', opening: 90, granted: 50, toppedUp: 200, otherAdded: 3, used: 12, closing: 331,
      details: {
        byFeature: [{ feature: 'TUTOR_QUESTION', credits: 7 }, { feature: 'NUDGE_DRAFT', credits: 4 }, { feature: 'STAFF_CHAT', credits: 1 }],
        byBatch: [{ batchId: batch.id, nameEn: batch.nameEn, credits: 7 }, { batchId: null, nameEn: 'No batch', credits: 5 }],
      },
    });
    expect(mail(a)).toEqual(['RajyaRank: AI credit statement for May 2031']);
  });

  it('matches the activity log and the live balance, and the next month starts where it ended', async () => {
    const log = await a.head('get', 'academic/ai-credits/summary?from=2031-05-01&to=2031-05-31').expect(200);
    const body = log.body.data ?? log.body;
    expect([body.creditsUsed, body.creditsAdded]).toEqual([12, 253]);
    await sweep('2031-07-01T00:00:00Z');
    const june = await prisma.aiCreditStatement.findUniqueOrThrow({ where: { orgId_month: { orgId: a.orgId, month: '2031-06' } } });
    const { balance } = await prisma.orgAiCreditLedger.findUniqueOrThrow({ where: { id: a.ledgerId } });
    expect([june.opening, june.used, june.closing]).toEqual([331, 2, balance]);
  });

  it('isn’t made for an institute that had no credits', async () => {
    const empty = await newInstitute();
    await sweep('2031-06-02T00:00:00Z');
    expect(await prisma.aiCreditStatement.count({ where: { orgId: empty.orgId } })).toBe(0);
  });

  it('can be seen and downloaded by this institute’s Head only', async () => {
    const res = await a.head('get', 'academic/ai-credits/statements').expect(200);
    const view = (res.body.data ?? res.body) as AiCreditNoticesView;
    expect(view.statements.map((s) => s.month)).toEqual(['2031-06', '2031-05']);
    expect(view.lastAlert).toBeNull();
    const pdf = `academic/ai-credits/statements/${view.statements[1]!.id}/pdf`;
    for (const locale of ['hi', 'en']) {
      const file = await a.head('get', `${pdf}?locale=${locale}`).expect(200).expect('Content-Type', 'application/pdf');
      expect((file.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    }

    const other = await newInstitute();
    const seen = await other.head('get', 'academic/ai-credits/statements').expect(200);
    expect((seen.body.data ?? seen.body).statements).toEqual([]);
    await other.head('get', pdf).expect(404);
    for (const role of ['TEACHER', 'CONTENT_ADMIN'] as const) {
      const { call } = await signInStaff(app, prisma, `${tag}-${role.toLowerCase()}@example.com`, role, a.orgId);
      await call('get', 'academic/ai-credits/statements').expect(403);
      await call('get', pdf).expect(403);
    }
    switchOn = false;
    await a.head('get', 'academic/ai-credits/statements').expect(409);
    await a.head('get', pdf).expect(409);
  });
});
