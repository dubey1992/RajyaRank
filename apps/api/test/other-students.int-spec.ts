/**
 * Student-to-student isolation — one student can never read, change, or
 * silently affect another student's own rows by guessing an id.
 *
 * Suggested by the Dec 2026 penetration test: other-institutes.int-spec.ts
 * proves this for institutes with a self-updating route list, but nothing
 * did the same for students, even though every service already checks
 * studentId ownership by hand — there is no @RequirePermission on these
 * routes (AccessGuard's own comment on "most student routes" says so), so
 * other-institutes.int-spec.ts's permission-reflection trick can't find
 * them the same way.
 *
 * OWNERSHIP_CONTROLLERS below names the controllers known to serve a
 * student's own rows (not shared catalogue content, which is gated by
 * entitlement, not ownership — see NOT_OWNERSHIP). Every non-public route
 * on one of them that takes an id, under `student/` or `agent/`, is either
 * in ROUTES, SILENT or NOT_OWNERSHIP, or this file's first test fails — so
 * a new route added to one of these controllers can't go untested. A new
 * route on a controller not in this set still needs a human to add it
 * here; that's the same limit other-institutes.int-spec.ts accepts for
 * ACADEMIC_HEAD-permissioned routes it finds by reflection.
 *
 * Two routes answer 200 for someone else's id too instead of 403/404 — a
 * deliberate silent no-op (`updateMany`/a guarded delete that only acts
 * when a row matches), not a leak — so they're checked by database state
 * instead of status code: see SILENT.
 *
 * Out of scope, deliberately: `student/batches/:id/*` (membership in a
 * batch, not row ownership — a cross-institute concern already covered by
 * other-institutes.int-spec.ts), `student/live-classes/:id/*` and
 * `student/pyq-papers/:id/download` (entitlement to a shared resource, same
 * bucket as `courses/:id`), and `self-learning/placement/:id/submit`
 * (ownership is checked — read the code — but exercising it needs a full
 * self-learning onboarding + seeded placement battery, better done in its
 * own spec than bolted onto this one).
 *
 * Leaves its own rows behind, so use a disposable database. Requires
 * Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { RequestMethod, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { S3Service } from '../src/s3/s3.service';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public.decorator';
import { startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `other-student-${randomUUID().slice(0, 8)}`;
const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
let app: INestApplication;
let a: { userId: string; call: Call };
let b: { userId: string; call: Call };

/** Signs a fresh student in over HTTP, the same dev-OTP-bypass path
 *  my-subjects.int-spec.ts uses. */
async function student(name: string): Promise<{ userId: string; call: Call }> {
  const email = `${tag}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 30)}-${randomUUID().slice(0, 6)}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const res = await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555' });
  if (res.status >= 300) throw new Error(`Sign-in failed for ${email}: ${JSON.stringify(res.body)}`);
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  const cookie = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  const csrf = /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '';
  return { userId, call: (method, path, body) => request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': csrf }).send(body) };
}

/** Letters only — topic-session titles get checked for a run of 6+ digits
 *  (looks like a phone number) and a hex id could accidentally have one. */
const letters = () => Array.from({ length: 12 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

/** One of everything a student owns by id. */
async function world(studentId: string) {
  const code = `otherstudent${letters()}`;

  const topic = await prisma.customTopic.create({ data: { studentId, name: code, subject: 'Maths' } });

  const quiz = await prisma.personalQuiz.create({ data: { studentId, title: code, customTopicId: topic.id } });
  const options = [{ key: 'A', text: 'x' }, { key: 'B', text: 'y' }];
  const question = await prisma.personalQuizQuestion.create({ data: { quizId: quiz.id, type: 'SINGLE_CHOICE', text: code, options, correctAnswer: ['A'] } });
  const attempt = await prisma.personalQuizAttempt.create({ data: { quizId: quiz.id, studentId, maxScore: 1 } });

  const plan = await prisma.studyPlan.create({ data: { studentId, dailyMinutesGoal: 30 } });
  const planItem = await prisma.planItem.create({ data: { planId: plan.id, scheduledFor: new Date(), kind: 'CUSTOM', customTopicId: topic.id } });

  const { id: paperAssetId } = await prisma.mediaAsset.create({ data: { ownerUserId: studentId, assetType: 'DOCUMENT', status: 'READY', mimeType: 'application/pdf', storageKey: `papers/${code}` } });
  const { id: uploadAssetId } = await prisma.mediaAsset.create({ data: { ownerUserId: studentId, assetType: 'DOCUMENT', status: 'READY', mimeType: 'application/pdf', storageKey: `papers/${code}-upload` } });
  const paper = await prisma.studentPaper.create({ data: { studentId, title: code, assetId: paperAssetId, questionCount: 5 } });
  const paperAttempt = await prisma.studentPaperAttempt.create({ data: { paperId: paper.id, studentId } });

  const draft = await prisma.syllabusDraft.create({ data: { studentId, title: code, locale: 'en', status: 'READY' } });

  const checkQuestionId = randomUUID();
  const session = await prisma.topicSession.create({
    data: {
      studentId,
      customTopicId: topic.id,
      content: {
        en: {
          teaching: { explanation: 'Already written.', examples: [] },
          check: { questions: [{ id: checkQuestionId, text: 'Q', options, correctKey: 'A', explanation: null }] },
        },
      },
    },
  });

  const doubt = await prisma.doubt.create({ data: { studentId, bodyText: code, status: 'ANSWERED' } });
  const ticket = await prisma.supportTicket.create({ data: { studentId, category: 'OTHER', subject: code, bodyText: code } });
  const notification = await prisma.notification.create({ data: { userId: studentId, category: 'DAILY_PLAN', titleHi: code, titleEn: code } });
  const { id: photoId } = await prisma.mediaAsset.create({ data: { ownerUserId: studentId, assetType: 'IMAGE', status: 'READY', mimeType: 'image/jpeg', storageKey: `tutor-photos/${randomUUID()}.jpg` } });

  const chat = await prisma.agentChat.create({ data: { userId: studentId, kind: 'STUDENT_TUTOR' } });
  const message = await prisma.agentChatMessage.create({ data: { chatId: chat.id, role: 'ASSISTANT', bodyText: code } });

  // A mock-test attempt: no sections needed — saveAnswer/submit/result only
  // read the testVersion's own fields plus its (possibly empty) sections.
  const test = await prisma.test.create({ data: { examId: (await prisma.exam.findFirstOrThrow()).id, type: 'FULL_MOCK', titleHi: code, titleEn: code, createdBy: studentId } });
  const testVersion = await prisma.testVersion.create({ data: { testId: test.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy: studentId, publishedAt: new Date() } });
  const testAttempt = await prisma.attempt.create({ data: { studentId, testVersionId: testVersion.id, expiresAt: new Date(Date.now() + 3_600_000), maxScore: 1 } });

  return { code, topic, quiz, question, attempt, planItem, paperAssetId, uploadAssetId, paper, paperAttempt, draft, session, checkQuestionId, doubt, ticket, notification, photoId, message, testAttempt };
}
type World = Awaited<ReturnType<typeof world>>;
type Row = { id: string };
/** The ids for the route's `:params`, in order, and the body it needs. */
type Ask = [(w: World) => Row[], ((w: World) => object)?];

const id = (r: { id: string }) => [{ id: r.id }];
const text = { bodyText: 'Hello' };

const ROUTES: Record<string, Ask> = {
  // My subjects / study plan
  'PATCH student/study-plan/custom-topics/:id': [(w) => id(w.topic), () => ({ name: 'Renamed' })],
  'DELETE student/study-plan/custom-topics/:id': [(w) => id(w.topic)],
  'PATCH student/study-plan/items/:id': [(w) => id(w.planItem), () => ({ status: 'DONE' })],
  'POST student/study-plan/items/:id/reschedule': [(w) => id(w.planItem), () => ({ toDate: soon(48) })],
  // My quizzes (AU-01/02, OL-13)
  'GET student/my-quizzes/:id': [(w) => id(w.quiz)],
  'DELETE student/my-quizzes/:id': [(w) => id(w.quiz)],
  'POST student/my-quizzes/:id/questions': [(w) => id(w.quiz), () => ({ type: 'SINGLE_CHOICE', text: 'New Q', options: [{ key: 'A', text: 'x' }, { key: 'B', text: 'y' }], correctAnswer: ['A'] })],
  'POST student/my-quizzes/:id/questions/bulk-text': [(w) => id(w.quiz), () => ({ text: 'Q: One?\nA) x\nB) y\nAnswer: A' })],
  'DELETE student/my-quizzes/:id/questions/:questionId': [(w) => [{ id: w.quiz.id }, { id: w.question.id }]],
  'POST student/my-quizzes/:id/attempts': [(w) => id(w.quiz)],
  'POST student/my-quizzes/attempts/:attemptId/submit': [(w) => id(w.attempt), (w) => ({ answers: { [w.question.id]: ['A'] } })],
  // My papers
  'POST student/my-papers/assets/:assetId/complete': [(w) => [{ id: w.uploadAssetId }]],
  'DELETE student/my-papers/:id': [(w) => id(w.paper)],
  'GET student/my-papers/:id/download': [(w) => id(w.paper)],
  'POST student/my-papers/:id/attempts': [(w) => id(w.paper)],
  'POST student/my-papers/attempts/:attemptId/submit': [(w) => id(w.paperAttempt), () => ({ answers: { '1': 'A' } })],
  // Syllabus drafts (OL-12)
  'GET student/syllabus-drafts/:id': [(w) => id(w.draft)],
  'POST student/syllabus-drafts/:id/save': [(w) => id(w.draft), () => ({ topics: [{ subject: 'Maths', chapter: 'A', name: 'Fractions', minutes: 20 }] })],
  // Topic sessions (OL-13)
  'GET student/topic-sessions/:id': [(w) => id(w.session)],
  'POST student/topic-sessions/:id/write': [(w) => id(w.session), () => ({ part: 'lesson', locale: 'en' })],
  'POST student/topic-sessions/:id/answers': [(w) => id(w.session), (w) => ({ part: 'check', locale: 'en', answers: { [w.checkQuestionId]: 'A' } })],
  // Doubts and support tickets
  'POST student/doubts/:id/reopen': [(w) => id(w.doubt)],
  'POST student/support-tickets/:id/replies': [(w) => id(w.ticket), () => text],
  // The tutor's own reply, rated
  'POST agent/chat/:messageId/feedback': [(w) => [{ id: w.message.id }], () => ({ rating: 'UP' })],
  // Mock-test attempts
  'PUT student/attempts/:attemptId/answers/:questionVersionId': [(w) => [{ id: w.testAttempt.id }, { id: randomUUID() }], () => ({ response: 'A', sequenceNo: 0, timeSpentMs: 0 })],
  'POST student/attempts/:attemptId/submit': [(w) => id(w.testAttempt)],
  'GET student/attempts/:attemptId/result': [(w) => id(w.testAttempt)],
};

/** Answers 200 either way — a deliberate silent no-op for someone else's
 *  id, not a leak. Checked by database state below, not status code. */
const SILENT = {
  'PATCH student/notifications/:id/read': true,
  'DELETE agent/photos/:id': true,
};

/** Has an id, but it names shared catalogue content gated by entitlement
 *  (same bucket as `courses/:id`), not a row the student owns. */
const NOT_OWNERSHIP: RegExp[] = [
  /\bstudent\/courses\/:id(\/|$)/,
  /\bstudent\/lessons\/:id(\/|$)/,
  /\bstudent\/exam-notices\/:id(\/|$)/,
  /\bstudent\/tests\/:testVersionId(\/|$)/,
];

/** The controllers known to serve a student's own rows. DoubtsController
 *  and SupportController also hold staff-side routes (`staff/...`); those
 *  are dropped below by requiring the path to start with `student/` or
 *  `agent/`. */
const OWNERSHIP_CONTROLLERS = new Set([
  'StudentController',
  'StudentTestsController',
  'SyllabusDraftController',
  'TopicSessionController',
  'NotificationsController',
  'DoubtsController',
  'SupportController',
  'TutorPhotosController',
  'AgentFeedbackController',
]);

/** Every id route on a student-owned controller. */
function allRoutes(): string[] {
  const found: string[] = [];
  for (const mod of app.get(ModulesContainer).values()) {
    for (const { metatype } of mod.controllers.values()) {
      if (!metatype || !OWNERSHIP_CONTROLLERS.has(metatype.name)) continue;
      const base = ([] as string[]).concat(Reflect.getMetadata(PATH_METADATA, metatype) ?? '')[0] ?? '';
      for (const name of Object.getOwnPropertyNames(metatype.prototype)) {
        const handler = metatype.prototype[name];
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined || Reflect.getMetadata(IS_PUBLIC_KEY, handler) || Reflect.getMetadata(IS_PUBLIC_KEY, metatype)) continue;
        const path = [base, Reflect.getMetadata(PATH_METADATA, handler) as string].map((p) => p.replace(/^\/|\/$/g, '')).filter(Boolean).join('/');
        if (!path.startsWith('student/') && !path.startsWith('agent/')) continue;
        found.push(`${RequestMethod[method]} ${path}`);
      }
    }
  }
  return found;
}

beforeAll(async () => {
  app = await startApi();
  // Every feature on: a paused one would refuse everybody and prove nothing.
  jest.spyOn(app.get(FeatureFlagsService), 'isOn').mockResolvedValue(true);
  jest.spyOn(app.get(FeatureFlagsService), 'pausedFor').mockResolvedValue([]);
  jest.spyOn(app.get(S3Service), 'presignAsset').mockResolvedValue('https://files.example/x');
  jest.spyOn(app.get(S3Service), 'remove').mockResolvedValue(undefined);
  // One pair of students reused everywhere below, each test building fresh
  // rows for `b` with world() — signing in fresh per test would run into
  // the real per-IP login limit (every call here shares one test IP).
  [a, b] = [await student('a'), await student('b')];
}, 60_000);
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

it('every id route on a student-owned controller is checked here, or marked silent', () => {
  const known = new Set([...Object.keys(ROUTES), ...Object.keys(SILENT)]);
  const found = allRoutes().filter((r) => r.includes(':') && !NOT_OWNERSHIP.some((like) => like.test(r)));
  expect(found.length).toBeGreaterThan(15);
  expect(found.filter((r) => !known.has(r))).toEqual([]);
  // A renamed or removed route must not leave an old line here that tests nothing.
  expect([...known].filter((r) => !found.includes(r))).toEqual([]);
});

it.each(Object.keys(ROUTES))('%s', async (route) => {
  const [rows, body] = ROUTES[route]!;
  const w = await world(b.userId);
  const [method, path] = route.split(' ') as [string, string];
  const ids = rows(w).map((r) => r.id);
  const url = path.replace(/:\w+/g, () => ids.shift()!);

  const verb = method.toLowerCase() as Parameters<Call>[0];
  const other = await a.call(verb, url, body?.(w));
  if (![403, 404].includes(other.status)) throw new Error(`Student A got ${other.status} for B's row: ${JSON.stringify(other.body).slice(0, 300)}`);
  expect(JSON.stringify(other.body)).not.toContain(w.code);

  const own = await b.call(verb, url, body?.(w));
  if ([401, 403, 404, 422].includes(own.status) || own.status >= 500) throw new Error(`Student B got ${own.status} for its own row: ${JSON.stringify(own.body).slice(0, 300)}`);
});

describe('silent no-ops', () => {
  it('marking someone else’s notification read changes nothing of theirs', async () => {
    const w = await world(b.userId);
    expect((await a.call('patch', `student/notifications/${w.notification.id}/read`)).status).toBe(200);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: w.notification.id } })).readAt).toBeNull();
    expect((await b.call('patch', `student/notifications/${w.notification.id}/read`)).status).toBe(200);
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: w.notification.id } })).readAt).not.toBeNull();
  });

  it('deleting someone else’s tutor photo leaves it in place', async () => {
    const w = await world(b.userId);
    expect((await a.call('delete', `agent/photos/${w.photoId}`)).status).toBe(200);
    expect(await prisma.mediaAsset.findUnique({ where: { id: w.photoId } })).not.toBeNull();
    expect((await b.call('delete', `agent/photos/${w.photoId}`)).status).toBe(200);
    expect(await prisma.mediaAsset.findUnique({ where: { id: w.photoId } })).toBeNull();
  });
});
