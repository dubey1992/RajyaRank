/**
 * SEC-05 — sign-in codes can't be guessed by sending many tries at once, and
 * nobody can run up the SMS bill. Requires Postgres + a seeded DB. Run:
 * pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { OtpService } from '../src/auth/otp.service';
import { sha256 } from '../src/common/crypto.util';
import { ENV } from '../src/config/config.module';
import { NotificationService } from '../src/notifications/notification.service';
import { NotifierService, SMS_QUEUE, smsDayKey } from '../src/notifications/notifier.service';
import { RedisService } from '../src/redis/redis.service';
import { startApi } from './staff-fixture';

const prisma = new PrismaClient();
const LIMITS = { SMS_DAILY_BUDGET: 10, SMS_ABROAD_DAILY_BUDGET: 3, SMS_PER_NUMBER_DAILY: 4, SMS_PER_NUMBER_ABROAD_DAILY: 2, SMS_BLOCKED_PREFIXES: '+4470, +97150123' };
let app: INestApplication;
let otp: OtpService;
let redis: RedisService;
let told: jest.SpyInstance;
const indian = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
const abroad = () => `+9715${String(Math.floor(Math.random() * 1e7)).padStart(7, '0').replace(/^0/, '5')}`;
const ask = (phone: string) => otp.request(phone, 'SMS', 'STUDENT_LOGIN').then(() => 'sent', (e: { code: string }) => e.code);
const askAll = async (phones: string[]) => { const out: string[] = []; for (const p of phones) out.push(await ask(p)); return out; };

beforeAll(async () => {
  app = await startApi();
  otp = app.get(OtpService);
  redis = app.get(RedisService);
  Object.assign(app.get(ENV), LIMITS);
  told = jest.spyOn(app.get(NotificationService), 'tellSuperAdmins').mockResolvedValue(undefined);
}, 60_000);
beforeEach(async () => {
  told.mockClear();
  await redis.client.flushall();
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('guessing a code', () => {
  const challenge = (destination: string) =>
    prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination, codeHash: sha256('123456'), maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const tryCode = (to: string, code: string) => otp.verify(to, 'STUDENT_LOGIN', code).then(() => 'ok', (e: { code: string }) => e.code);

  it('checks only five of forty guesses sent at once', async () => {
    const to = `${randomUUID()}@example.com`;
    const { id } = await challenge(to);
    const results = await Promise.all(Array.from({ length: 40 }, (_, i) => tryCode(to, String(200_000 + i))));
    expect(results.filter((r) => r === 'AUTH_OTP_INVALID')).toHaveLength(5);
    expect(results.filter((r) => r === 'AUTH_OTP_TOO_MANY_ATTEMPTS')).toHaveLength(35);
    expect((await prisma.otpChallenge.findUniqueOrThrow({ where: { id } })).attempts).toBe(5);
    expect(await tryCode(to, '123456')).toBe('AUTH_OTP_TOO_MANY_ATTEMPTS');
  });

  it('takes the right code on the fifth try, and only once', async () => {
    const to = `${randomUUID()}@example.com`;
    await challenge(to);
    for (let i = 0; i < 4; i++) expect(await tryCode(to, '000000')).toBe('AUTH_OTP_INVALID');
    expect(await tryCode(to, '123456')).toBe('ok');
    expect(await tryCode(to, '123456')).toBe('AUTH_OTP_INVALID');
    const again = `${randomUUID()}@example.com`;
    await challenge(again);
    expect((await Promise.all([tryCode(again, '123456'), tryCode(again, '123456')])).filter((r) => r === 'ok')).toHaveLength(1);
  });
});

describe('daily SMS limits', () => {
  it('limits codes to one number, and more strictly outside India', async () => {
    const [here, there] = [indian(), abroad()];
    expect(await askAll(Array(5).fill(here))).toEqual(['sent', 'sent', 'sent', 'sent', 'RATE_LIMITED']);
    expect(await askAll(Array(3).fill(there))).toEqual(['sent', 'sent', 'RATE_LIMITED']);
  });

  it('never texts a blocked range, and saves no code for it', async () => {
    const phone = `+4470${String(Date.now()).slice(-8)}`;
    expect(await ask(phone)).toBe('RATE_LIMITED');
    expect(await ask('+971501234567')).toBe('RATE_LIMITED');
    expect(await prisma.otpChallenge.count({ where: { destination: phone } })).toBe(0);
    expect(await redis.client.llen(SMS_QUEUE)).toBe(0);
  });

  it('stops messages abroad without stopping India', async () => {
    expect(await askAll([abroad(), abroad(), abroad(), abroad()])).toEqual(['sent', 'sent', 'sent', 'RATE_LIMITED']);
    expect(told).toHaveBeenCalledTimes(1);
    expect(await ask(indian())).toBe('sent');
  });

  it('tells Super Admins once at 80% and once when the budget is used up', async () => {
    expect(await askAll(Array.from({ length: 7 }, indian))).not.toContain('RATE_LIMITED');
    expect(told).not.toHaveBeenCalled();
    expect(await askAll(Array.from({ length: 5 }, indian))).toEqual(['sent', 'sent', 'sent', 'RATE_LIMITED', 'RATE_LIMITED']);
    expect(told.mock.calls.map(([m]) => m.titleEn)).toEqual(['80% of today’s SMS limit is used', 'Today’s SMS limit is used up']);
  });

  it('keeps the last fifth of the day’s messages for codes', async () => {
    await redis.client.set(smsDayKey(), 8);
    await app.get(NotifierService).sendSms(indian(), 'A reminder');
    expect(await redis.client.llen(SMS_QUEUE)).toBe(0);
    expect(await ask(indian())).toBe('sent');
  });

  it('leaves email codes alone', async () => {
    await redis.client.set(smsDayKey(), 999);
    await expect(otp.request(`${randomUUID()}@example.com`, 'EMAIL', 'STUDENT_LOGIN')).resolves.toBeUndefined();
  });
});
