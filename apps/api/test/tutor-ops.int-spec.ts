import { PrismaClient } from '@prisma/client';
import { APIError } from '@anthropic-ai/sdk/error';
import { spendDay, TutorOpsService } from '../src/agent/tutor-ops.service';

/** OL-06 against a real database: the once-only emails and the once-per-15-
 *  minutes check depend on what the database does with updates at once. */
const db = new PrismaClient();
const HALF_LIMIT = { input_tokens: 0, output_tokens: 20_000_000 }; // $10 on Haiku 5.5
const HAIKU = 'claude-haiku-5-5';
let on: Set<string>;

function build() {
  const sendEmail = jest.fn(async (_job: { to: string; subject: string }) => undefined);
  const features = { isOn: async (k: string) => on.has(k), list: async () => [...on].map((key) => ({ key, enabled: true })) };
  const accuracySet = { latestRun: async () => null };
  const ops = new TutorOpsService({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5' } as never, db as never, { record: jest.fn() } as never, features as never, { sendEmail } as never, accuracySet as never);
  const create = jest.fn(async () => ({ usage: { input_tokens: 20, output_tokens: 5 } }));
  (ops as unknown as { client: unknown }).client = { messages: { create } };
  const subjects = () => [...new Set(sendEmail.mock.calls.map(([j]) => j.subject))];
  return { ops, create, sendEmail, subjects };
}
const makeDue = () => db.tutorOps.update({ where: { id: 'default' }, data: { healthClaimedAt: new Date(Date.now() - 15 * 60_000) } });

beforeEach(async () => {
  on = new Set(['student_tutor', 'tutor_spend_guard', 'tutor_health_check']);
  await db.aiSpendDay.deleteMany({ where: { day: spendDay() } });
  await db.tutorOps.deleteMany({});
});
afterAll(async () => {
  await db.aiSpendDay.deleteMany({ where: { day: spendDay() } });
  await db.tutorOps.deleteMany({});
  await db.$disconnect();
});

it('a spending day runs 6 AM to 6 AM Indian time', () => {
  expect(spendDay(new Date('2026-12-26T00:29:00Z'))).toBe('2026-12-25'); // 5:59 AM
  expect(spendDay(new Date('2026-12-26T00:30:00Z'))).toBe('2026-12-26'); // 6:00 AM
});

it('adds up answers that finish at the same time, and emails once at 80% and once at 100%', async () => {
  const { ops, sendEmail, subjects } = build();
  const admins = await db.user.count({ where: { kind: 'STAFF', status: 'ACTIVE', deletedAt: null, email: { not: null }, roles: { some: { role: { key: 'SUPER_ADMIN' } } } } });
  expect(admins).toBeGreaterThan(0);
  await ops.recordUsage(HALF_LIMIT, HAIKU);
  expect(sendEmail).not.toHaveBeenCalled();
  await Promise.all(Array.from({ length: 10 }, () => ops.recordUsage({ input_tokens: 0, output_tokens: 1_300_000 }, HAIKU))); // to $16.50
  expect((await ops.health()).spentTodayUsd).toBeCloseTo(16.5, 6);
  expect(sendEmail).toHaveBeenCalledTimes(admins);
  expect(await ops.isResting()).toBe(false);
  await Promise.all([ops.recordUsage(HALF_LIMIT, HAIKU), ops.recordUsage(HALF_LIMIT, HAIKU)]);
  expect(await ops.isResting()).toBe(true);
  expect(sendEmail).toHaveBeenCalledTimes(admins * 2);
  expect(subjects()).toHaveLength(4); // Hindi and English, twice
});

it('loses nothing when the first answers of a day finish together', async () => {
  const { ops } = build();
  await Promise.all(Array.from({ length: 20 }, () => ops.recordUsage({ input_tokens: 0, output_tokens: 1_000_000 }, HAIKU)));
  expect((await ops.health()).spentTodayUsd).toBeCloseTo(10, 6);
});

it('with the guard off, spending is counted but nobody is stopped or emailed', async () => {
  on.delete('tutor_spend_guard');
  const { ops, sendEmail } = build();
  for (let i = 0; i < 3; i++) await ops.recordUsage(HALF_LIMIT, HAIKU);
  expect(await ops.isResting()).toBe(false);
  expect((await ops.health()).spentTodayUsd).toBeCloseTo(30, 6);
  expect(sendEmail).not.toHaveBeenCalled();
});

it('a raised limit lets Free students back in and gets its own emails', async () => {
  const { ops, sendEmail } = build();
  await ops.recordUsage({ input_tokens: 0, output_tokens: 40_000_000 }, HAIKU);
  expect(await ops.isResting()).toBe(true);
  const before = sendEmail.mock.calls.length;
  await ops.setDailyLimit({ userId: 'x' } as never, 40);
  expect(await ops.isResting()).toBe(false);
  await ops.recordUsage(HALF_LIMIT, HAIKU);
  await ops.recordUsage({ input_tokens: 0, output_tokens: 4_000_000 }, HAIKU);
  expect(sendEmail.mock.calls.length).toBe(before * 2);
});

it('several API copies send one check per 15 minutes, and it counts as spending', async () => {
  const a = build();
  await Promise.all(Array.from({ length: 5 }, () => a.ops.checkHealthIfDue()));
  expect(a.create).toHaveBeenCalledTimes(1);
  await makeDue();
  await a.ops.checkHealthIfDue();
  expect(a.create).toHaveBeenCalledTimes(2);
  const health = await a.ops.health();
  expect(health.lastCheck).toMatchObject({ ok: true, error: null });
  expect(health.spentTodayUsd).toBeGreaterThan(0);
  expect(a.sendEmail).not.toHaveBeenCalled();
});

it('emails once when checks start failing and once when they work again', async () => {
  const { ops, create, sendEmail, subjects } = build();
  create.mockRejectedValueOnce(new APIError(401, {}, 'private provider text', {})).mockRejectedValueOnce(new APIError(401, {}, 'x', {}));
  await ops.checkHealthIfDue();
  expect((await ops.health()).lastCheck).toMatchObject({ ok: false, error: 'error 401' });
  const perAlert = sendEmail.mock.calls.length;
  expect(JSON.stringify(sendEmail.mock.calls)).not.toContain('private');
  await makeDue();
  await ops.checkHealthIfDue();
  expect(sendEmail).toHaveBeenCalledTimes(perAlert);
  await makeDue();
  await ops.checkHealthIfDue();
  expect(sendEmail).toHaveBeenCalledTimes(perAlert * 2);
  expect(subjects()).toHaveLength(4); // Hindi and English, twice
});

it('asks nothing while the switch is off', async () => {
  on.delete('tutor_health_check');
  const { ops, create } = build();
  await ops.checkHealthIfDue();
  expect(create).not.toHaveBeenCalled();
});
