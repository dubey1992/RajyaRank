/** RajyaRank's own courses are shared with every institute: institute staff can
 *  use them but not change, delete, price or publish them. Nobody can delete a
 *  course that students have bought. */
import { type INestApplication } from '@nestjs/common';
import { PrismaClient, type ContentStatus } from '@prisma/client';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { S3Service } from '../src/s3/s3.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `sc-${Date.now()}`;
type Staff = { userId: string; call: Call };
let app: INestApplication;
let orgA: string;
let headA: Staff, headB: Staff, adminA: Staff, teacherA: Staff, maker: Staff, checker: Staff;
let on = true;
let n = 0;

/** A published lesson in a course, owned by RajyaRank unless an institute is given. */
async function course(orgId: string | null = null) {
  const code = `${tag}-${++n}`;
  const names = { nameHi: code, nameEn: code };
  const titles = { titleHi: code, titleEn: code };
  const state = await prisma.state.findFirstOrThrow();
  const exam = await prisma.exam.findFirstOrThrow({ where: { orgId: null } });
  const made = await prisma.course.create({ data: { code, stateId: state.id, examId: exam.id, orgId, ...titles, descEn: 'Old text' } });
  const subject = await prisma.subject.create({ data: { courseId: made.id, ...names } });
  const chapter = await prisma.chapter.create({ data: { subjectId: subject.id, ...names } });
  const topic = await prisma.topic.create({ data: { chapterId: chapter.id, ...names } });
  const { lesson, version } = await lessonIn(topic.id, maker.userId, 'PUBLISHED');
  const { lesson: lesson2 } = await lessonIn(topic.id, maker.userId, 'PUBLISHED');
  return { id: made.id, code, exam, subject, chapter, topic, lesson, version, lesson2 };
}
async function lessonIn(topicId: string, createdBy: string, status: ContentStatus) {
  const lesson = await prisma.lesson.create({ data: { topicId, lessonType: 'TEXT', createdBy } });
  const version = await prisma.lessonVersion.create({ data: { lessonId: lesson.id, versionNumber: 1, status, titleHi: `${tag} ${status}`, titleEn: `${tag} ${status}`, createdBy } });
  await prisma.lesson.update({ where: { id: lesson.id }, data: { currentVersionId: version.id } });
  return { lesson, version };
}
const buy = async (product: object, status: 'PAID' | 'REFUNDED_FULL' | 'CREATED' = 'PAID', amountMinor = 100) => {
  const student = await prisma.user.create({ data: { kind: 'STUDENT', status: 'ACTIVE', email: `${tag}-${++n}@example.com` } });
  const { id: productId } = await prisma.product.create({ data: { kind: 'COURSE', titleHi: 'x', titleEn: 'x', priceMinor: 100, ...product } });
  return prisma.order.create({ data: { userId: student.id, productId, amountMinor, status } });
};

beforeAll(async () => {
  app = await startApi();
  jest.spyOn(app.get(FeatureFlagsService), 'isOn').mockImplementation(async () => on);
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockResolvedValue(undefined as never);
  jest.spyOn(app.get(S3Service), 'presignAsset').mockResolvedValue('https://files.example/x');
  const [a, b] = [await institute(prisma, `${tag}-a`), await institute(prisma, `${tag}-b`)];
  orgA = a.id;
  const add = (name: string, role: Parameters<typeof signInStaff>[3], orgId: string | null) => signInStaff(app, prisma, `${tag}-${name}@example.com`, role, orgId);
  headA = await add('head-a', 'ACADEMIC_HEAD', a.id);
  headB = await add('head-b', 'ACADEMIC_HEAD', b.id);
  adminA = await add('admin-a', 'CONTENT_ADMIN', a.id);
  teacherA = await add('teacher-a', 'TEACHER', a.id);
  maker = await add('maker', 'CONTENT_ADMIN', null);
  checker = await add('checker', 'ACADEMIC_REVIEWER', null);
  const states = await prisma.state.findMany({ select: { id: true } });
  for (const who of [maker, checker]) await prisma.staffAssignment.createMany({ data: states.map((s) => ({ userId: who.userId, scope: 'STATE' as const, stateId: s.id })) });
}, 60_000);
beforeEach(() => { on = true; });
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

type C = Awaited<ReturnType<typeof course>>;
const CHANGES: Record<string, (c: C) => Parameters<Call>> = {
  'the title': (c) => ['patch', `admin/courses/${c.id}`, { titleEn: 'Mine now' }],
  'whether it is live': (c) => ['patch', `admin/courses/${c.id}`, { status: 'INACTIVE' }],
  'the subject order': (c) => ['patch', `admin/courses/subjects/${c.subject.id}`, { sequence: 9 }],
  'the chapter order': (c) => ['patch', `admin/courses/chapters/${c.chapter.id}`, { sequence: 9 }],
  'the topic order': (c) => ['patch', `admin/courses/topics/${c.topic.id}`, { sequence: 9 }],
  'its subjects': (c) => ['post', `admin/courses/${c.id}/subjects`, { nameHi: 'नया', nameEn: 'New' }],
  'its chapters': (c) => ['post', `admin/courses/subjects/${c.subject.id}/chapters`, { nameHi: 'नया', nameEn: 'New' }],
  'its topics': (c) => ['post', `admin/courses/chapters/${c.chapter.id}/topics`, { nameHi: 'नया', nameEn: 'New' }],
  'its price': (c) => ['put', `admin/courses/${c.id}/pricing`, { priceMinor: 100 }],
  'its coupons': (c) => ['post', 'admin/coupons', { code: `C${Date.now()}`, type: 'PERCENT', value: 100, courseId: c.id }],
  'a lesson’s price': (c) => ['put', `admin/lessons/${c.lesson.id}/individual-pricing`, { priceMinor: 100, enabled: true }],
  'a pack with its lesson': (c) => ['post', 'admin/content-packs', { titleHi: 'पैक', titleEn: 'Pack', priceMinor: 100, items: [{ kind: 'LESSON', id: c.lesson.id }, { kind: 'LESSON', id: c.lesson2.id }] }],
  'a published lesson': (c) => ['post', `staff/content/versions/${c.version.id}/unpublish`, { reason: 'x' }],
  'an archived lesson': (c) => ['post', `staff/content/versions/${c.version.id}/archive`],
  'the lesson, by deleting': (c) => ['delete', `admin/courses/lessons/${c.lesson.id}`],
  'the topic, by deleting': (c) => ['delete', `admin/courses/topics/${c.topic.id}`],
  'the chapter, by deleting': (c) => ['delete', `admin/courses/chapters/${c.chapter.id}`],
  'the subject, by deleting': (c) => ['delete', `admin/courses/subjects/${c.subject.id}`],
  'the course, by deleting': (c) => ['delete', `admin/courses/${c.id}`],
};
it.each(Object.keys(CHANGES))('an institute can’t change %s, on a shared course only', async (what) => {
  const [shared, own] = [await course(), await course(orgA)];
  const refused = await headA.call(...CHANGES[what]!(shared));
  expect([refused.status, refused.body.error?.code]).toEqual([403, 'PERMISSION_DENIED']);
  expect(refused.body.error.message).toContain('RajyaRank');
  const mine = await headA.call(...CHANGES[what]!(own));
  if (mine.status >= 300) throw new Error(`Own course: ${mine.status} ${JSON.stringify(mine.body)}`);
});

it('an institute’s own Content Admin is refused too, and RajyaRank’s isn’t', async () => {
  const c = await course();
  expect((await adminA.call('patch', `admin/courses/${c.id}`, { titleEn: 'Mine' })).status).toBe(403);
  expect((await maker.call('patch', `admin/courses/${c.id}`, { titleEn: 'Ours' })).status).toBe(200);
  expect((await maker.call('put', `admin/courses/${c.id}/pricing`, { priceMinor: 100 })).status).toBe(200);
  expect((await maker.call('delete', `admin/courses/${c.id}`)).status).toBe(200);
});

it('an institute can’t price a shared test, or find shared lessons to put in a pack', async () => {
  const c = await course();
  const test = await prisma.test.create({ data: { examId: c.exam.id, type: 'CHAPTER', titleHi: c.code, titleEn: c.code, createdBy: maker.userId } });
  const version = await prisma.testVersion.create({ data: { testId: test.id, versionNumber: 1, status: 'PUBLISHED', durationMinutes: 30, createdBy: maker.userId } });
  await prisma.test.update({ where: { id: test.id }, data: { currentVersionId: version.id } });
  expect((await headA.call('put', `admin/tests/${test.id}/individual-pricing`, { priceMinor: 100, enabled: true })).status).toBe(403);
  await prisma.lessonVersion.update({ where: { id: c.version.id }, data: { titleEn: `${c.code} lesson` } });
  for (const [list, id] of [['search-tests', test.id], ['search-lessons', c.lesson.id]]) {
    const found = async (who: Staff) => JSON.stringify((await who.call('get', `admin/content-packs/${list}?q=${c.code}`)).body);
    expect(await found(headA)).not.toContain(id);
    expect(await found(maker)).toContain(id);
  }
});

it('an institute can still open the course, preview it and run batches on it, and not see another institute’s batches there', async () => {
  const c = await course();
  expect((await headA.call('post', 'admin/batches', { courseId: c.id, code: `${c.code}-A`, nameHi: 'सुबह', nameEn: 'Morning' })).status).toBeLessThan(300);
  expect((await headA.call('post', `admin/courses/${c.id}/preview-token`)).status).toBeLessThan(300);
  await prisma.batch.create({ data: { courseId: c.id, orgId: orgA, code: `${c.code}-own`, nameHi: 'शाम', nameEn: 'Evening' } });
  const seen = async (who: Staff) => JSON.stringify((await who.call('get', `admin/courses/${c.id}`)).body);
  expect(await seen(headA)).toContain(`${c.code}-own`);
  expect(await seen(headB)).not.toContain(`${c.code}-own`);
});

describe('a lesson an institute sends for a shared course', () => {
  it('is reviewed and published by RajyaRank, never by the institute', async () => {
    const c = await course();
    const made = await headA.call('post', `admin/courses/topics/${c.topic.id}/lessons`, { lessonType: 'TEXT', titleHi: 'पाठ', titleEn: 'Lesson from A' });
    expect(made.status).toBe(201);
    const v = `staff/content/versions/${(made.body.data ?? made.body).currentVersionId}`;
    expect((await headA.call('post', `${v}/submit`)).status).toBe(201);
    for (const step of ['start-review', 'approve', 'publish']) expect((await headA.call('post', `${v}/${step}`)).status).toBe(step === 'start-review' ? 403 : 409);
    expect((await checker.call('post', `${v}/start-review`)).status).toBe(201);
    expect((await headA.call('post', `${v}/approve`)).status).toBe(403);
    expect((await checker.call('post', `${v}/approve`)).status).toBe(201);
    expect((await headA.call('post', `${v}/publish`)).status).toBe(403);
    expect((await checker.call('post', `${v}/publish`)).status).toBe(201);
  });

  it('is told to RajyaRank’s reviewers, not to Heads who can’t act on it', async () => {
    const c = await course();
    const { version } = await lessonIn(c.topic.id, headA.userId, 'DRAFT');
    await headA.call('post', `staff/content/versions/${version.id}/submit`);
    const told = await prisma.notification.findMany({ where: { data: { path: ['versionId'], equals: version.id } }, select: { userId: true } });
    const who = told.map((t) => t.userId);
    expect(who).toContain(checker.userId);
    expect(who).not.toContain(headA.userId);
    expect(who).not.toContain(headB.userId);
    const queue = async (s: Staff) => JSON.stringify((await s.call('get', 'staff/content/review-queue')).body);
    expect(await queue(checker)).toContain(version.id);
    expect(await queue(headA)).not.toContain(version.id);
  });

  it('is hidden from other institutes until it is published', async () => {
    const c = await course();
    const { version, lesson } = await lessonIn(c.topic.id, teacherA.userId, 'DRAFT');
    const at = `staff/content/versions/${version.id}`;
    expect((await headB.call('get', `${at}/preview`)).status).toBe(404);
    expect((await headB.call('get', `${at}/timeline`)).status).toBe(404);
    expect((await headB.call('post', `${at}/edit`, { titleEn: 'Mine', rowVersion: 1 })).status).toBe(403);
    expect((await headB.call('post', `${at}/submit`)).status).toBe(403);
    const seen = async (who: Staff, path: string) => JSON.stringify((await who.call('get', path)).body);
    for (const path of ['staff/content/board', `admin/courses/${c.id}`]) {
      const id = path.includes('board') ? version.id : lesson.id;
      expect(await seen(headA, path)).toContain(id);
      expect(await seen(headB, path)).not.toContain(id);
    }
    expect((await headA.call('post', `${at}/edit`, { titleEn: 'Better', rowVersion: 1 })).status).toBe(201);
  });

  it('a published RajyaRank lesson can be given a new version by an institute, for review', async () => {
    const c = await course();
    const made = await headA.call('post', `staff/content/lessons/${c.lesson.id}/new-version`);
    expect(made.status).toBe(201);
    const id = (made.body.data ?? made.body).id;
    expect((await headA.call('post', `staff/content/versions/${id}/submit`)).status).toBe(201);
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: c.lesson.id } })).currentVersionId).toBe(c.version.id);
  });

  it('a class recording waits for review on a shared course and is published at once on its own', async () => {
    for (const [orgId, status] of [[null, 'SUBMITTED'], [orgA, 'PUBLISHED']] as const) {
      const c = await course(orgId);
      const live = await prisma.liveClass.create({ data: { courseId: c.id, orgId: orgA, hostUserId: headA.userId, titleHi: 'x', titleEn: 'x', startsAt: new Date(Date.now() - 86_400_000), durationMinutes: 30, embedUrl: 'https://www.youtube.com/embed/aaaaaaaaaaa', createdBy: headA.userId } });
      const res = await headA.call('post', `admin/live-classes/${live.id}/publish-as-lesson`, { topicId: c.topic.id });
      expect(res.status).toBe(201);
      const { publishedLessonId } = await prisma.liveClass.findUniqueOrThrow({ where: { id: live.id } });
      const [version] = await prisma.lessonVersion.findMany({ where: { lessonId: publishedLessonId! } });
      expect([version!.status, !!version!.publishedAt, !!version!.approvedBy]).toEqual([status, status === 'PUBLISHED', status === 'PUBLISHED']);
    }
  });
});

describe('deleting a course that students bought', () => {
  const refuses = async (c: C, who: Staff) => {
    const res = await who.call('delete', `admin/courses/${c.id}`);
    expect([res.status, res.body.error?.code]).toEqual([409, 'CONFLICT']);
    expect((await prisma.course.findUniqueOrThrow({ where: { id: c.id } })).deletedAt).toBeNull();
  };
  it('is refused for RajyaRank and for the institute that owns it', async () => {
    const [shared, own] = [await course(), await course(orgA)];
    await buy({ courseId: shared.id });
    await buy({ courseId: own.id });
    await refuses(shared, maker);
    await refuses(own, headA);
  });
  it('is refused when only one of its lessons was bought, alone or in a pack', async () => {
    const [alone, packed] = [await course(orgA), await course(orgA)];
    await buy({ kind: 'LESSON', lessonId: alone.lesson.id });
    const item = await prisma.product.create({ data: { kind: 'LESSON', lessonId: packed.lesson.id, titleHi: 'x', titleEn: 'x', priceMinor: 0, active: false } });
    await buy({ kind: 'BUNDLE', bundleItems: { create: { itemProductId: item.id } } });
    await refuses(alone, headA);
    await refuses(packed, headA);
  });
  it('is allowed when nobody paid, or everyone was fully refunded', async () => {
    const c = await course(orgA);
    await buy({ courseId: c.id }, 'REFUNDED_FULL');
    const free = await course(orgA);
    await buy({ courseId: free.id }, 'PAID', 0);
    const unpaid = await course(orgA);
    await buy({ courseId: unpaid.id }, 'CREATED');
    for (const x of [c, free, unpaid]) expect((await headA.call('delete', `admin/courses/${x.id}`)).status).toBe(200);
  });
});

describe('suggesting a change', () => {
  const send = (who: Staff, id: string, body: object) => who.call('post', `admin/courses/${id}/suggestions`, body);
  const idOf = (res: { body: { data?: { id: string }; id?: string } }) => (res.body.data?.id ?? res.body.id)!;
  const now = (id: string) => prisma.course.findUniqueOrThrow({ where: { id } });

  it('changes nothing until RajyaRank approves, then only the suggested text', async () => {
    const c = await course();
    const sent = await send(headA, c.id, { changes: { titleEn: 'Better title', titleHi: c.code }, note: 'Please add a chapter' });
    expect(sent.status).toBe(201);
    const id = idOf(sent);
    expect((await now(c.id)).titleEn).toBe(c.code);
    // The Hindi title was sent unchanged, so it isn't part of the suggestion.
    expect((await prisma.courseChangeRequest.findUniqueOrThrow({ where: { id } })).changes).toEqual({ titleEn: 'Better title' });
    expect((await headA.call('post', `admin/course-suggestions/${id}/approve`, {})).status).toBe(403);
    expect((await maker.call('post', `admin/course-suggestions/${id}/approve`, { reply: 'Thank you' })).status).toBe(201);
    expect(await now(c.id)).toMatchObject({ titleEn: 'Better title', titleHi: c.code, descEn: 'Old text', status: 'DRAFT' });
    const told = await prisma.notification.findMany({ where: { data: { path: ['suggestionId'], equals: id } }, select: { userId: true, titleEn: true } });
    expect(told).toEqual(expect.arrayContaining([{ userId: maker.userId, titleEn: 'A course change was suggested' }, { userId: headA.userId, titleEn: 'Your suggestion was approved' }]));
  });

  it('declining needs a reason and leaves the course alone, and an answer is final', async () => {
    const c = await course();
    const id = idOf(await send(headA, c.id, { changes: { titleEn: 'Worse title' } }));
    expect((await maker.call('post', `admin/course-suggestions/${id}/decline`, {})).status).toBe(409);
    expect((await maker.call('post', `admin/course-suggestions/${id}/decline`, { reply: 'Not accurate' })).status).toBe(201);
    expect((await maker.call('post', `admin/course-suggestions/${id}/approve`, {})).status).toBe(409);
    expect((await now(c.id)).titleEn).toBe(c.code);
  });

  it('two approvals at once count as one', async () => {
    const c = await course();
    const id = idOf(await send(headA, c.id, { note: 'Hello' }));
    const both = await Promise.all([1, 2].map(() => maker.call('post', `admin/course-suggestions/${id}/approve`, {})));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('an institute sees only its own suggestions, and RajyaRank sees all', async () => {
    const c = await course();
    const [a, b] = [idOf(await send(headA, c.id, { note: 'From A' })), idOf(await send(headB, c.id, { note: 'From B' }))];
    const list = async (who: Staff) => JSON.stringify((await who.call('get', `admin/course-suggestions?courseId=${c.id}`)).body);
    expect(await list(headA)).toContain(a);
    expect(await list(headA)).not.toContain(b);
    for (const id of [a, b]) expect(await list(maker)).toContain(id);
  });

  it('an old waiting suggestion stays on the list however many newer ones were answered', async () => {
    const c = await course();
    const { id } = (await send(headA, c.id, { changes: {}, note: 'Still waiting' })).body.data;
    const later = new Date(Date.now() + 60_000);
    await prisma.courseChangeRequest.createMany({ data: Array.from({ length: 101 }, () => ({ courseId: c.id, orgId: orgA, requestedBy: headA.userId, changes: {}, note: 'x', status: 'DECLINED' as const, reply: 'x', createdAt: later })) });
    const rows = (await maker.call('get', `admin/course-suggestions?courseId=${c.id}`)).body.data;
    expect(rows).toHaveLength(101);
    expect(rows[0]).toMatchObject({ id, status: 'PENDING' });
  });

  it('refuses a price or status, an empty suggestion, an institute’s own course, and a sixth one waiting', async () => {
    const [c, own] = [await course(), await course(orgA)];
    for (const body of [{ changes: { status: 'ACTIVE' } }, { changes: { priceMinor: 1 } }, {}, { note: '  ' }]) expect((await send(headA, c.id, body)).status).toBe(422);
    expect((await send(headA, c.id, { changes: { titleEn: c.code } })).status).toBe(409);
    expect((await send(headA, own.id, { note: 'Hi' })).status).toBe(409);
    for (let i = 0; i < 5; i++) expect((await send(headA, c.id, { note: `${i}` })).status).toBe(201);
    expect((await send(headA, c.id, { note: '6' })).status).toBe(409);
  });

  it('is closed while the switch is off, and the course stays locked', async () => {
    const c = await course();
    on = false;
    expect((await send(headA, c.id, { note: 'Hi' })).body.error.code).toBe('FEATURE_PAUSED');
    expect((await maker.call('get', 'admin/course-suggestions')).body.error.code).toBe('FEATURE_PAUSED');
    expect((await headA.call('patch', `admin/courses/${c.id}`, { titleEn: 'Mine' })).status).toBe(403);
  });
});
