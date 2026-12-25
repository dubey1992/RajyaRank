/**
 * OL-13 — the official sites list and look-ups against a real database: who may
 * change the list, and that an exam fact reaches a student only with a source.
 * Claude is mocked.
 *
 * Leaves its own accounts behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DAILY_CHECKS } from '../src/agent/agent-quota.service';
import { AgentService } from '../src/agent/agent.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';

const prisma = new PrismaClient();
const tag = `ol13-${randomUUID().slice(0, 8)}`;
const on: Record<string, boolean> = {};
const claude = jest.fn();
let app: INestApplication;
let admin: string;
let examId: string;

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, cookie: string, body?: object) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' }).send(body);
const staff = async (workEmail: string) => cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/staff/login').send({ workEmail, password: 'RajyaRank@Dev1' }).expect(201));
async function student(name: string) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), targetExamId: examId } });
  return { userId, cookie };
}
const says = (...content: object[]) => ({ content, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
const readsNotices = () => claude.mockResolvedValueOnce({ ...says({ type: 'tool_use', id: 't1', name: 'get_exam_notices', input: {} }), stop_reason: 'tool_use' });
const reply = (text: string) => claude.mockResolvedValueOnce(says({ type: 'text', text }));

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? real.isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await real.pausedFor(viewer)).filter((k) => !on[k])]);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: claude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  examId = (await prisma.exam.create({ data: { code: tag, nameHi: 'BPSC परीक्षा', nameEn: 'BPSC test exam', stateId: (await prisma.state.findFirstOrThrow()).id, examBodyId: (await prisma.examBody.findFirstOrThrow()).id } })).id;
  admin = await staff('super-admin@rajyarank.dev');
}, 60_000);
beforeEach(() => {
  claude.mockReset();
  Object.assign(on, { student_tutor: true, sign_in_options: true, official_lookups: true, tutor_check_this: true, tutor_spend_guard: false });
});
afterAll(async () => {
  await prisma.officialSite.deleteMany({ where: { domain: { startsWith: tag } } });
  await prisma.officialNotice.deleteMany({ where: { examId } });
  await prisma.studentProfile.updateMany({ where: { targetExamId: examId }, data: { targetExamId: null } });
  await prisma.exam.delete({ where: { id: examId } });
  await app.close();
  await prisma.$disconnect();
});

describe('the list of official sites', () => {
  it('starts with national and state exam bodies, all switched on', async () => {
    const { data } = (await api('get', 'admin/official-sites', admin).expect(200)).body;
    const domains = data.filter((s: { active: boolean }) => s.active).map((s: { domain: string }) => s.domain);
    expect(domains).toEqual(expect.arrayContaining(['upsc.gov.in', 'ibps.in', 'ncert.nic.in', 'bpsc.bihar.gov.in', 'mpsc.gov.in', 'tnpsc.gov.in']));
  });

  it('a Super Admin adds, turns off and removes a site, and each is recorded', async () => {
    const domain = `${tag}.gov.in`;
    const body = { domain: `https://www.${domain}/exams`, nameHi: 'जाँच आयोग', nameEn: 'Test Commission' };
    const site = (await api('post', 'admin/official-sites', admin, body).expect(201)).body.data;
    expect(site).toMatchObject({ domain, active: true });
    await api('post', 'admin/official-sites', admin, body).expect(409);
    await api('post', 'admin/official-sites', admin, { ...body, domain: '*.gov.in' }).expect(422);
    expect((await api('patch', `admin/official-sites/${site.id}`, admin, { active: false }).expect(200)).body.data.active).toBe(false);
    await api('delete', `admin/official-sites/${site.id}`, admin).expect(200);
    await api('delete', `admin/official-sites/${site.id}`, admin).expect(404);
    const log = await prisma.auditLog.findMany({ where: { targetType: 'OfficialSite', targetId: site.id }, orderBy: { createdAt: 'asc' } });
    expect(log.map((l) => l.action)).toEqual(['official_site.added', 'official_site.updated', 'official_site.removed']);
  });

  it('nobody else can read or change it', async () => {
    for (const cookie of [(await student('list')).cookie, await staff('teacher@rajyarank.dev')]) {
      await api('get', 'admin/official-sites', cookie).expect(403);
      await api('post', 'admin/official-sites', cookie, { domain: 'bad.example', nameHi: 'नाम', nameEn: 'Name' }).expect(403);
    }
    await request(app.getHttpServer()).get('/api/v1/admin/official-sites').expect(401);
  });
});

describe('an exam fact in a chat', () => {
  const message = 'What is the application fee for the BPSC exam?';

  it('with no notice and no page: "not in the notice" with a link, and that is what is saved', async () => {
    const { cookie } = await student('none');
    readsNotices();
    reply('The fee is ₹600.');
    const { data } = (await api('post', 'agent/chat', cookie, { message }).expect(201)).body;
    expect(data.reply).toContain('This isn’t in the notice');
    expect(data.reply).toContain('https://bpsc.bihar.gov.in/');
    expect((await prisma.agentChatMessage.findUniqueOrThrow({ where: { id: data.messageId } })).bodyText).toBe(data.reply);
  });

  it('from a RajyaRank notice: its link and the day it was checked', async () => {
    const { cookie } = await student('notice');
    await prisma.officialNotice.create({
      data: { examId, noticeNumber: '1/2026', publishedDate: new Date(), publishedAt: new Date('2026-12-20T06:00:00Z'), status: 'PUBLISHED', titleHi: 'सूचना', titleEn: 'BPSC notice', bodyHi: 'शुल्क 600', bodyEn: 'Fee 600', sourceUrl: 'https://bpsc.bihar.gov.in/n.pdf', affectedConceptIds: [], eligibleQualifications: [], eligibleCategories: [] },
    });
    readsNotices();
    reply('The fee is ₹600.');
    const { data } = (await api('post', 'agent/chat', cookie, { message }).expect(201)).body;
    expect(data.reply).toBe('The fee is ₹600.\n\nSources:\n- RajyaRank notice, BPSC notice: https://bpsc.bihar.gov.in/n.pdf (checked by RajyaRank on 20 Dec 2026)');
  });

  it('with the switch off, the reply is passed on as before', async () => {
    on.official_lookups = false;
    const { cookie } = await student('off');
    reply('Please see the notice.');
    expect((await api('post', 'agent/chat', cookie, { message }).expect(201)).body.data.reply).toBe('Please see the notice.');
    expect(JSON.stringify(claude.mock.calls[0][0])).not.toContain('web_search');
  });
});

it('a student gets a few checks a day, and a refused check costs no question', async () => {
  const { cookie } = await student('checks');
  claude.mockResolvedValue(says({ type: 'text', text: '391' }));
  const ask = () => api('post', 'agent/chat', cookie, { message: 'What is 17 x 23?', check: true });
  for (let i = 0; i < DAILY_CHECKS; i++) await ask().expect(201);
  expect(claude.mock.calls.every(([body]) => body.model === 'claude-sonnet-5-6')).toBe(true);
  expect((await ask().expect(409)).body.error.message).toContain('Untick');
  expect((await api('get', 'agent/tutor-status', cookie)).body.data.usedToday).toBe(DAILY_CHECKS);
});
