/**
 * Demo leads without an email, step 2 with its token, and the public
 * endpoints the marketing pages read. Adds and removes its own leads.
 *
 * Requires Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { INSTITUTE_TRIAL_DAYS } from '@rajyarank/contracts';
import { AgentService } from '../src/agent/agent.service';
import { AppModule } from '../src/app.module';
import { DEMO_TOKEN_TTL_MS, signDemoToken } from '../src/demo-requests/demo-token';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';

const prisma = new PrismaClient();
const institutionName = `Demo test ${randomUUID().slice(0, 8)}`;
const LEAD = { institutionName, contactName: 'Test Person', phone: '+919876543210' };
let app: INestApplication;
let visitor = 1;

/** Each call comes from a new address, so the limit of 5 a minute isn't met by accident. */
const call = (method: 'get' | 'post' | 'patch', path: string, body?: object, ip = `10.1.0.${visitor++}`) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set('x-forwarded-for', ip).send(body);
const newest = () => prisma.demoRequest.findFirstOrThrow({ where: { institutionName }, orderBy: { createdAt: 'desc' } });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication();
  (app as unknown as { set: (k: string, v: number) => void }).set('trust proxy', 1);
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
afterAll(async () => {
  await prisma.demoRequest.deleteMany({ where: { institutionName } });
  await app.close();
  await prisma.$disconnect();
});

describe('POST and PATCH /demo-requests', () => {
  it('saves a lead without an email, then step 2 updates the same lead', async () => {
    const saved = await call('post', 'demo-requests', { ...LEAD, audience: 'INSTITUTE', utmSource: 'poster' });
    expect(saved.status).toBe(201);
    expect(saved.body.data).toEqual({ ok: true, updateToken: expect.any(String) });
    expect(await newest()).toMatchObject({ email: null, phone: LEAD.phone, audience: 'INSTITUTE', utmSource: 'poster', whatsappOptIn: false, interests: [] });

    const step2 = { preferredCallTime: 'TOMORROW', interests: ['AI_TUTOR', 'ATTENDANCE'], email: 'a@example.com', whatsappOptIn: true };
    const updated = await call('patch', 'demo-requests', { token: saved.body.data.updateToken, ...step2 });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toEqual({ ok: true });
    expect(await newest()).toMatchObject({ ...step2, contactName: LEAD.contactName });
    expect(await prisma.demoRequest.count({ where: { institutionName } })).toBe(1);
  });

  it('still takes the old website’s form', async () => {
    const res = await call('post', 'demo-requests', { ...LEAD, email: 'old@example.com', studentCount: '120', hp: '' });
    expect(res.status).toBe(201);
    expect(res.body.data.ok).toBe(true);
    expect(await newest()).toMatchObject({ email: 'old@example.com', studentCount: 120 });
  });

  it('refuses an update without a token, with only the lead id, or too late', async () => {
    const { id, city } = await newest();
    const secret = process.env.JWT_ACCESS_SECRET!;
    expect((await call('patch', 'demo-requests', { city: 'Pune' })).status).toBe(422);
    const forged = await call('patch', 'demo-requests', { token: id, city: 'Pune' });
    expect([forged.status, forged.body.error.code]).toEqual([403, 'DEMO_TOKEN_INVALID']);
    const late = await call('patch', 'demo-requests', { token: signDemoToken(id, secret, Date.now() - DEMO_TOKEN_TTL_MS - 1000), city: 'Pune' });
    expect([late.status, late.body.error.code]).toEqual([410, 'DEMO_TOKEN_EXPIRED']);
    expect((await newest()).city).toBe(city);
  });

  it('limits updates to 5 a minute for one visitor', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call('patch', 'demo-requests', { token: 'x' }, '10.2.0.1')).status);
    expect(codes).toEqual([403, 403, 403, 403, 403, 429]);
  });

  it('keeps leads private', async () => {
    expect((await call('get', 'staff/demo-requests')).status).toBe(401);
  });
});

describe('what the marketing pages read', () => {
  it.each([[true, true, true], [true, false, false], [false, true, false]])('AI key %s and switch %s gives live %s', async (key, on, live) => {
    const a = jest.spyOn(app.get(AgentService), 'isEnabled').mockReturnValue(key);
    const b = jest.spyOn(app.get(FeatureFlagsService), 'isOn').mockResolvedValue(on);
    const res = await call('get', 'tutor-availability');
    expect(res.body.data).toEqual({ live });
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    a.mockRestore();
    b.mockRestore();
  });

  it('gives institute prices and the real trial, without platform fees', async () => {
    const { data } = (await call('get', 'institute-pricing')).body;
    const starter = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: 'STARTER' } });
    expect(data.plans.find((p: { code: string }) => p.code === 'STARTER').priceMonthlyMinor).toBe(starter.priceMonthlyMinor);
    expect(data.plans.some((p: { code: string }) => p.code === 'FREE_TRIAL')).toBe(false);
    expect(data.trial.days).toBe(INSTITUTE_TRIAL_DAYS);
    expect(JSON.stringify(data)).not.toMatch(/fee/i);
  });

  it('counts real content beside the two old numbers', async () => {
    const { data } = (await call('get', 'platform-stats')).body;
    for (const k of ['students', 'institutes', 'exams', 'lessons', 'questions', 'tests']) expect(typeof data[k]).toBe('number');
  });
});
