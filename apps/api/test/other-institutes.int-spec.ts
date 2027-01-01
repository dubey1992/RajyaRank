/**
 * SEC-04 — one institute can never read or change another's rows by id.
 *
 * The list of routes is read from the controllers themselves. Every route with
 * an id that an Academic Head may call must be in `ROUTES` or, with a reason,
 * in `NOT_ONE_INSTITUTES`. So a new route that nobody thought about fails here.
 *
 * For each route the Head of institute A asks for institute B's row and must be
 * refused. Then the Head of B makes the same call, which must not be refused:
 * that proves the ids were real and the first answer wasn't luck.
 *
 * Leaves its own rows behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { RequestMethod, type INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { PrismaClient, type ContentStatus } from '@prisma/client';
import { ROLE_PERMISSIONS } from '@rajyarank/auth';
import { PERMISSION_KEY, type RequirePermissionMeta } from '../src/authz/decorators';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public.decorator';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { S3Service } from '../src/s3/s3.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `other-${randomUUID().slice(0, 8)}`;
const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000);
let app: INestApplication;
type Head = { userId: string; orgId: string; call: Call };
let a: Head;
let b: Head;

/** One of everything an institute owns. `status` is for whatever has a review. */
async function world(status: ContentStatus, head = b) {
  const { orgId } = head;
  const id = randomUUID().slice(0, 8);
  const code = `${tag}-${id}`;
  const names = { nameHi: code, nameEn: code };
  const titles = { titleHi: code, titleEn: code };
  const createdBy = head.userId;
  const { id: stateId } = await prisma.state.findFirstOrThrow();
  const { id: examBodyId } = await prisma.examBody.findFirstOrThrow();
  const exam = await prisma.exam.create({ data: { code, ...names, examBodyId, orgId } });
  const newCourse = (n: number) => prisma.course.create({ data: { code: `${code}-${n}`, stateId, examId: exam.id, ...titles, status: 'ACTIVE', orgId } });
  const [course, course2] = [await newCourse(1), await newCourse(2)];
  const subject = await prisma.subject.create({ data: { courseId: course.id, ...names } });
  const chapter = await prisma.chapter.create({ data: { subjectId: subject.id, ...names } });
  const topic = await prisma.topic.create({ data: { chapterId: chapter.id, ...names } });
  const lesson = await prisma.lesson.create({ data: { topicId: topic.id, lessonType: 'TEXT' } });
  const version = await prisma.lessonVersion.create({ data: { lessonId: lesson.id, versionNumber: 1, status, ...titles, createdBy } });
  const asset = await prisma.mediaAsset.create({ data: { ownerUserId: createdBy, assetType: 'DOCUMENT', status: 'READY', mimeType: 'application/pdf', storageKey: code } });
  const question = await prisma.question.create({ data: { subjectId: subject.id, duplicateFingerprint: code, createdBy } });
  const questionVersion = await prisma.questionVersion.create({ data: { questionId: question.id, versionNumber: 1, status, type: 'SINGLE_CHOICE', textEn: code, options: [], correctAnswer: {}, createdBy } });
  await prisma.question.update({ where: { id: question.id }, data: { currentVersionId: questionVersion.id } });
  const approved = await prisma.questionVersion.create({ data: { questionId: question.id, versionNumber: 2, status: 'APPROVED', type: 'SINGLE_CHOICE', textEn: code, options: [], correctAnswer: {}, createdBy } });
  const test = await prisma.test.create({ data: { examId: exam.id, orgId, type: 'FULL_MOCK', ...titles, createdBy } });
  const testVersion = await prisma.testVersion.create({ data: { testId: test.id, versionNumber: 1, status, durationMinutes: 30, createdBy } });
  await prisma.test.update({ where: { id: test.id }, data: { currentVersionId: testVersion.id } });
  const section = await prisma.testSection.create({ data: { testVersionId: testVersion.id, ...names } });
  const paper = await prisma.previousYearPaper.create({ data: { examId: exam.id, orgId, ...titles, year: 2025, assetId: asset.id, status, createdBy } });
  const concept = await prisma.concept.create({ data: { examId: exam.id, code, ...names, lessons: { create: { lessonId: lesson.id } }, questions: { create: { questionId: question.id } } } });
  const student = await prisma.user.create({ data: { kind: 'STUDENT', status: 'ACTIVE', email: `${code}@example.com`, displayName: code, orgId, studentProfile: { create: { fullName: code, dateOfBirth: new Date('2012-01-01') } } }, include: { studentProfile: true } });
  const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { key: 'TEACHER' } });
  const teacher = await prisma.user.create({ data: { kind: 'STAFF', status: 'ACTIVE', email: `${code}-t@example.com`, displayName: code, orgId, staffProfile: { create: { fullName: code, workEmail: `${code}-t@example.com` } }, roles: { create: { roleId } }, assignments: { create: { scope: 'ORG', orgId } } } });
  const newBatch = (n: number) => prisma.batch.create({ data: { courseId: course.id, orgId, code: `${code}-${n}`, ...names } });
  const [batch, batch2] = [await newBatch(1), await newBatch(2)];
  await prisma.batchCourse.create({ data: { batchId: batch.id, courseId: course2.id } });
  const schedule = await prisma.batchSchedule.create({ data: { batchId: batch.id, dayOfWeek: 1, startMinute: 600, endMinute: 660 } });
  const session = await prisma.batchSession.create({ data: { batchId: batch.id, startsAt: soon(24), endsAt: soon(25), teacherId: teacher.id } });
  const membership = await prisma.batchMembership.create({ data: { batchId: batch.id, studentId: student.id, status: 'ACTIVE' } });
  const leave = await prisma.teacherLeaveRequest.create({ data: { teacherId: teacher.id, sessionId: session.id, reason: code } });
  const live = await prisma.liveClass.create({ data: { courseId: course.id, orgId, hostUserId: head.userId, ...titles, startsAt: soon(24), durationMinutes: 30, embedUrl: 'https://www.youtube.com/embed/aaaaaaaaaaa', createdBy } });
  const doubt = await prisma.doubt.create({ data: { studentId: student.id, orgId, lessonId: lesson.id, bodyText: code } });
  const ticket = await prisma.supportTicket.create({ data: { studentId: student.id, orgId, category: 'OTHER', subject: code, bodyText: code } });
  const rating = await prisma.courseRating.create({ data: { courseId: course.id, userId: student.id, rating: 1 } });
  const product = await prisma.product.create({ data: { kind: 'BUNDLE', orgId, ...titles, priceMinor: 100 } });
  const order = await prisma.order.create({ data: { userId: student.id, productId: product.id, amountMinor: 100, status: 'PAID' } });
  const invitation = await prisma.staffInvitation.create({ data: { email: `${code}-i@example.com`, fullName: code, orgId, roleKeys: ['TEACHER'], assignments: [], tokenHash: code, expiresAt: soon(24), invitedBy: createdBy } });
  const pack = await prisma.product.create({ data: { kind: 'AI_CREDIT_PACK', ...titles, priceMinor: 100 } });
  const packOrder = await prisma.order.create({ data: { userId: head.userId, productId: pack.id, amountMinor: 100, status: 'PAID' } });
  const statement = await prisma.aiCreditStatement.create({ data: { orgId, month: id, opening: 0, granted: 0, toppedUp: 0, otherAdded: 0, used: 0, closing: 0, details: { byFeature: [], byBatch: [] } } });
  const suggestion = await prisma.courseChangeRequest.create({ data: { courseId: course.id, orgId, requestedBy: createdBy, changes: {}, note: code } });
  const template = await prisma.batchMatchRuleTemplate.create({ data: { orgId, ...names, conditions: [] } });
  await prisma.studentRiskSignal.create({ data: { studentId: student.id, orgId, riskLevel: 'HIGH', inactiveDays: 9 } });
  // What a pack made in the admin portal looks like: no institute on it, only on its items.
  const item = await prisma.product.create({ data: { kind: 'LESSON', lessonId: lesson.id, orgId, ...titles, priceMinor: 0, active: false } });
  const plainPack = await prisma.product.create({ data: { kind: 'BUNDLE', ...titles, priceMinor: 100, bundleItems: { create: { itemProductId: item.id } } } });
  await prisma.coupon.create({ data: { code, type: 'PERCENT', value: 5, courseId: course.id } });
  return { id, code, plainPack, exam, course, course2, subject, chapter, topic, lesson, version, asset, question, questionVersion, approved, test, testVersion, section, paper, concept, student, teacher, batch, batch2, schedule, session, membership, leave, live, doubt, ticket, rating, product, order, packOrder, template, invitation, suggestion, statement };
}
type World = Awaited<ReturnType<typeof world>>;
type Row = { id: string };
/** The ids for the route's `:params`, in order, and the body it needs. */
type Ask = [(w: World) => Row[], ((w: World) => object)?, ContentStatus?];

const all = (prefix: string, pick: Ask[0], routes: Record<string, true | Ask[1] | [Ask[1] | undefined, ContentStatus]>) =>
  Object.fromEntries(
    Object.entries(routes).map(([route, more]) => {
      const [method, path] = route.split(' ');
      const [body, status] = Array.isArray(more) ? more : [more === true ? undefined : more, undefined];
      return [`${method} ${prefix}${path}`, [pick, body as Ask[1], status] satisfies Ask];
    }),
  );
const text = { bodyText: 'Hello' };
const seq = () => ({ sequence: 3 });
const named = () => ({ nameHi: 'नाम', nameEn: 'Name' });
const price = () => ({ priceMinor: 100, enabled: true });

const ROUTES: Record<string, Ask> = {
  // People
  ...all('admin/staff/invitations/:id', (w) => [w.invitation], { 'POST /resend': true, 'POST /revoke': true, 'POST /set-password': () => ({ password: 'Strong#Pass123' }) }),
  ...all('admin/staff/:id', (w) => [w.teacher], {
    'GET ': true, 'PATCH ': () => ({ fullName: 'New Name', roleKeys: ['TEACHER'] }), 'PATCH /status': () => ({ status: 'SUSPENDED' }), 'POST /assignments': () => ({ assignments: [] }), 'POST /force-password-reset': true, 'POST /revoke-sessions': true,
  }),
  ...all('admin/students/:id', (w) => [w.student], {
    'PATCH ': () => ({ fullName: 'New Name' }), 'PATCH /status': () => ({ status: 'SUSPENDED' }), 'POST /force-password-reset': true, 'POST /revoke-sessions': true, 'POST /delete': true,
    'GET /parent-consent': true, 'POST /parent-consent': true, 'POST /parent-consent/withdraw': true, 'PATCH /date-of-birth': () => ({ dateOfBirth: '2011-01-01', reason: 'Checked the school record' }),
  }),
  'GET admin/customer-lookup/:id': [(w) => [w.student]],
  'GET admin/analytics/student-performance/:studentId': [(w) => [w.student]],
  'POST admin/analytics/at-risk-students/:studentId/message': [(w) => [w.student], () => ({ bodyHi: 'नमस्ते', bodyEn: 'Hello' })],
  'GET admin/analytics/test-roster/:testVersionId': [(w) => [w.testVersion]],
  // Batches and attendance
  ...all('admin/batches/:id', (w) => [w.batch], {
    'GET ': true, 'PATCH ': () => ({ nameEn: 'New' }), 'GET /members': true, 'POST /members': (w) => ({ identifiers: [w.student.email] }), 'POST /courses': (w) => ({ courseId: w.course.id }), 'POST /schedules': () => ({ dayOfWeek: 2, startMinute: 600, endMinute: 660 }),
    'POST /schedules/clash-check': (w) => ({ teacherId: w.teacher.id, dayOfWeek: 1, startMinute: 600, endMinute: 660 }), 'GET /parent-consent': true, 'POST /parent-consent': true,
    'POST /smart-rule/preview': () => ({ conditions: [{ field: 'qualification', value: 'x' }] }), 'POST /smart-rule/apply': (w) => ({ conditions: [{ field: 'qualification', value: 'x' }], mode: 'SUGGEST', selectedStudentIds: [w.student.id] }),
  }),
  'DELETE admin/batches/:id/courses/:courseId': [(w) => [w.batch, w.course2]],
  'PATCH admin/batches/:id/schedules/:scheduleId': [(w) => [w.batch, w.schedule], () => ({ room: '2' })],
  'DELETE admin/batches/:id/schedules/:scheduleId': [(w) => [w.batch, w.schedule]],
  'PATCH admin/batches/:id/members/:membershipId/move': [(w) => [w.batch, w.membership], (w) => ({ targetBatchId: w.batch2.id })],
  'DELETE admin/batches/:id/members/:membershipId': [(w) => [w.batch, w.membership]],
  ...all('admin/attendance/batches/:id', (w) => [w.batch], { 'GET /register': true, 'GET /report': true, 'GET /register/export': true, 'GET /report/export': true, 'GET /tutor-insights': true }),
  ...all('admin/attendance/sessions/:sessionId', (w) => [w.session], {
    'GET ': true, 'POST /mark': (w) => ({ records: [{ studentId: w.student.id, status: 'PRESENT' }], overrideReason: 'Test' }), 'POST /note': () => ({ topicCoveredEn: 'Fractions' }), 'POST /cancel': () => ({ reason: 'Holiday' }), 'POST /reschedule': () => ({ startsAt: soon(48).toISOString(), endsAt: soon(49).toISOString() }),
  }),
  'DELETE admin/batch-match-templates/:id': [(w) => [w.template]],
  ...all('admin/leave-requests/:id', (w) => [w.leave], { 'POST /approve': () => ({}), 'POST /reject': () => ({}) }),
  // Courses
  ...all('admin/courses/:id', (w) => [w.course], { 'GET ': true, 'GET /readiness': true, 'POST /preview-token': true, 'POST /suggestions': () => ({ note: 'Add a chapter' }), 'PATCH ': () => ({ titleEn: 'New' }), 'DELETE ': true, 'POST /batches': (w) => ({ ...named(), code: `${w.code}-n` }), 'POST /subjects': named }),
  ...all('admin/courses/subjects/:id', (w) => [w.subject], { 'PATCH ': seq, 'DELETE ': true }),
  ...all('admin/courses/chapters/:id', (w) => [w.chapter], { 'PATCH ': seq, 'DELETE ': true }),
  ...all('admin/courses/topics/:id', (w) => [w.topic], { 'PATCH ': seq, 'DELETE ': true }),
  'DELETE admin/courses/lessons/:id': [(w) => [w.lesson]],
  'POST admin/courses/subjects/:subjectId/chapters': [(w) => [w.subject], named],
  'POST admin/courses/chapters/:chapterId/topics': [(w) => [w.chapter], named],
  'POST admin/courses/topics/:topicId/lessons': [(w) => [w.topic], () => ({ lessonType: 'TEXT', titleHi: 'पाठ', titleEn: 'Lesson' })],
  // Prices
  ...all('admin/courses/:courseId/pricing', (w) => [w.course], { 'GET ': true, 'PUT ': price }),
  ...all('admin/lessons/:id/individual-pricing', (w) => [w.lesson], { 'GET ': true, 'PUT ': price }),
  ...all('admin/tests/:id/individual-pricing', (w) => [w.test], { 'GET ': true, 'PUT ': price }),
  'PUT admin/content-packs/:id': [(w) => [w.product], (w) => ({ titleHi: 'पैक', titleEn: 'Pack', priceMinor: 100, items: [{ kind: 'LESSON', id: w.lesson.id }, { kind: 'TEST', id: w.test.id }] })],
  'GET academic/orders/:id/receipt': [(w) => [w.order]],
  'GET academic/ai-credits/purchases/:id/receipt': [(w) => [w.packOrder]],
  'GET academic/ai-credits/statements/:id/pdf': [(w) => [w.statement]],
  'PUT academic/ai-credits/limits/staff/:userId': [(w) => [w.teacher], () => ({ monthlyLimit: 5 })],
  'PUT academic/ai-credits/limits/batches/:batchId': [(w) => [w.batch], () => ({ monthlyLimit: 5 })],
  'POST academic/ai-credits/limits/people/:userId/off': [(w) => [w.student], () => ({ reason: 'Too many questions' })],
  'POST academic/ai-credits/limits/people/:userId/on': [(w) => [w.student]],
  // Lessons
  ...all('staff/assets/:id', (w) => [w.asset], { 'GET /status': true, 'POST /complete': () => ({}) }),
  ...all('staff/content/versions/:id', (w) => [w.version], {
    'GET /timeline': true, 'GET /preview': true, 'POST /edit': () => ({ titleEn: 'New', rowVersion: 1 }), 'POST /assets': (w) => ({ assetId: w.asset.id, role: 'PDF_NOTES' }), 'POST /submit': true,
    'POST /start-review': [undefined, 'SUBMITTED'], 'POST /comment': [() => ({ body: 'Hi' }), 'UNDER_REVIEW'], 'POST /request-correction': [() => ({ body: 'Fix' }), 'UNDER_REVIEW'], 'POST /approve': [undefined, 'UNDER_REVIEW'], 'POST /reject': [() => ({ reason: 'No' }), 'UNDER_REVIEW'],
    'POST /schedule': [() => ({ publishAt: soon(24).toISOString() }), 'APPROVED'], 'POST /publish': [undefined, 'APPROVED'], 'POST /unpublish': [() => ({ reason: 'Old' }), 'PUBLISHED'], 'POST /archive': [undefined, 'PUBLISHED'],
  }),
  'POST staff/content/lessons/:lessonId/new-version': [(w) => [w.lesson]],
  // Questions, tests, papers, concepts
  ...all('staff/questions/versions/:id', (w) => [w.questionVersion], { 'POST /submit': true, 'POST /start-review': [undefined, 'SUBMITTED'], 'POST /approve': [undefined, 'UNDER_REVIEW'] }),
  ...all('staff/tests/versions/:id', (w) => [w.testVersion], { 'GET /detail': true, 'POST /sections': named, 'POST /submit': true, 'POST /approve': [undefined, 'UNDER_REVIEW'], 'POST /reject': [() => ({ reason: 'Not ready' }), 'UNDER_REVIEW'], 'POST /publish': [undefined, 'APPROVED'] }),
  'POST staff/tests/sections/:sectionId/questions': [(w) => [w.section], (w) => ({ questionVersionId: w.approved.id })],
  ...all('staff/pyq-papers/:id', (w) => [w.paper], { 'POST /submit': true, 'POST /start-review': [undefined, 'SUBMITTED'], 'POST /approve': [undefined, 'UNDER_REVIEW'], 'POST /publish': [undefined, 'APPROVED'] }),
  ...all('admin/concepts/:id', (w) => [w.concept], { 'PATCH ': () => ({ nameEn: 'New' }), 'DELETE ': true, 'GET /lessons': true, 'GET /questions': true }),
  ...all('admin/concepts/:id/lessons/:lessonId', (w) => [w.concept, w.lesson], { 'POST ': true, 'DELETE ': true }),
  ...all('admin/concepts/:id/questions/:questionId', (w) => [w.concept, w.question], { 'POST ': true, 'DELETE ': true }),
  // Live classes, doubts, ratings
  ...all('admin/live-classes/:id', (w) => [w.live], { 'PATCH ': () => ({ titleEn: 'New' }), 'POST /cancel': true, 'GET /attendance': true, 'POST /publish-as-lesson': (w) => ({ topicId: w.topic.id }) }),
  ...all('staff/doubts/:id', (w) => [w.doubt], { 'POST /assign': (w) => ({ assignedToUserId: w.teacher.id }), 'POST /replies': () => text, 'POST /resolve': true }),
  'PATCH admin/ratings/:id': [(w) => [w.rating], () => ({ action: 'hide' })],
};

/** Routes no Academic Head may use for a student or ticket, not even their own. */
const NO_HEADS: Record<string, Ask> = {
  ...all('admin/course-suggestions/:id', (w) => [w.suggestion], { 'POST /approve': () => ({}), 'POST /decline': () => ({ reply: 'No' }) }),
  'POST admin/students/:id/link-institute': [(w) => [w.student], () => ({ accessCode: 'ABC' })],
  ...all('staff/support-tickets/:id', (w) => [w.ticket], { 'POST /replies': () => text, 'PATCH /status': () => ({ status: 'CLOSED' }) }),
};

/** Routes with an id that don't belong to one institute, and why. */
const NOT_ONE_INSTITUTES: [RegExp, string][] = [
  [/ (student|self-learning|courses)\//, 'student screens: a student sees their own rows, and lessons they have access to'],
  [/ agent\/photos\//, 'a student’s own photos'],
  [/ agent\/chat\//, 'the signed-in person’s own tutor reply, checked by ownership not institute (OL-13 part 6)'],
  [/ (auth|payment-methods|staff\/my-support-tickets)\//, 'the signed-in person’s own sign-ins, cards and tickets'],
  [/ teacher\//, 'a teacher’s own classes and leave'],
  [/ admin\/(current-affairs|official-notices)\//, 'one shared list for every student, with no institute on it'],
];

/** Routes an Academic Head may call, read from the controllers. */
function allRoutes(): string[] {
  const held = new Set<string>(ROLE_PERMISSIONS.ACADEMIC_HEAD);
  const found: string[] = [];
  for (const mod of app.get(ModulesContainer).values()) {
    for (const { metatype } of mod.controllers.values()) {
      if (!metatype) continue;
      const base = ([] as string[]).concat(Reflect.getMetadata(PATH_METADATA, metatype) ?? '')[0] ?? '';
      for (const name of Object.getOwnPropertyNames(metatype.prototype)) {
        const handler = metatype.prototype[name];
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined || Reflect.getMetadata(IS_PUBLIC_KEY, handler) || Reflect.getMetadata(IS_PUBLIC_KEY, metatype)) continue;
        const meta = (Reflect.getMetadata(PERMISSION_KEY, handler) ?? Reflect.getMetadata(PERMISSION_KEY, metatype)) as RequirePermissionMeta | undefined;
        if (meta && (!held.has(meta.code) || (meta.roles && !meta.roles.includes('ACADEMIC_HEAD')))) continue;
        const path = [base, Reflect.getMetadata(PATH_METADATA, handler) as string].map((p) => p.replace(/^\/|\/$/g, '')).filter(Boolean).join('/');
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
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockResolvedValue(undefined as never);
  jest.spyOn(app.get(S3Service), 'presignAsset').mockResolvedValue('https://files.example/x');
  const head = async (name: string): Promise<Head> => {
    const { id: orgId } = await institute(prisma, `${tag}-${name}`);
    return { orgId, ...(await signInStaff(app, prisma, `${tag}-${name}@example.com`, 'ACADEMIC_HEAD', orgId)) };
  };
  [a, b] = [await head('a'), await head('b')];
}, 60_000);
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

it('every route with an id is checked here, or says why it need not be', () => {
  const known = new Set([...Object.keys(ROUTES), ...Object.keys(NO_HEADS)]);
  const found = allRoutes().filter((r) => r.includes(':'));
  expect(found.length).toBeGreaterThan(80);
  expect(found.filter((r) => !known.has(r) && !NOT_ONE_INSTITUTES.some(([like]) => like.test(r)))).toEqual([]);
  // A renamed route must not leave an old line here that tests nothing.
  expect([...known].filter((r) => !found.includes(r))).toEqual([]);
});

it.each(Object.keys({ ...ROUTES, ...NO_HEADS }))('%s', async (route) => {
  const [rows, body, status] = (ROUTES[route] ?? NO_HEADS[route])!;
  const w = await world(status ?? 'DRAFT');
  const [method, path] = route.split(' ') as [string, string];
  const ids = rows(w).map((r) => r.id);
  const url = path.replace(/:\w+/g, () => ids.shift()!);
  // The register needs to know which week; other routes ignore it.
  const week = new Date().toISOString().slice(0, 10);
  const ask = (who: typeof a) => who.call(method.toLowerCase() as 'get', `${url}?weekStart=${week}`, body?.(w));

  const other = await ask(a);
  if (![403, 404].includes(other.status)) throw new Error(`Institute A got ${other.status} for B's row: ${JSON.stringify(other.body).slice(0, 300)}`);
  expect(JSON.stringify(other.body)).not.toContain(w.code);

  const own = await ask(b);
  if (route in NO_HEADS) return expect(own.status).toBe(403);
  if ([401, 403, 404, 422].includes(own.status) || own.status >= 500) throw new Error(`Institute B got ${own.status} for its own row: ${JSON.stringify(own.body).slice(0, 300)}`);
});

/** The Head's own row in the address, and another institute's id in the body. */
const MIXED: Record<string, (mine: World, theirs: World) => [Parameters<Call>[0], string, object]> = {
  'a course into my batch': (m, t) => ['post', `admin/batches/${m.batch.id}/courses`, { courseId: t.course.id }],
  'a teacher into my timetable': (m, t) => ['post', `admin/batches/${m.batch.id}/schedules`, { dayOfWeek: 3, startMinute: 600, endMinute: 660, teacherId: t.teacher.id }],
  'a teacher into my timetable, by editing': (m, t) => ['patch', `admin/batches/${m.batch.id}/schedules/${m.schedule.id}`, { teacherId: t.teacher.id }],
  'their teacher in my new batch': (m, t) => ['post', 'admin/batches', { courseId: m.course.id, code: `${m.code}-n`, nameHi: 'x', nameEn: 'x', schedules: [{ dayOfWeek: 4, startMinute: 600, endMinute: 660, teacherId: t.teacher.id }] }],
  'their subject in my timetable': (m, t) => ['post', `admin/batches/${m.batch.id}/schedules`, { dayOfWeek: 3, startMinute: 600, endMinute: 660, subjectId: t.subject.id }],
  'their teacher’s free time': (m, t) => ['post', `admin/batches/${m.batch.id}/schedules/clash-check`, { teacherId: t.teacher.id, dayOfWeek: 1, startMinute: 600, endMinute: 660 }],
  'a coupon for their course': (m, t) => ['post', 'admin/coupons', { code: m.code.replace(/\W/g, '').toUpperCase().slice(-20), type: 'PERCENT', value: 5, courseId: t.course.id }],
  'my student into their batch': (m, t) => ['patch', `admin/batches/${m.batch.id}/members/${m.membership.id}/move`, { targetBatchId: t.batch.id }],
  'attendance for their student': (m, t) => ['post', `admin/attendance/sessions/${m.session.id}/mark`, { records: [{ studentId: t.student.id, status: 'PRESENT' }], overrideReason: 'Test' }],
  'their file as my class note': (m, t) => ['post', `admin/attendance/sessions/${m.session.id}/note`, { noteFileId: t.asset.id }],
  'their teacher for my leave request': (m, t) => ['post', `admin/leave-requests/${m.leave.id}/approve`, { substituteTeacherId: t.teacher.id }],
  'their teacher for my doubt': (m, t) => ['post', `staff/doubts/${m.doubt.id}/assign`, { assignedToUserId: t.teacher.id }],
  'their file in my lesson': (m, t) => ['post', `staff/content/versions/${m.version.id}/assets`, { assetId: t.asset.id, role: 'PDF_NOTES' }],
  'their question in my test': (m, t) => ['post', `staff/tests/sections/${m.section.id}/questions`, { questionVersionId: t.approved.id }],
  'my question in their subject': (_, t) => ['post', 'staff/questions', { subjectId: t.subject.id, type: 'TRUE_FALSE', textEn: 'Is it?', correctAnswer: { value: true } }],
  'my question in their subject, by name': (_, t) => ['post', 'staff/questions', { subjectId: t.subject.nameEn, type: 'TRUE_FALSE', textEn: 'Is it?', correctAnswer: { value: true } }],
  'my test for their course': (m, t) => ['post', 'staff/tests', { examId: m.exam.id, courseId: t.course.id, type: 'FULL_MOCK', titleHi: 'x', titleEn: 'x', durationMinutes: 30 }],
  'their lesson in my pack': (m, t) => ['put', `admin/content-packs/${m.product.id}`, { titleHi: 'x', titleEn: 'x', priceMinor: 100, items: [{ kind: 'LESSON', id: t.lesson.id }, { kind: 'TEST', id: t.test.id }] }],
  'my lessons over their pack': (m, t) => ['put', `admin/content-packs/${t.plainPack.id}`, { titleHi: 'x', titleEn: 'x', priceMinor: 100, items: [{ kind: 'LESSON', id: m.lesson.id }, { kind: 'TEST', id: m.test.id }] }],
  'their topic for my recording': (m, t) => ['post', `admin/live-classes/${m.live.id}/publish-as-lesson`, { topicId: t.topic.id }],
  'their lesson on my concept': (m, t) => ['post', `admin/concepts/${m.concept.id}/lessons/${t.lesson.id}`, {}],
  'my live class in their batch': (m, t) => ['patch', `admin/live-classes/${m.live.id}`, { batchId: t.batch.id }],
  'their teacher as my co-host': (m, t) => ['patch', `admin/live-classes/${m.live.id}`, { coHostUserId: t.teacher.id }],
};
it.each(Object.keys(MIXED))('refuses %s', async (name) => {
  const [mine, theirs] = [await world('DRAFT', a), await world('DRAFT', b)];
  // Publishing a recording needs a class that has ended.
  await prisma.liveClass.update({ where: { id: mine.live.id }, data: { startsAt: new Date(Date.now() - 86_400_000) } });
  // The same call with my own ids everywhere gets further than "not yours".
  const res = await a.call(...MIXED[name]!(mine, theirs));
  if (![400, 403, 404, 409].includes(res.status)) throw new Error(`Got ${res.status}: ${JSON.stringify(res.body).slice(0, 300)}`);
  const own = await a.call(...MIXED[name]!(mine, mine));
  if (own.body.error && own.body.error.message === res.body.error.message) throw new Error(`Refused for another reason: ${res.body.error.message}`);
});

it('refuses an institute a coupon that works everywhere', async () => {
  expect((await a.call('post', 'admin/coupons', { code: 'EVERYWHERE100', type: 'PERCENT', value: 100 })).status).toBe(403);
});

/** Lists a Head may ask for but never gets, and lists that belong to nobody's institute. */
const NOT_LISTS: [RegExp, string][] = [
  [/^GET (student|self-learning|agent)\//, 'for students only'],
  [/^GET admin\/(students\/independent|analytics\/institution-leaderboard|asked-exams)$/, 'Super Admin only'],
  [/^GET staff\/support-tickets$/, 'support agents only'],
  [/^GET academic\/ai-credits\/top-up-packs$/, 'RajyaRank’s own price list'],
];
it('shows nothing of another institute in any list or search', async () => {
  const [mine, theirs] = [await world('DRAFT', a), await world('SUBMITTED', b)];
  const day = (n: number) => soon(n * 24).toISOString().slice(0, 10);
  // Asked twice: once about my own exam and course, once about theirs.
  const ask = (w: World, r: string) => a.call('get', `${r}?${new URLSearchParams({ q: theirs.code, examId: w.exam.id, courseId: w.course.id, batchId: w.batch.id, orgId: w === mine ? a.orgId : b.orgId, from: day(-7), to: day(1), weekStart: day(0), date: day(0), subjectId: w.subject.id })}`);
  const bad: string[] = [];
  const lists = allRoutes().filter((r) => r.startsWith('GET ') && !r.includes(':') && !NOT_LISTS.some(([like]) => like.test(r)));
  for (const route of lists) {
    const [own, other] = [await ask(mine, route.slice(4)), await ask(theirs, route.slice(4))];
    if (own.status !== 200) bad.push(`${route} ${own.status} ${own.text.slice(0, 200)}`);
    if (other.status >= 500) bad.push(`${route} ${other.status} for theirs`);
    for (const res of [own, other]) if ([theirs.code, theirs.exam.id, theirs.batch.id, theirs.student.id].some((x) => res.text.includes(x))) bad.push(`${route} shows ${res.text.slice(0, 200)}`);
  }
  expect(lists.length).toBeGreaterThan(30);
  expect(bad).toEqual([]);
});
