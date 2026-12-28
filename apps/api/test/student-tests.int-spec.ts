/**
 * /student/tests — RV-03's "next test due" and "From <institute>" additions:
 * a test's real availableTo window surfaced as `dueAt`, and `fromInstitute`
 * telling an institute-owned test apart from a platform one. Also covers
 * /auth/me's new `orgName`, read by the same Home page.
 *
 * Leaves its own accounts and tests behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration student-tests.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { MeResponse, StudentTestListItem } from '@rajyarank/contracts';
import request from 'supertest';
import { institute, startApi } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `sttest-${randomUUID().slice(0, 8)}`;
let app: INestApplication;

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post', path: string, cookie = '') =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });

// email-code/verify lowercases the address before looking up its challenge —
// `name` must be lowercase too, or the destination won't match what was created.
async function student(name: string, orgId?: string) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02') } });
  if (orgId) await prisma.user.update({ where: { id: userId }, data: { orgId } });
  return { userId, cookie };
}

beforeAll(async () => {
  app = await startApi();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

test('fromInstitute and dueAt tell an institute test\'s real deadline apart from a platform one', async () => {
  const org = await institute(prisma, `${tag}-org`);
  const createdBy = randomUUID();
  const { id: examBodyId } = await prisma.examBody.findFirstOrThrow();
  const exam = await prisma.exam.create({ data: { code: tag, nameHi: tag, nameEn: tag, examBodyId } });

  const dueAt = new Date(Date.now() + 5 * 86_400_000);
  const instituteTest = await prisma.test.create({ data: { examId: exam.id, orgId: org.id, type: 'FULL_MOCK', titleHi: tag, titleEn: tag, freeDemo: true, createdBy } });
  const instituteVersion = await prisma.testVersion.create({ data: { testId: instituteTest.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy, publishedAt: new Date(), availableTo: dueAt } });
  await prisma.test.update({ where: { id: instituteTest.id }, data: { currentVersionId: instituteVersion.id } });

  const platformTest = await prisma.test.create({ data: { examId: exam.id, type: 'FULL_MOCK', titleHi: `${tag}-p`, titleEn: `${tag}-p`, freeDemo: true, createdBy } });
  const platformVersion = await prisma.testVersion.create({ data: { testId: platformTest.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy, publishedAt: new Date() } });
  await prisma.test.update({ where: { id: platformTest.id }, data: { currentVersionId: platformVersion.id } });

  const me = await student('listtests', org.id);
  const list = (await api('get', 'student/tests', me.cookie).expect(200)).body.data as StudentTestListItem[];

  expect(list.find((t) => t.testVersionId === instituteVersion.id)).toMatchObject({ fromInstitute: true, dueAt: dueAt.toISOString() });
  expect(list.find((t) => t.testVersionId === platformVersion.id)).toMatchObject({ fromInstitute: false, dueAt: null });
});

test('/auth/me carries the institute\'s name for its students, and null for a student with none', async () => {
  const org = await institute(prisma, `${tag}-named`);
  const withOrg = await student('withorg', org.id);
  const withoutOrg = await student('withoutorg');

  expect((await api('get', 'auth/me', withOrg.cookie).expect(200)).body.data as MeResponse).toMatchObject({ orgId: org.id, orgName: org.name });
  expect((await api('get', 'auth/me', withoutOrg.cookie).expect(200)).body.data as MeResponse).toMatchObject({ orgId: null, orgName: null });
});
