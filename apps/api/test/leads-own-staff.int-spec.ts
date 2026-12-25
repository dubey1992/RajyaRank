/**
 * SEC-03 — RajyaRank's own sales leads and contact messages. Institute staff
 * hold `support.manage` for their own students, and must not reach these.
 *
 * Leaves its own accounts behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { NotifierService } from '../src/notifications/notifier.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `leads-${randomUUID().slice(0, 8)}`;
let app: INestApplication;
let lead: string;
let failedReply: string;
let message: string;
const who: Record<string, Call> = {};

beforeAll(async () => {
  app = await startApi();
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockResolvedValue(undefined as never);
  const { id: orgId } = await institute(prisma, tag);
  who.head = (await signInStaff(app, prisma, `${tag}-head@example.com`, 'ACADEMIC_HEAD', orgId)).call;
  // Has the right role, but works for an institute.
  who.instituteSupport = (await signInStaff(app, prisma, `${tag}-isup@example.com`, 'SUPPORT_AGENT', orgId)).call;
  who.support = (await signInStaff(app, prisma, `${tag}-sup@example.com`, 'SUPPORT_AGENT', null)).call;
  who.superAdmin = (await signInStaff(app, prisma, `${tag}-sa@example.com`, 'SUPER_ADMIN', null)).call;
  const row = await prisma.demoRequest.create({ data: { institutionName: tag, contactName: 'A Lead', phone: '+919876543210', email: 'lead@example.com', replies: { create: { authorUserId: 'x', toEmail: 'lead@example.com', subject: 's', bodyText: 'b', status: 'FAILED' } } }, include: { replies: true } });
  lead = row.id;
  failedReply = row.replies[0]!.id;
  message = (await prisma.contactMessage.create({ data: { name: tag, email: 'c@example.com', category: 'GENERAL', message: 'Hello' } })).id;
}, 60_000);
afterAll(async () => {
  await prisma.demoRequest.deleteMany({ where: { institutionName: tag } });
  await prisma.contactMessage.deleteMany({ where: { name: tag } });
  await app.close();
  await prisma.$disconnect();
});

const routes = (): Parameters<Call>[] => [
  ['get', 'staff/demo-requests'],
  ['post', `staff/demo-requests/${lead}/replies`, { subject: 'Hi', bodyText: 'Hi' }],
  ['post', `staff/demo-requests/${lead}/replies/${failedReply}/retry`],
  ['patch', `staff/demo-requests/${lead}/resolve`],
  ['get', 'staff/contact-messages'],
  ['patch', `staff/contact-messages/${message}/resolve`],
];

it.each(['head', 'instituteSupport'])('%s of an institute is refused everywhere', async (person) => {
  for (const route of routes()) {
    const res = await who[person]!(...route);
    expect([route[1], res.status]).toEqual([route[1], 403]);
    expect(JSON.stringify(res.body)).not.toContain(tag);
  }
  expect(await prisma.demoRequest.findUniqueOrThrow({ where: { id: lead } })).toMatchObject({ status: 'NEW' });
});

it.each(['support', 'superAdmin'])('%s of RajyaRank still sees and answers them', async (person) => {
  await prisma.demoRequestReply.update({ where: { id: failedReply }, data: { status: 'FAILED' } });
  for (const route of routes()) {
    const res = await who[person]!(...route);
    expect([route[1], res.status < 300]).toEqual([route[1], true]);
  }
  expect((await who[person]!('get', 'staff/demo-requests')).body.data.some((d: { id: string }) => d.id === lead)).toBe(true);
});
