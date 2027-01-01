/**
 * CL-01 — every AI credit spent names a person, and a failed turn's credit
 * comes back once only. Also runs the migration on the table as it was before.
 *
 * Leaves its own institute behind, like the other suites here: use a
 * disposable database. Requires Postgres. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { AuditService } from '../src/audit/audit.service';
import { AiCreditsService } from '../src/billing/ai-credits.service';
import type { PrismaService } from '../src/prisma/prisma.service';

const prisma = new PrismaClient();
const credits = new AiCreditsService(prisma as unknown as PrismaService, {} as AuditService, { within: (_o: string, _l: string, _w: object, take: (db: unknown) => unknown) => take(prisma) } as never);
const tag = `cl01-${randomUUID().slice(0, 8)}`;
let orgId: string;
const balance = async () => (await prisma.orgAiCreditLedger.findUniqueOrThrow({ where: { orgId } })).balance;

beforeAll(async () => {
  orgId = (await prisma.organization.create({ data: { name: tag, code: tag } })).id;
  await credits.creditFromTopUp(orgId, 5);
});
afterAll(() => prisma.$disconnect());

it('saves the person, and refunds a failed turn once even when asked twice at the same time', async () => {
  const teacher = { userId: `${tag}-teacher`, roleKeys: ['TEACHER' as const] };
  const failed = await credits.debitOneForTurn(orgId, teacher, 'chat-1');
  const answered = await credits.debitOneForStudentTurn(orgId, `${tag}-student`, 'chat-2');
  if (!failed.ok || !answered.ok) throw new Error('expected both credits to be taken');
  await credits.annotateTransaction(answered.transactionId, { topicId: 'topic-1' });
  expect(await balance()).toBe(3);

  await Promise.all([credits.refundFailedTurn(failed.transactionId), credits.refundFailedTurn(failed.transactionId)]);
  await credits.refundFailedTurn(failed.transactionId);
  expect(await balance()).toBe(4);

  const rows = await prisma.aiCreditTransaction.findMany({ where: { ledger: { orgId }, reason: { not: 'top_up' } } });
  expect(rows).toHaveLength(3);
  expect(rows.find((r) => r.id === answered.transactionId)).toMatchObject({ userId: `${tag}-student`, role: 'STUDENT', chatId: 'chat-2', topicId: 'topic-1', action: 'student_tutor' });
  expect(rows.find((r) => r.kind === 'CREDIT')).toMatchObject({ reason: 'failed_turn_refund', refundOfId: failed.transactionId, amount: 1, userId: teacher.userId, role: 'TEACHER', chatId: 'chat-1' });

  // A credit that came back isn't counted as used.
  expect((await credits.getUsageBreakdown(orgId)).byAction).toEqual([{ action: 'student_tutor', amount: 1 }]);
});

it('the migration keeps old rows as they were', async () => {
  const sql = readFileSync(join(__dirname, '../prisma/migrations/20261227090000_cl01_ai_credit_user/migration.sql'), 'utf8');
  const undo = new Error('undo'); // everything below is rolled back
  await expect(
    prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE SCHEMA "${tag}"`);
      await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${tag}"`);
      await tx.$executeRawUnsafe('CREATE TABLE ai_credit_transactions (id text PRIMARY KEY, ledger_id text NOT NULL, amount int NOT NULL, reason text NOT NULL, action text, batch_id text, created_at timestamp(3) NOT NULL DEFAULT now())');
      await tx.$executeRawUnsafe("INSERT INTO ai_credit_transactions (id, ledger_id, amount, reason) VALUES ('old', 'l', 1, 'staff_assistant_turn')");
      for (const statement of sql.split(';').filter((s) => s.trim())) await tx.$executeRawUnsafe(statement);
      const rows = await tx.$queryRawUnsafe('SELECT id, amount, reason, user_id, role, chat_id, topic_id, refund_of_id FROM ai_credit_transactions');
      expect(rows).toEqual([{ id: 'old', amount: 1, reason: 'staff_assistant_turn', user_id: null, role: null, chat_id: null, topic_id: null, refund_of_id: null }]);
      throw undo;
    }),
  ).rejects.toBe(undo);
});
