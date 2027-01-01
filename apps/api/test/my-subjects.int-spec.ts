/**
 * OL-03 — "My subjects" against a real database: every way of adding a topic,
 * the photo that saves nothing by itself, links to RajyaRank's topics, and the
 * study plan and self-learning path that read them. Claude is mocked.
 *
 * Leaves its own accounts behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { MAX_SYLLABUS_PHOTO_BYTES, TOPIC_SOURCES } from '@rajyarank/contracts';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';
import { jpegFixture } from './jpeg-fixture';

const prisma = new PrismaClient();
// Letters only: it goes into topic names, and a long number in one is taken out.
const tag = `ol03-${randomUUID().slice(0, 8).replace(/\d/g, (d) => 'ghijklmnop'[Number(d)]!)}`;
const on = { sign_in_options: true, simple_start: true, tutor_parent_consent: true, my_subjects: true };
const claude = jest.fn();
let app: INestApplication;
let courseId: string;
let topicId: string;
let lessonExamId: string;

const headers = (cookie: string) => ({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' });
const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, cookie: string, body?: object) => request(app.getHttpServer())[method](`/api/v1/student/${path}`).set(headers(cookie)).send(body);
const readPhoto = (cookie: string, file = jpegFixture()) => request(app.getHttpServer()).post('/api/v1/student/my-subjects/read-photo').set(headers(cookie)).attach('photo', file, 'page.jpg');
const add = (cookie: string, names: string[], more: object = {}) => api('post', 'my-subjects/topics', cookie, { topics: names.map((name) => ({ subject: 'Maths', name })), ...more });
const owned = (userId: string) => prisma.customTopic.findMany({ where: { studentId: userId, deletedAt: null }, orderBy: { sequence: 'asc' } });
const claudeSays = (topics: object[]) => claude.mockResolvedValueOnce({ stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ topics }) }] });

async function student(name: string, profile: object = {}) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const res = await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555' });
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { classLevel: '7', board: 'CBSE', onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  return { userId, cookie: (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ') };
}
const CHILD = { isMinor: true, dateOfBirth: new Date(`${new Date().getFullYear() - 7}-01-05`), classLevel: '1' };

/** A Class 7 course with one topic, optionally an institute's own. */
async function course(name: string, topicEn: string, orgId?: string) {
  const like = await prisma.course.findFirstOrThrow({ where: { classLevel: 7, status: 'ACTIVE' } });
  const made = await prisma.course.create({
    data: {
      code: `${tag}-${name}`, titleHi: name, titleEn: name, stateId: like.stateId, examId: like.examId, classLevel: 7, status: 'ACTIVE', orgId,
      subjects: { create: { nameHi: 'गणित', nameEn: 'Maths', chapters: { create: { nameHi: 'अ', nameEn: 'A', topics: { create: { nameHi: `${topicEn} हिंदी`, nameEn: topicEn } } } } } },
    },
    include: { subjects: { include: { chapters: { include: { topics: true } } } } },
  });
  return { courseId: made.id, topicId: made.subjects[0]!.chapters[0]!.topics[0]!.id };
}

beforeAll(async () => {
  // This file signs in more students in a minute than one address may.
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => (key in on ? on[key as keyof typeof on] : real.isOn(key, viewer)));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => (await real.pausedFor(viewer)).filter((k) => !(k in on)));
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: claude } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  ({ courseId, topicId } = await course('own', `Zeta ${tag} numbers`));
  lessonExamId = (await prisma.lesson.findFirstOrThrow({ where: { deletedAt: null, currentVersion: { status: 'PUBLISHED' }, topic: { chapter: { subject: { course: { classLevel: null, orgId: null, status: 'ACTIVE' } } } } }, select: { topic: { select: { chapter: { select: { subject: { select: { course: { select: { examId: true } } } } } } } } } })).topic.chapter.subject.course.examId;
}, 60_000);
beforeEach(() => {
  Object.assign(on, { my_subjects: true, tutor_parent_consent: true });
  claude.mockReset();
});
afterAll(async () => {
  await prisma.course.updateMany({ where: { code: { startsWith: tag } }, data: { status: 'ARCHIVED', deletedAt: new Date() } });
  await app.close();
  await prisma.$disconnect();
});

describe('adding topics', () => {
  it('saves every source with the subject, chapter, class and board', async () => {
    const { userId, cookie } = await student('sources');
    for (const source of TOPIC_SOURCES) {
      const res = await api('post', 'my-subjects/topics', cookie, { source, topics: [{ subject: 'Science', chapter: 'Heat', name: `By ${source}` }] });
      expect(res.body.data).toMatchObject({ added: 1, skipped: 0 });
    }
    const rows = await owned(userId);
    expect(rows.map((r) => r.source)).toEqual([...TOPIC_SOURCES]);
    for (const r of rows) expect(r).toMatchObject({ subject: 'Science', moduleName: 'Heat', classLevel: '7', board: 'CBSE' });
    const { topics, classLevel } = (await api('get', 'my-subjects', cookie)).body.data;
    expect(classLevel).toBe('7');
    expect(topics[0]).toMatchObject({ subject: 'Science', chapter: 'Heat', name: 'By TYPED', source: 'TYPED', done: false });
  });

  it('has no limit, skips repeats, and lets a free student finish a topic', async () => {
    const { userId, cookie } = await student('many');
    const names = Array.from({ length: 60 }, (_, i) => `Topic ${i}`);
    expect((await add(cookie, names)).body.data.added).toBe(60);
    expect((await add(cookie, ['topic  5', 'New one', 'new one'])).body.data).toMatchObject({ added: 1, skipped: 2 });
    expect((await api('post', 'study-plan/custom-topics', cookie, { name: 'From the app', moduleName: 'Unit' })).status).toBe(201);
    expect((await api('get', 'study-plan/access-status', cookie)).body.data).toMatchObject({ hasActiveSubscription: true, customTopicCount: 62 });

    const today = (await api('get', 'study-plan/today', cookie)).body.data.items;
    expect((await api('patch', `study-plan/items/${today[0].id}`, cookie, { status: 'DONE' })).status).toBe(200);
    expect((await api('get', 'my-subjects', cookie)).body.data.topics.filter((t: { done: boolean }) => t.done)).toHaveLength(1);
    expect(await owned(userId)).toHaveLength(62);
  });

  it('refuses empty and oversized requests, and one student can’t touch another’s topic', async () => {
    const [a, b] = [await student('a'), await student('b')];
    expect((await add(a.cookie, [])).status).toBe(422);
    expect((await add(a.cookie, ['  '])).status).toBe(422);
    expect((await add(a.cookie, Array.from({ length: 201 }, (_, i) => `T${i}`))).status).toBe(422);
    const { id } = (await add(a.cookie, ['Mine'])).body.data.topics[0];
    expect((await api('patch', `study-plan/custom-topics/${id}`, b.cookie, { name: 'x' })).status).toBe(404);
    expect((await api('delete', `study-plan/custom-topics/${id}`, b.cookie)).status).toBe(404);
    expect((await api('get', 'my-subjects', b.cookie)).body.data.topics).toEqual([]);
  });
});

describe('links to RajyaRank topics', () => {
  it('links the right topic, follows a rename, and unlinks when the topic is gone', async () => {
    const { userId, cookie } = await student('links');
    const { topics } = (await add(cookie, [`Chapter 4: zeta ${tag} number`, 'Nothing like it'])).body.data;
    expect(topics.map((t: { match: { topicId: string } | null }) => t.match?.topicId ?? null)).toEqual([topicId, null]);
    await api('patch', `study-plan/custom-topics/${topics[0].id}`, cookie, { name: 'Something else' });
    await api('patch', `study-plan/custom-topics/${topics[1].id}`, cookie, { name: `Zeta ${tag} numbers`, subject: 'Mathematics' });
    expect((await owned(userId)).map((t) => t.topicId)).toEqual([null, topicId]);
    await prisma.course.update({ where: { id: courseId }, data: { status: 'ARCHIVED' } });
    expect((await api('get', 'my-subjects', cookie)).body.data.topics[1].match).toBeNull();
    await prisma.course.update({ where: { id: courseId }, data: { status: 'ACTIVE' } });
  });

  it('never links to another class, or to an institute the student isn’t in', async () => {
    const org = await prisma.organization.findFirstOrThrow();
    const own = await course('institute', `Omega ${tag}`, org.id);
    const outsider = await student('outsider');
    expect((await add(outsider.cookie, [`Omega ${tag}`])).body.data.topics[0].match).toBeNull();
    const other = await student('class8', { classLevel: '8' });
    expect((await add(other.cookie, [`Zeta ${tag} numbers`])).body.data.topics[0].match).toBeNull();
    const member = await student('member');
    await prisma.user.update({ where: { id: member.userId }, data: { orgId: org.id } });
    expect((await add(member.cookie, [`Omega ${tag}`])).body.data.topics[0].match.topicId).toBe(own.topicId);
  });
});

describe('a photo', () => {
  const PAGE = [{ subject: 'Maths', chapter: 'One', topic: `Zeta ${tag} numbers` }, { subject: 'Maths', chapter: 'One', topic: 'Shapes' }, { subject: 'EVS', chapter: '', topic: 'My family' }];

  it('with three topics gives three suggestions, saves nothing, and then saves only what was kept', async () => {
    const { userId, cookie } = await student('photo');
    claudeSays(PAGE);
    const res = await readPhoto(cookie);
    expect(res.status).toBe(200);
    expect(res.body.data.suggestions).toHaveLength(3);
    expect(res.body.data.suggestions[0]).toMatchObject({ name: `Zeta ${tag} numbers`, chapter: 'One', match: { topicId }, alreadyAdded: false });
    expect(await owned(userId)).toEqual([]);
    expect(await prisma.agentChat.count({ where: { userId } })).toBe(0);
    expect(await prisma.mediaAsset.count({ where: { ownerUserId: userId } })).toBe(0);
    await api('post', 'my-subjects/topics', cookie, { source: 'PHOTO', topics: [{ subject: 'EVS', name: 'My family and me' }] });
    expect(await owned(userId)).toEqual([expect.objectContaining({ name: 'My family and me', source: 'PHOTO' })]);
  });

  it('counts as one tutor question, given back when Claude fails', async () => {
    const { cookie } = await student('quota');
    const left = async () => (await request(app.getHttpServer()).get('/api/v1/agent/tutor-status').set(headers(cookie))).body.data.usedToday;
    claudeSays(PAGE);
    await readPhoto(cookie);
    expect(await left()).toBe(1);
    claude.mockResolvedValueOnce({ stop_reason: 'max_tokens', content: [], usage: { input_tokens: 1, output_tokens: 1 } });
    expect((await readPhoto(cookie)).body.error).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('one part at a time') });
    expect(await left()).toBe(1);
  });

  it('a Class 1 child needs a parent’s consent for the photo, but can type while waiting', async () => {
    const { cookie } = await student('child', CHILD);
    expect((await readPhoto(cookie)).body.error.code).toBe('PARENT_CONSENT_REQUIRED');
    expect(claude).not.toHaveBeenCalled();
    expect((await add(cookie, ['Counting to 20'])).body.data.added).toBe(1);
  });

  it('refuses a missing, fake or huge file without asking Claude', async () => {
    const { cookie } = await student('files');
    expect((await readPhoto(cookie, Buffer.from('<html>'))).status).toBe(409);
    expect((await api('post', 'my-subjects/read-photo', cookie)).status).toBe(409);
    expect((await readPhoto(cookie, Buffer.alloc(MAX_SYLLABUS_PHOTO_BYTES + 1, 0xff))).status).toBe(413);
    expect((await request(app.getHttpServer()).post('/api/v1/student/my-subjects/read-photo').attach('photo', jpegFixture(), 'x.jpg')).status).toBeGreaterThanOrEqual(401);
    expect(claude).not.toHaveBeenCalled();
  });
});

describe('the study plan', () => {
  const week = async (cookie: string) => (await api('get', 'study-plan/week', cookie)).body.data.flatMap((d: { items: { kind: string; titleEn: string }[] }) => d.items);

  it('mixes own topics with course lessons instead of leaving them to the end', async () => {
    const { cookie } = await student('mixed', { targetExamId: lessonExamId, classLevel: null });
    await add(cookie, ['Own one', 'Own two']);
    const kinds = (await week(cookie)).map((i: { kind: string }) => i.kind);
    expect(kinds.slice(0, 2)).toEqual(['LESSON', 'CUSTOM']);
    expect(kinds.filter((k: string) => k === 'CUSTOM')).toHaveLength(2);
  });

  it('gives a self-learner the path first, then own topics not already on it', async () => {
    const { userId, cookie } = await student('path', { learningGoal: 'SELF_LEARNING' });
    await prisma.learningPathTopic.create({ data: { studentId: userId, topicId, sequence: 0 } });
    await add(cookie, [`Zeta ${tag} numbers`, 'School project']);
    const items = await week(cookie);
    expect(items.map((i: { kind: string; titleEn: string }) => [i.kind, i.titleEn])).toEqual([['WEAK_TOPIC_DRILL', `Zeta ${tag} numbers`], ['CUSTOM', 'School project']]);
    on.my_subjects = false;
    await api('post', 'study-plan/regenerate', cookie);
    expect((await week(cookie)).map((i: { kind: string }) => i.kind)).toEqual(['WEAK_TOPIC_DRILL']);
  });
});

it('with the switch off, nothing new answers and the old limit of 3 is back', async () => {
  on.my_subjects = false;
  const { userId, cookie } = await student('off');
  for (const res of [await api('get', 'my-subjects', cookie), await add(cookie, ['x']), await readPhoto(cookie)]) expect(res.body.error.code).toBe('FEATURE_PAUSED');
  for (let i = 0; i < 3; i++) expect((await api('post', 'study-plan/custom-topics', cookie, { name: `Zeta ${tag} numbers` })).status).toBe(201);
  expect((await api('post', 'study-plan/custom-topics', cookie, { name: 'Fourth' })).body.error.code).toBe('SUBSCRIPTION_REQUIRED');
  expect((await api('get', 'study-plan/access-status', cookie)).body.data).toEqual({ hasActiveSubscription: false, freeTopicLimit: 3, customTopicCount: 3 });
  expect((await owned(userId)).map((t) => t.topicId)).toEqual([null, null, null]);
});
