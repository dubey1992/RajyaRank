/**
 * The dashboard reads "today" via Intl.DateTimeFormat(..., {timeZone:
 * 'Asia/Kolkata'}) (apps/web/app/[locale]/dashboard/page.tsx), so the study
 * plan's own notion of "today" must agree — it used to be UTC-only
 * (study-plan.service.ts's startOfDay), which disagreed with IST for the
 * ~5.5 hours a day between UTC 18:30 and 24:00 (IST past midnight). This
 * test fixes the system clock inside that window and checks the plan's
 * `today` endpoint reports the IST calendar date, not the UTC one.
 *
 * Leaves its own account behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';

const prisma = new PrismaClient();
const tag = `day-boundary-${randomUUID().slice(0, 8)}`;
let app: INestApplication;

const headers = (cookie: string) => ({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });

async function student(name: string) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const res = await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555' });
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { classLevel: '7', board: 'CBSE', onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02') } });
  return { userId, cookie: (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ') };
}

const istDateOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

afterEach(() => {
  jest.useRealTimers();
});

it('reports the IST calendar date as "today", even late at night UTC when IST has already rolled over', async () => {
  const { cookie } = await student('utc-late');

  // 2026-06-15T20:00:00Z is 2026-06-16T01:30 IST — already the 16th in IST
  // while still the 15th in UTC.
  const fixedNow = new Date('2026-06-15T20:00:00.000Z');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
  jest.setSystemTime(fixedNow);

  const res = await request(app.getHttpServer()).get('/api/v1/student/study-plan/today').set(headers(cookie));

  expect(res.status).toBe(200);
  expect(res.body.data.date).toBe(istDateOf(fixedNow));
  expect(res.body.data.date).toBe('2026-06-16');
});

it('still reports the same date as UTC during the day, when the two calendars agree', async () => {
  const { cookie } = await student('daytime');

  // 2026-06-15T09:00:00Z is 2026-06-15T14:30 IST — same calendar day either way.
  const fixedNow = new Date('2026-06-15T09:00:00.000Z');
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask'] });
  jest.setSystemTime(fixedNow);

  const res = await request(app.getHttpServer()).get('/api/v1/student/study-plan/today').set(headers(cookie));

  expect(res.status).toBe(200);
  expect(res.body.data.date).toBe('2026-06-15');
});
