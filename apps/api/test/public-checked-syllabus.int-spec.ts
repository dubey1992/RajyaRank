/**
 * OL-12 follow-up (B) — the public /exams/:examId/syllabus page falls back to
 * a checked AI-drafted syllabus (OL-12's syllabus library) only when RajyaRank
 * has none of its own concepts for the exam, and only while tutor_syllabus is
 * on. Also covers the sitemap's /syllabus-exam-ids picking up the same exam.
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
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { nameKey } from '../src/student/topic-match';

const prisma = new PrismaClient();
const tag = `ol12b-${randomUUID().slice(0, 8)}`;
const examNameEn = `${tag} Probationary Officer`;
const on: Record<string, boolean> = {};
let app: INestApplication;
let examId: string;

const api = (path: string) => request(app.getHttpServer()).get(`/api/v1/${path}`);
const topics = [{ subject: 'Reasoning', chapter: null, name: 'Puzzles', minutes: 60 }];

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? real.isOn(key, viewer));
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => [...(await real.pausedFor(viewer)).filter((k) => !on[k])]);
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  examId = (
    await prisma.exam.create({
      data: { code: tag, nameHi: `${tag} परीक्षा`, nameEn: examNameEn, stateId: (await prisma.state.findFirstOrThrow()).id, examBodyId: (await prisma.examBody.findFirstOrThrow()).id },
    })
  ).id;
}, 60_000);
beforeEach(() => {
  Object.assign(on, { public_syllabus: true, tutor_syllabus: true });
});
afterAll(async () => {
  await prisma.syllabusLibrary.deleteMany({ where: { title: { startsWith: tag } } });
  await prisma.exam.delete({ where: { id: examId } });
  await app.close();
  await prisma.$disconnect();
});

it('has no syllabus and no checked AI draft to fall back to yet', async () => {
  const res = await api(`exams/${examId}/syllabus`).expect(200);
  expect(res.body.data).toMatchObject({ syllabusAvailable: false, checkedAiDraft: null });
});

it('falls back to a checked AI draft, matched by the exam’s name, while tutor_syllabus is on', async () => {
  const library = await prisma.syllabusLibrary.create({
    data: { key: `${nameKey(examNameEn)}|en`, title: `${tag} draft`, locale: 'en', sourceTitle: 'Official notice', sourceUrl: 'https://example.gov.in/notice', topics, checkedAt: new Date() },
  });
  const onRes = await api(`exams/${examId}/syllabus`).expect(200);
  expect(onRes.body.data.checkedAiDraft).toMatchObject({ title: `${tag} draft`, locale: 'en', sourceUrl: 'https://example.gov.in/notice', topics });

  on.tutor_syllabus = false;
  const offRes = await api(`exams/${examId}/syllabus`).expect(200);
  expect(offRes.body.data.syllabusAvailable).toBe(false);
  expect(offRes.body.data.checkedAiDraft).toBeUndefined();
  on.tutor_syllabus = true;

  const idsOn = await api('syllabus-exam-ids').expect(200);
  expect(idsOn.body.data).toContain(examId);
  on.tutor_syllabus = false;
  const idsOff = await api('syllabus-exam-ids').expect(200);
  expect(idsOff.body.data).not.toContain(examId);
  on.tutor_syllabus = true;

  await prisma.syllabusLibrary.delete({ where: { id: library.id } });
});

it('a Hindi page gets the Hindi draft, and each language counts its own topics', async () => {
  const row = (locale: string, count: number) => ({ key: `${nameKey(examNameEn)}|${locale}`, title: `${tag} ${locale}`, locale, topics: Array(count).fill(topics[0]), checkedAt: new Date() });
  await prisma.syllabusLibrary.create({ data: row('en', 11) });
  const listed = async () => (await api('syllabus-exam-ids?dates=1').expect(200)).body.data.find((r: { id: string }) => r.id === examId);
  const draft = async (query: string) => (await api(`exams/${examId}/syllabus${query}`).expect(200)).body.data.checkedAiDraft;
  expect(await listed()).toMatchObject({ topics: { hi: 0, en: 11 } });
  expect(await draft('?locale=hi')).toMatchObject({ locale: 'en' });

  await prisma.syllabusLibrary.create({ data: row('hi', 10) });
  expect(await listed()).toMatchObject({ topics: { hi: 10, en: 11 } });
  expect(await draft('?locale=hi')).toMatchObject({ locale: 'hi' });
  expect(await draft('')).toMatchObject({ locale: 'en' });
  await prisma.syllabusLibrary.deleteMany({ where: { title: { startsWith: tag } } });
});

it('a checked AI-written row (shared_ai_syllabus, no official page) shows as source AI with no source link', async () => {
  const library = await prisma.syllabusLibrary.create({
    data: { key: `${nameKey(examNameEn)}|en`, title: `${tag} ai-draft`, locale: 'en', source: 'AI', topics, checkedAt: new Date() },
  });
  const res = await api(`exams/${examId}/syllabus`).expect(200);
  expect(res.body.data.checkedAiDraft).toMatchObject({ title: `${tag} ai-draft`, source: 'AI', sourceTitle: null, sourceUrl: null, topics });
  await prisma.syllabusLibrary.delete({ where: { id: library.id } });
});

it('an unchecked draft is never shown on the public page or the sitemap', async () => {
  await prisma.syllabusLibrary.create({
    data: { key: `${nameKey(examNameEn)}|en`, title: `${tag} unchecked`, locale: 'en', sourceTitle: 'Official notice', sourceUrl: 'https://example.gov.in/notice', topics, checkedAt: null },
  });
  const res = await api(`exams/${examId}/syllabus`).expect(200);
  expect(res.body.data.checkedAiDraft).toBeNull();
  const ids = await api('syllabus-exam-ids').expect(200);
  expect(ids.body.data).not.toContain(examId);
});
