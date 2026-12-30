/**
 * OL-12 — syllabuses and study plans made by the tutor, against a real
 * database: where a draft comes from, that nothing is saved or replaced without
 * the student's yes, and the syllabuses kept for others. Claude is mocked.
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
import type { BuiltPlanPreview, SyllabusDraftView, TutorCard } from '@rajyarank/contracts';
import { AppModule } from '../src/app.module';
import { AgentService } from '../src/agent/agent.service';
import { AgentQuotaService, DAILY_DRAFTS } from '../src/agent/agent-quota.service';
import { SyllabusDraftService } from '../src/agent/syllabus-draft.service';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const tag = `ol12-${run}`;
/** Letters only: a long number in an exam's name is refused as private. */
const word = [...run].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
const PAGE = { url: 'https://upsc.gov.in/syllabus.pdf', title: 'UPSC Syllabus' };
const on: Record<string, boolean> = {};
const chat = jest.fn();
const writer = jest.fn();
let app: INestApplication;
let drafts: SyllabusDraftService;

const cookiesOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, cookie: string, body?: object) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' }).send(body);
const staff = async (workEmail: string) => cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/staff/login').send({ workEmail, password: 'RajyaRank@Dev1' }).expect(201));
async function student(name: string, profile: object = {}, orgId?: string) {
  const email = `${tag}-${name}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const cookie = cookiesOf(await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555', locale: 'en' }));
  const { userId } = await prisma.studentProfile.findFirstOrThrow({ where: { user: { email } } });
  await prisma.studentProfile.update({ where: { userId }, data: { onboardedAt: new Date(), dateOfBirth: new Date('1999-04-02'), ...profile } });
  if (orgId) await prisma.user.update({ where: { id: userId }, data: { orgId } });
  return { userId, cookie };
}

const says = (...content: object[]) => ({ content, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
const uses = (...tools: [string, object][]) => ({ ...says(...tools.map(([name, input], i) => ({ type: 'tool_use', id: `t${i}`, name, input }))), stop_reason: 'tool_use' });
const topics = Array.from({ length: 12 }, (_, i) => ({ subject: i < 6 ? 'Prelims: Reasoning' : 'Mains: Economy', chapter: 'Unit 1', topic: `Topic ${i + 1}`, minutes: 40 }));
const written = (sourceUrl: string, more: object = {}) =>
  says(
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'syllabus' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', ...PAGE }] },
    { type: 'text', text: JSON.stringify({ known: true, sourceUrl, topics, ...more }) },
  );
/** One chat turn in which the tutor calls these tools. */
async function turn(cookie: string, ...tools: [string, object][]) {
  chat.mockResolvedValueOnce(uses(...tools)).mockResolvedValueOnce(says({ type: 'text', text: 'Here it is.' }));
  const { data } = (await api('post', 'agent/chat', cookie, { message: 'Please do it.', cards: true }).expect(201)).body;
  const results = chat.mock.calls.at(-1)![0].messages.at(-1).content.map((c: { content: string }) => c.content).join('\n') as string;
  return { cards: (data.cards ?? []) as TutorCard[], results };
}
async function draftOf(cookie: string, exam: string, more: object = {}) {
  const { cards, results } = await turn(cookie, ['draft_syllabus', { exam, language: 'en', ...more }]);
  const card = cards.find((c) => c.type === 'syllabus');
  if (!card) return { results, draft: null };
  await drafts.settled();
  return { results, draft: (await api('get', `student/syllabus-drafts/${card.draftId}`, cookie).expect(200)).body.data as SyllabusDraftView };
}
const pick = (d: SyllabusDraftView, n = d.topics.length) => ({ topics: d.topics.slice(0, n).map(({ subject, chapter, name, minutes }) => ({ subject, chapter, name, minutes })) });
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function course(classLevel: number, orgId?: string) {
  const like = await prisma.course.findFirstOrThrow({ where: { classLevel: { not: null } } });
  await prisma.course.create({
    data: {
      code: `${tag}-${classLevel}-${orgId ?? 'own'}`, titleHi: 'x', titleEn: 'x', stateId: like.stateId, examId: like.examId, classLevel, status: 'ACTIVE', orgId,
      subjects: { create: { nameHi: `विषय ${word}`, nameEn: `Subject ${word}`, chapters: { create: { nameHi: 'अ', nameEn: 'A', topics: { create: Array.from({ length: 6 }, (_, i) => ({ nameHi: `पाठ ${i}`, nameEn: `${orgId ? 'Theirs' : 'Ours'} ${i}`, sequence: i })) } } } } },
    },
  });
}

beforeAll(async () => {
  jest.spyOn(VisitorThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const flags = moduleRef.get(FeatureFlagsService);
  const real = { isOn: flags.isOn.bind(flags), pausedFor: flags.pausedFor.bind(flags) };
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? real.isOn(key, viewer));
  // `on` only overrides isOn above — the real DB-backed switches stay as
  // seeded. pausedFor must reflect `on` too: start from the real paused
  // list (filtering out anything `on` turns back on), then add in any key
  // `on` forces off that the real DB switch never paused in the first
  // place — otherwise a test's `on.key = false` never shows up here.
  jest.spyOn(flags, 'pausedFor').mockImplementation(async (viewer) => {
    const real_list = await real.pausedFor(viewer);
    const forced_off = Object.keys(on).filter((k) => on[k] === false) as unknown as typeof real_list;
    return [...new Set([...real_list.filter((k) => !on[k]), ...forced_off])];
  });
  // Some students here ask more than a day's questions.
  jest.spyOn(moduleRef.get(AgentQuotaService), 'consume').mockResolvedValue(true);
  drafts = moduleRef.get(SyllabusDraftService);
  (moduleRef.get(AgentService) as unknown as { client: object }).client = { messages: { create: chat } };
  (drafts as unknown as { client: object }).client = { messages: { create: writer } };
  app = moduleRef.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
}, 60_000);
beforeEach(() => {
  chat.mockReset();
  writer.mockReset();
  Object.assign(on, { student_tutor: true, sign_in_options: true, my_subjects: true, tutor_syllabus: true, official_lookups: true, suspended_student_access: true, tutor_spend_guard: false });
});
afterAll(async () => {
  await drafts.settled();
  await prisma.course.updateMany({ where: { code: { startsWith: tag } }, data: { status: 'ARCHIVED', deletedAt: new Date() } });
  await prisma.syllabusLibrary.deleteMany({ where: { title: { contains: word } } });
  await app.close();
  await prisma.$disconnect();
});

it('one message: a syllabus and a 4-month plan, and nothing is saved or replaced until the student says so', async () => {
  const { userId, cookie } = await student('graduate', { targetExamId: null });
  const oldPlan = await prisma.studyPlan.create({ data: { studentId: userId, dailyMinutesGoal: 60, status: 'ACTIVE' } });
  writer.mockResolvedValueOnce(written(PAGE.url));
  const { cards } = await turn(cookie, ['draft_syllabus', { exam: `SBI PO ${word}`, language: 'en' }], ['build_study_plan', { months: 4, minutesPerDay: 60 }]);
  expect(cards.map((c) => c.type)).toEqual(['syllabus', 'plan']);
  const [syllabus, plan] = cards as [Extract<TutorCard, { type: 'syllabus' }>, Extract<TutorCard, { type: 'plan' }>];
  await drafts.settled();

  const draft = (await api('get', `student/syllabus-drafts/${syllabus.draftId}`, cookie)).body.data as SyllabusDraftView;
  expect(draft).toMatchObject({ status: 'READY', source: 'OFFICIAL', sourceUrl: PAGE.url, sourceName: PAGE.title, checkedAt: null });
  expect(draft.topics).toHaveLength(12);
  const ask = { until: plan.until, minutesPerDay: plan.minutesPerDay };
  const preview = async () => (await api('post', 'student/study-plan/built/preview', cookie, ask).expect(200)).body.data as BuiltPlanPreview;
  expect((await preview()).toLearn).toBe(0);
  expect(await prisma.customTopic.count({ where: { studentId: userId } })).toBe(0);
  expect((await prisma.studyPlan.findUniqueOrThrow({ where: { id: oldPlan.id } })).status).toBe('ACTIVE');
  await api('post', 'student/study-plan/built', cookie, ask).expect(409);

  // They keep ten of the twelve, one under another name.
  const keep = pick(draft, 10);
  keep.topics[0]!.name = 'My own name';
  expect((await api('post', `student/syllabus-drafts/${draft.id}/save`, cookie, keep).expect(201)).body.data).toMatchObject({ added: 10, skipped: 0 });
  const saved = await prisma.customTopic.findMany({ where: { studentId: userId }, orderBy: { sequence: 'asc' } });
  expect(saved.map((t) => t.source)).toEqual(Array(10).fill('AI_DRAFT'));
  expect(saved[0]).toMatchObject({ name: 'My own name', subject: 'Prelims: Reasoning', moduleName: 'Unit 1', estimatedMinutes: 40 });

  expect((await preview()).toLearn).toBeGreaterThanOrEqual(10);
  // New topics join the everyday plan, as on My subjects. It isn't the new plan yet.
  expect((await prisma.studyPlan.findFirstOrThrow({ where: { studentId: userId, status: 'ACTIVE' } })).builtUntil).toBeNull();
  await api('post', 'student/study-plan/built', cookie, ask).expect(201);
  const now = await prisma.studyPlan.findFirstOrThrow({ where: { studentId: userId, status: 'ACTIVE' }, include: { items: true } });
  expect(now.dailyMinutesGoal).toBe(60);
  expect(now.builtUntil?.toISOString().slice(0, 10)).toBe(plan.until);
  const perDay = new Map<string, number[]>();
  for (const i of now.items) perDay.set(i.scheduledFor.toISOString(), [...(perDay.get(i.scheduledFor.toISOString()) ?? []), i.estimatedMinutes]);
  for (const minutes of perDay.values()) expect(minutes.length === 1 || minutes.reduce((a, b) => a + b) <= 60).toBe(true);
  expect(new Set(now.items.filter((i) => i.customTopicId && !i.revision).map((i) => i.customTopicId)).size).toBe(10);
  expect(now.items.some((i) => i.revision)).toBe(true);

  // "Regenerate" keeps the agreed last day.
  await api('post', 'student/study-plan/regenerate', cookie).expect(201);
  expect((await prisma.studyPlan.findFirstOrThrow({ where: { studentId: userId, status: 'ACTIVE' } })).builtUntil?.toISOString().slice(0, 10)).toBe(plan.until);
});

describe('where a draft comes from', () => {
  const exam = `UPSC ${word}`;
  const kept = () => prisma.syllabusLibrary.findFirst({ where: { title: exam } });

  it('an official page is read once, reused for the next student, and read again after 90 days', async () => {
    const [a, b, c] = [await student('first'), await student('second'), await student('third')];
    writer.mockResolvedValue(written(PAGE.url));
    expect((await draftOf(a.cookie, exam)).draft).toMatchObject({ source: 'OFFICIAL' });
    expect(writer).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(writer.mock.calls[0]![0]);
    expect(sent).toContain(exam);
    expect(sent).not.toContain(tag);

    expect((await draftOf(b.cookie, exam.toLowerCase())).draft).toMatchObject({ status: 'READY', source: 'OFFICIAL', sourceUrl: PAGE.url });
    expect(writer).toHaveBeenCalledTimes(1);

    await prisma.syllabusLibrary.update({ where: { id: (await kept())!.id }, data: { builtAt: new Date(Date.now() - 91 * 86_400_000), checkedAt: new Date() } });
    expect((await draftOf(c.cookie, exam)).draft).toMatchObject({ source: 'OFFICIAL', checkedAt: null });
    expect(writer).toHaveBeenCalledTimes(2);
    expect((await kept())!.builtAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('a newer official notice also means reading it again', async () => {
    const name = `Clerk ${word}`;
    const row = await prisma.exam.create({ data: { code: `${tag}-x`, nameHi: name, nameEn: name, stateId: (await prisma.state.findFirstOrThrow()).id, examBodyId: (await prisma.examBody.findFirstOrThrow()).id } });
    try {
      writer.mockResolvedValue(written(PAGE.url));
      await draftOf((await student('n1')).cookie, name);
      await draftOf((await student('n2')).cookie, name);
      expect(writer).toHaveBeenCalledTimes(1);
      await prisma.officialNotice.create({
        data: { examId: row.id, noticeNumber: '1', publishedDate: new Date(), publishedAt: new Date(), status: 'PUBLISHED', titleHi: 'x', titleEn: 'x', bodyHi: 'x', bodyEn: 'x', sourceUrl: PAGE.url, affectedConceptIds: [], eligibleQualifications: [], eligibleCategories: [] },
      });
      await draftOf((await student('n3')).cookie, name);
      expect(writer).toHaveBeenCalledTimes(2);
    } finally {
      await prisma.officialNotice.deleteMany({ where: { examId: row.id } });
      await prisma.exam.delete({ where: { id: row.id } });
    }
  });

  it('a source the tutor didn’t really read is not shown or kept', async () => {
    writer.mockResolvedValueOnce(written('https://upsc.gov.in/made-up.pdf'));
    const { draft } = await draftOf((await student('invented')).cookie, `NDA ${word}`);
    expect(draft).toMatchObject({ status: 'READY', source: 'AI', sourceUrl: null });
    expect(await prisma.syllabusLibrary.count({ where: { title: `NDA ${word}` } })).toBe(0);
  });

  it('asking again gives the same draft, without writing a second one', async () => {
    const { cookie } = await student('again');
    writer.mockResolvedValue(written(''));
    const first = await draftOf(cookie, `CDS ${word}`);
    const second = await draftOf(cookie, `CDS ${word}`);
    expect(second.draft!.id).toBe(first.draft!.id);
    expect(writer).toHaveBeenCalledTimes(1);
    expect((await api('get', 'student/syllabus-drafts/latest', cookie)).body.data.id).toBe(first.draft!.id);
  });

  it('an unknown exam or a fault says so and costs nothing; a few new drafts a day are allowed', async () => {
    const { userId, cookie } = await student('limits');
    writer.mockResolvedValueOnce(written('', { known: false, topics: [] }));
    expect((await draftOf(cookie, `Blah ${word}`)).draft).toMatchObject({ status: 'FAILED', failReason: 'unknown', topics: [] });
    writer.mockRejectedValueOnce(new Error('socket closed'));
    expect((await draftOf(cookie, `Blah ${word}`)).draft).toMatchObject({ status: 'FAILED', failReason: 'busy' });
    expect((await api('get', 'student/syllabus-drafts/latest', cookie)).body.data).toBeNull();

    writer.mockResolvedValue(written(''));
    for (let i = 0; i < DAILY_DRAFTS; i++) expect((await draftOf(cookie, `Exam ${'abcdefgh'[i]} ${word}`)).draft).toMatchObject({ status: 'READY' });
    const refused = await draftOf(cookie, `Exam z ${word}`);
    expect(refused.draft).toBeNull();
    expect(refused.results).toContain('tomorrow');
    expect(await prisma.syllabusDraft.count({ where: { studentId: userId } })).toBe(DAILY_DRAFTS + 2);
  });

  it('a phone number or email in the name goes nowhere', async () => {
    const { cookie } = await student('private');
    for (const exam of ['SSC 9876543210', 'SSC a@b.in']) expect((await draftOf(cookie, exam)).draft).toBeNull();
    expect(writer).not.toHaveBeenCalled();
  });
});

describe('shared AI syllabuses (shared_ai_syllabus)', () => {
  const kept = (title: string) => prisma.syllabusLibrary.findFirstOrThrow({ where: { title } });

  it('an AI guess with no official page is also kept for other students, and expires after 30 days', async () => {
    on.shared_ai_syllabus = true;
    const exam = `NDA-X ${word}`;
    const [a, b, c] = [await student('ai-a'), await student('ai-b'), await student('ai-c')];
    writer.mockResolvedValue(written(''));
    expect((await draftOf(a.cookie, exam)).draft).toMatchObject({ status: 'READY', source: 'AI', sourceUrl: null });
    expect(writer).toHaveBeenCalledTimes(1);
    expect(await prisma.syllabusLibrary.count({ where: { title: exam } })).toBe(1);

    expect((await draftOf(b.cookie, exam)).draft).toMatchObject({ status: 'READY', source: 'AI', sourceUrl: null });
    expect(writer).toHaveBeenCalledTimes(1); // served from the shared store, no second write

    await prisma.syllabusLibrary.update({ where: { id: (await kept(exam)).id }, data: { builtAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect((await draftOf(c.cookie, exam)).draft).toMatchObject({ source: 'AI' });
    expect(writer).toHaveBeenCalledTimes(2); // 30 days passed, written again
  });

  it('with the switch off, an AI guess is never kept, and an existing kept row (from while it was on) is never read', async () => {
    on.shared_ai_syllabus = true;
    const exam = `Toggle ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('tog-a')).cookie, exam);
    expect(await prisma.syllabusLibrary.count({ where: { title: exam } })).toBe(1);

    on.shared_ai_syllabus = false;
    writer.mockResolvedValueOnce(written(''));
    expect((await draftOf((await student('tog-b')).cookie, exam)).draft).toMatchObject({ source: 'AI' });
    expect(writer).toHaveBeenCalledTimes(2); // not served from the now-hidden row
    expect(await prisma.syllabusLibrary.count({ where: { title: exam } })).toBe(1); // and nothing new was kept while off
  });

  it('a real official page always replaces an earlier AI guess for the same exam, and an AI guess never replaces it back', async () => {
    on.shared_ai_syllabus = true;
    const exam = `Replace-Me ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('rep-a')).cookie, exam);
    expect((await kept(exam)).source).toBe('AI');

    writer.mockResolvedValueOnce(written(PAGE.url));
    await draftOf((await student('rep-b')).cookie, exam, { fresh: true });
    expect((await kept(exam)).source).toBe('OFFICIAL');

    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('rep-c')).cookie, exam, { fresh: true });
    expect((await kept(exam)).source).toBe('OFFICIAL'); // an AI guess never downgrades it
  });

  it('once staff have checked a kept AI syllabus, a later "fresh" AI guess from another student never overwrites it (though that student still gets their own new draft)', async () => {
    on.shared_ai_syllabus = true;
    const exam = `Checked-AI ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('chk-a')).cookie, exam);
    const row = await kept(exam);
    expect(row.source).toBe('AI');

    const admin = await staff('content-admin@rajyarank.dev');
    await api('patch', `admin/syllabus-library/${row.id}`, admin, { checked: true }).expect(200);
    expect((await kept(exam)).checkedAt).not.toBeNull();

    writer.mockResolvedValueOnce(written('', { topics: Array.from({ length: 3 }, (_, i) => ({ subject: 'Different', chapter: '', topic: `New ${i}`, minutes: 30 })) }));
    const second = await student('chk-b');
    const again = await draftOf(second.cookie, exam, { fresh: true });
    expect(writer).toHaveBeenCalledTimes(2); // the asking student still gets a newly generated draft of their own
    expect(again.draft!.topics[0]!.name).toBe('New 0');

    const stillKept = await kept(exam);
    expect(stillKept.checkedAt).not.toBeNull(); // the checked row itself was never overwritten
    expect(stillKept.topics).toEqual(row.topics); // nor was its content replaced
  });

  it('a checked AI syllabus is still reused after 30 days, unlike an unchecked one', async () => {
    on.shared_ai_syllabus = true;
    const exam = `Checked-Old ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('chkold-a')).cookie, exam);
    const row = await kept(exam);

    const admin = await staff('content-admin@rajyarank.dev');
    await api('patch', `admin/syllabus-library/${row.id}`, admin, { checked: true }).expect(200);
    await prisma.syllabusLibrary.update({ where: { id: row.id }, data: { builtAt: new Date(Date.now() - 31 * 86_400_000) } });

    expect((await draftOf((await student('chkold-b')).cookie, exam)).draft).toMatchObject({ source: 'AI' });
    expect(writer).toHaveBeenCalledTimes(1); // still served from the checked row, despite being 31 days old
  });

  it('an unchecked AI syllabus still expires after 30 days', async () => {
    on.shared_ai_syllabus = true;
    const exam = `Unchecked-Old ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('unchkold-a')).cookie, exam);
    await prisma.syllabusLibrary.update({ where: { id: (await kept(exam)).id }, data: { builtAt: new Date(Date.now() - 31 * 86_400_000) } });

    writer.mockResolvedValueOnce(written(''));
    expect((await draftOf((await student('unchkold-b')).cookie, exam)).draft).toMatchObject({ source: 'AI' });
    expect(writer).toHaveBeenCalledTimes(2); // 30 days passed, written again — unchanged by this fix
  });

  it('once a newer official notice exists, a checked AI syllabus is read again and replaced, unchecked', async () => {
    on.shared_ai_syllabus = true;
    const name = `Checked-Notice ${word}`;
    const row = await prisma.exam.create({ data: { code: `${tag}-chknotice`, nameHi: name, nameEn: name, stateId: (await prisma.state.findFirstOrThrow()).id, examBodyId: (await prisma.examBody.findFirstOrThrow()).id } });
    try {
      writer.mockResolvedValueOnce(written(''));
      await draftOf((await student('chknot-a')).cookie, name);
      const before = await kept(name);

      const admin = await staff('content-admin@rajyarank.dev');
      await api('patch', `admin/syllabus-library/${before.id}`, admin, { checked: true }).expect(200);
      expect((await kept(name)).checkedAt).not.toBeNull();

      await prisma.officialNotice.create({
        data: { examId: row.id, noticeNumber: '1', publishedDate: new Date(), publishedAt: new Date(), status: 'PUBLISHED', titleHi: 'x', titleEn: 'x', bodyHi: 'x', bodyEn: 'x', sourceUrl: PAGE.url, affectedConceptIds: [], eligibleQualifications: [], eligibleCategories: [] },
      });

      writer.mockResolvedValueOnce(written('', { topics: Array.from({ length: 3 }, (_, i) => ({ subject: 'Different', chapter: '', topic: `Notice ${i}`, minutes: 30 })) }));
      expect((await draftOf((await student('chknot-b')).cookie, name)).draft).toMatchObject({ source: 'AI' });
      expect(writer).toHaveBeenCalledTimes(2); // the notice made the checked row stale, so it was read again

      const after = await kept(name);
      expect(after.checkedAt).toBeNull(); // replaced, unchecked
      expect(after.topics).not.toEqual(before.topics);
    } finally {
      await prisma.officialNotice.deleteMany({ where: { examId: row.id } });
      await prisma.exam.delete({ where: { id: row.id } });
    }
  });

  it('a newer official notice also means reading an AI-kept syllabus again', async () => {
    on.shared_ai_syllabus = true;
    const name = `Driver ${word}`;
    const row = await prisma.exam.create({ data: { code: `${tag}-driver`, nameHi: name, nameEn: name, stateId: (await prisma.state.findFirstOrThrow()).id, examBodyId: (await prisma.examBody.findFirstOrThrow()).id } });
    try {
      writer.mockResolvedValue(written(''));
      await draftOf((await student('an1')).cookie, name);
      await draftOf((await student('an2')).cookie, name);
      expect(writer).toHaveBeenCalledTimes(1);
      await prisma.officialNotice.create({
        data: { examId: row.id, noticeNumber: '1', publishedDate: new Date(), publishedAt: new Date(), status: 'PUBLISHED', titleHi: 'x', titleEn: 'x', bodyHi: 'x', bodyEn: 'x', sourceUrl: PAGE.url, affectedConceptIds: [], eligibleQualifications: [], eligibleCategories: [] },
      });
      await draftOf((await student('an3')).cookie, name);
      expect(writer).toHaveBeenCalledTimes(2);
    } finally {
      await prisma.officialNotice.deleteMany({ where: { examId: row.id } });
      await prisma.exam.delete({ where: { id: row.id } });
    }
  });

  it('a student who already got the shared AI syllabus and asks again "fresh" gets a newly generated one', async () => {
    on.shared_ai_syllabus = true;
    const exam = `Ask-Twice ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('fresh-a')).cookie, exam);

    const second = await student('fresh-b');
    expect((await draftOf(second.cookie, exam)).draft).toMatchObject({ source: 'AI' });
    expect(writer).toHaveBeenCalledTimes(1); // reused, not regenerated

    writer.mockResolvedValueOnce(written('', { topics: Array.from({ length: 3 }, (_, i) => ({ subject: 'Different', chapter: '', topic: i === 0 ? 'A new topic' : `Other ${i}`, minutes: 30 })) }));
    const again = await draftOf(second.cookie, exam, { fresh: true });
    expect(writer).toHaveBeenCalledTimes(2); // generated again, not served from the cache
    expect(again.draft!.topics[0]!.name).toBe('A new topic');
  });

  it('an institute student’s own AI guess never enters the shared store, though they can still read one', async () => {
    on.shared_ai_syllabus = true;
    const org = await prisma.organization.create({ data: { name: `InstAI ${word}`, code: `${tag}-instai` } });
    const kid = await student('inst-ai', {}, org.id);
    const own = `Institute-Only ${word}`;
    writer.mockResolvedValueOnce(written(''));
    expect((await draftOf(kid.cookie, own)).draft).toMatchObject({ source: 'AI' });
    expect(await prisma.syllabusLibrary.count({ where: { title: own } })).toBe(0);

    const shared = `Institute-Read ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('seed-for-inst')).cookie, shared);
    writer.mockClear();
    expect((await draftOf(kid.cookie, shared)).draft).toMatchObject({ source: 'AI' });
    expect(writer).not.toHaveBeenCalled(); // read like anyone else
  });

  it('a reused AI syllabus from the shared library does not use one of the student’s daily drafts', async () => {
    on.shared_ai_syllabus = true;
    const exam = `No-Cost ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('cost-a')).cookie, exam);

    const { cookie } = await student('cost-b');
    writer.mockResolvedValue(written(''));
    for (let i = 0; i < DAILY_DRAFTS; i++) expect((await draftOf(cookie, `Cost-Other-${i} ${word}`)).draft).toMatchObject({ status: 'READY' });
    expect((await draftOf(cookie, exam)).draft).toMatchObject({ source: 'AI' }); // the daily allowance is already used up, but this one is free
  });

  it('Super Admin can remove a wrong AI-written row too, with an audit log entry, the same as an official one', async () => {
    on.shared_ai_syllabus = true;
    const title = `BadAI ${word}`;
    writer.mockResolvedValueOnce(written(''));
    await draftOf((await student('bad-ai')).cookie, title);
    const superAdmin = await staff('super-admin@rajyarank.dev');
    const row = (await api('get', 'admin/syllabus-library', superAdmin).expect(200)).body.data.find((r: { title: string }) => r.title === title);
    expect(row).toMatchObject({ source: 'AI', sourceUrl: null });
    await api('delete', `admin/syllabus-library/${row.id}`, superAdmin).expect(200);
    const log = await prisma.auditLog.findFirst({ where: { targetId: row.id, action: 'syllabus.removed' } });
    expect(log).toBeTruthy();
  });
});

it('an institute’s student sees their institute’s syllabus first, unless it is suspended; others see RajyaRank’s', async () => {
  await course(9);
  const org = await prisma.organization.create({ data: { name: `Asha ${word}`, code: tag } });
  await course(9, org.id);
  const title = `Class 9 ${word}`;
  const member = await student('member', { classLevel: '9' }, org.id);
  const alone = await student('alone', { classLevel: '9' });
  const { draft } = await draftOf(member.cookie, title);
  expect(draft).toMatchObject({ status: 'READY', source: 'INSTITUTE', sourceName: `Asha ${word}` });
  expect(draft!.topics[0]!.name).toBe('Theirs 0');
  expect((await draftOf(alone.cookie, title)).draft).toMatchObject({ source: 'RAJYARANK', topics: expect.arrayContaining([expect.objectContaining({ name: 'Ours 0' })]) });
  expect(writer).not.toHaveBeenCalled();
  await api('post', `student/syllabus-drafts/${draft!.id}/save`, member.cookie, pick(draft!)).expect(201);
  expect((await prisma.customTopic.findFirstOrThrow({ where: { studentId: member.userId } })).source).toBe('RAJYARANK');
  await prisma.organization.update({ where: { id: org.id }, data: { status: 'SUSPENDED' } });
  const late = await student('late', { classLevel: '9' }, org.id);
  expect((await draftOf(late.cookie, title)).draft).toMatchObject({ source: 'RAJYARANK' });
  // They have seen it and want another.
  writer.mockResolvedValueOnce(written(''));
  expect((await draftOf(alone.cookie, title, { fresh: true })).draft).toMatchObject({ source: 'AI' });
});

describe('a goal', () => {
  it('years away sits beside the class, which stays', async () => {
    const { userId, cookie } = await student('child', { classLevel: '8', board: 'CBSE', targetExamId: null });
    const plan = await prisma.studyPlan.create({ data: { studentId: userId, dailyMinutesGoal: 60, status: 'ACTIVE' } });
    const { results } = await turn(cookie, ['set_goal', { exam: `UPSC ${word}` }]);
    expect(results).toContain('"classLevelKept":"8"');
    expect(await prisma.studentProfile.findUniqueOrThrow({ where: { userId } })).toMatchObject({ classLevel: '8', board: 'CBSE', customExamName: `UPSC ${word}`, targetExamId: null, targetDate: null });
    expect((await prisma.studyPlan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe('ACTIVE');
    expect((await turn(cookie, ['set_goal', { exam: 'NDA', examDate: '2020-01-01' }])).results).toContain('future date');
  });
});

it('a plan needs a day to end on, and runs for a year at most', async () => {
  const { cookie } = await student('dates');
  expect((await turn(cookie, ['build_study_plan', {}])).cards).toEqual([]);
  const far = await turn(cookie, ['build_study_plan', { until: inDays(2000) }]);
  expect(far.results).toContain('first year');
  expect(far.cards).toEqual([{ type: 'plan', until: inDays(365), minutesPerDay: 120 }]);
  for (const body of [{ until: inDays(-1), minutesPerDay: 60 }, { until: inDays(400), minutesPerDay: 60 }, { until: inDays(30), minutesPerDay: 5 }]) await api('post', 'student/study-plan/built/preview', cookie, body).expect(422);
});

it('nobody can open or save another student’s draft', async () => {
  writer.mockResolvedValueOnce(written(''));
  const { draft } = await draftOf((await student('owner')).cookie, `CAT ${word}`);
  const other = await student('other');
  await api('get', `student/syllabus-drafts/${draft!.id}`, other.cookie).expect(404);
  await api('post', `student/syllabus-drafts/${draft!.id}/save`, other.cookie, pick(draft!)).expect(404);
  await api('get', `student/syllabus-drafts/${draft!.id}`, await staff('super-admin@rajyarank.dev')).expect(403);
});

it('switched off, there are no new tools, cards or addresses', async () => {
  on.tutor_syllabus = false;
  const { cookie } = await student('off');
  chat.mockResolvedValueOnce(says({ type: 'text', text: 'ok' }));
  const { data } = (await api('post', 'agent/chat', cookie, { message: 'Syllabus?', cards: true }).expect(201)).body;
  expect(data.cards).toBeUndefined();
  const sent = chat.mock.calls[0]![0];
  expect(sent.tools.map((t: { name: string }) => t.name)).not.toEqual(expect.arrayContaining(['draft_syllabus']));
  const codes = [await api('get', 'student/syllabus-drafts/latest', cookie), await api('post', 'student/study-plan/built/preview', cookie, { until: inDays(30), minutesPerDay: 60 })].map((r) => r.status);
  expect(codes.every((s) => s >= 400 && s < 500)).toBe(true);
});

it('RajyaRank staff mark a kept syllabus checked or remove it; nobody else can', async () => {
  const title = `CTET ${word}`;
  writer.mockResolvedValueOnce(written(PAGE.url));
  await draftOf((await student('lib')).cookie, title);
  const admin = await staff('content-admin@rajyarank.dev');
  const row = (await api('get', 'admin/syllabus-library', admin).expect(200)).body.data.find((r: { title: string }) => r.title === title);
  expect(row).toMatchObject({ checkedAt: null, sourceUrl: PAGE.url });
  await api('patch', `admin/syllabus-library/${row.id}`, admin, { checked: true }).expect(200);
  const reader = await student('lib-two');
  expect((await draftOf(reader.cookie, title)).draft!.checkedAt).not.toBeNull();
  for (const cookie of [reader.cookie, await staff('teacher@rajyarank.dev'), await staff('head@greenvalley.dev')]) {
    await api('get', 'admin/syllabus-library', cookie).expect(403);
    await api('delete', `admin/syllabus-library/${row.id}`, cookie).expect(403);
  }
  await api('delete', `admin/syllabus-library/${row.id}`, admin).expect(200);
  await api('delete', `admin/syllabus-library/${row.id}`, admin).expect(404);
  const log = await prisma.auditLog.findMany({ where: { targetId: row.id }, orderBy: { createdAt: 'asc' } });
  expect(log.map((l) => l.action)).toEqual(['syllabus.checked', 'syllabus.removed']);
});

it('Super Admin moderates the kept syllabus library too (syllabus.moderate, platform-wide)', async () => {
  const title = `CTET-SA ${word}`;
  writer.mockResolvedValueOnce(written(PAGE.url));
  await draftOf((await student('lib-sa')).cookie, title);
  const superAdmin = await staff('super-admin@rajyarank.dev');
  const row = (await api('get', 'admin/syllabus-library', superAdmin).expect(200)).body.data.find((r: { title: string }) => r.title === title);
  expect(row).toBeTruthy();
  await api('patch', `admin/syllabus-library/${row.id}`, superAdmin, { checked: true }).expect(200);
  await api('delete', `admin/syllabus-library/${row.id}`, superAdmin).expect(200);
});
