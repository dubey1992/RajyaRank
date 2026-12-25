/**
 * OL-04 — photos for the tutor, against a real database: who may send one, what
 * reaches Claude, and that deleting really deletes. Claude and S3 are mocked.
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
import { AgentService } from '../src/agent/agent.service';
import { TutorPhotosService } from '../src/agent/tutor-photos.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { S3Service } from '../src/s3/s3.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { jpegFixture } from './jpeg-fixture';

const prisma = new PrismaClient();
const tag = `ol04-${randomUUID().slice(0, 8)}`;
const on: Record<string, boolean> = {};
const files = new Map<string, Buffer>();
const students: string[] = [];
const chat = jest.fn();
let app: INestApplication;
let photos: TutorPhotosService;

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post' | 'delete', path: string, cookie: string) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
const upload = (cookie: string, file: Buffer = jpegFixture()) => api('post', 'agent/photos', cookie).attach('photo', file, 'photo.jpg');
const ask = (cookie: string, body: object) => api('post', 'agent/chat', cookie).send({ message: 'Help me with this sum.', ...body });
async function student(name: string, profile: object = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  students.push(userId);
  return { userId, cookie };
}

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const isOn = flags.isOn.bind(flags);
  const pausedFor = flags.pausedFor.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await pausedFor(viewer)).filter((k) => !on[k])]);
  const s3 = moduleRef.get(S3Service);
  jest.spyOn(s3, 'put').mockImplementation(async (key, body) => void files.set(key, body));
  jest.spyOn(s3, 'read').mockImplementation(async (key) => files.get(key) ?? Promise.reject(new Error('NoSuchKey')));
  jest.spyOn(s3, 'remove').mockImplementation(async (key) => void files.delete(key));
  photos = moduleRef.get(TutorPhotosService);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: chat } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  chat.mockReset().mockResolvedValue({ content: [{ type: 'text', text: 'First, what is 6 × 7?' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
  files.clear();
  Object.assign(on, { student_tutor: true, sign_in_options: true, tutor_photos: true, tutor_parent_consent: true, tutor_spend_guard: false, tutor_syllabus: false, official_lookups: false });
});
afterAll(async () => {
  await prisma.mediaAsset.deleteMany({ where: { ownerUserId: { in: students } } });
  await app?.close();
  await prisma.$disconnect();
});

it('a photo reaches Claude as a picture, and goes from the chat and the store when deleted', async () => {
  const me = await student('sum');
  const { id } = (await upload(me.cookie).expect(201)).body.data;
  expect([...files.values()][0]!.includes('SECRET-PLACE')).toBe(false);
  const { chatId } = (await ask(me.cookie, { photoId: id }).expect(201)).body.data;
  expect(chat.mock.calls[0]![0].messages[0].content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg', data: [...files.values()][0]!.toString('base64') } });

  await api('delete', `agent/photos/${id}`, me.cookie).expect(200);
  expect(files.size).toBe(0);
  expect((await api('get', 'agent/photos', me.cookie).expect(200)).body.data).toEqual([]);
  const message = await prisma.agentChatMessage.findFirstOrThrow({ where: { chatId, role: 'USER' } });
  expect(message).toMatchObject({ bodyText: 'Help me with this sum.', photoAssetId: null });
  await ask(me.cookie, { chatId }).expect(201);
  expect(JSON.stringify(chat.mock.calls.at(-1)![0].messages)).not.toContain('"image"');
});

it('refuses a PDF and anything over 5 MB', async () => {
  const me = await student('files');
  expect((await upload(me.cookie, Buffer.from('%PDF-1.7')).expect(409)).body.error.message).toMatch(/JPEG/);
  const big = await upload(me.cookie, Buffer.concat([jpegFixture(), Buffer.alloc(5 * 1024 * 1024)]));
  expect(big.status).toBe(413);
  expect(files.size).toBe(0);
});

it('stores nothing of a child’s before a parent agrees, and nothing while the switch is off', async () => {
  const child = await student('child', { isMinor: true, dateOfBirth: new Date('2019-05-04') });
  expect((await upload(child.cookie)).body.error.code).toBe('PARENT_CONSENT_REQUIRED');
  on.tutor_photos = false;
  const adult = await student('off');
  expect((await upload(adult.cookie)).status).toBeGreaterThanOrEqual(400);
  expect(files.size).toBe(0);
  expect(await prisma.mediaAsset.count({ where: { ownerUserId: { in: [child.userId, adult.userId] } } })).toBe(0);
});

it('one student can’t ask about, see or delete another’s photo', async () => {
  const [mine, other] = [await student('mine'), await student('other')];
  const { id } = (await upload(mine.cookie).expect(201)).body.data;
  await ask(other.cookie, { photoId: id }).expect(409);
  expect(chat).not.toHaveBeenCalled();
  expect(await prisma.agentChatMessage.count({ where: { chat: { userId: other.userId } } })).toBe(0);
  await api('delete', `agent/photos/${id}`, other.cookie);
  expect((await api('get', 'agent/photos', other.cookie)).body.data).toEqual([]);
  expect(files.size).toBe(1);
});

it('deletes photos after 30 days, even with the switch off', async () => {
  const me = await student('old');
  const [old, recent] = [(await upload(me.cookie)).body.data.id, (await upload(me.cookie)).body.data.id];
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
  await prisma.mediaAsset.update({ where: { id: old }, data: { createdAt: daysAgo(30.1) } });
  await prisma.mediaAsset.update({ where: { id: recent }, data: { createdAt: daysAgo(29.9) } });
  on.tutor_photos = false;
  await photos.deleteOld();
  expect((await api('get', 'agent/photos', me.cookie).expect(200)).body.data.map((r: { id: string }) => r.id)).toEqual([recent]);
  expect(files.size).toBe(1);
});
