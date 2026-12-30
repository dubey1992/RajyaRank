import type { Principal } from '@rajyarank/auth';
import { RevisionSheetService } from './revision-sheet.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;
const reply = (data: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const TEACHING = { explanation: 'A fraction is a part of a whole.', examples: [{ question: '1/4 + 2/4?', steps: 'Add the tops.', answer: '3/4' }], fromLesson: false };
const SHEET = { notes: '- A fraction is a part of a whole.', flashcards: [{ front: 'What is a fraction?', back: 'A part of a whole.' }, { front: 'Add 1/4 + 2/4', back: '3/4' }, { front: 'Q3', back: 'A3' }, { front: 'Q4', back: 'A4' }], onePage: 'Fractions: a part of a whole. 1/4 + 2/4 = 3/4.' };

function build(answer: unknown, { session = {}, row = null, locale = 'en' }: { session?: Record<string, unknown>; row?: Record<string, unknown> | null; locale?: string } = {}) {
  const create = jest.fn(async (_body: Record<string, any>, _opts: unknown) => answer);
  const prisma = {
    topicSession: {
      findFirst: jest.fn(async () => ({ id: 'ts1', studentId: 's1', topicId: 't1', customTopicId: null, content: { en: { teaching: TEACHING }, hi: { teaching: TEACHING } }, topic: { nameHi: 'भिन्न', nameEn: 'Fractions' }, customTopic: null, ...session })),
    },
    topicRevisionSheet: {
      findUnique: jest.fn(async () => row),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'r1', createdAt: new Date('2026-12-30T00:00:00Z'), ...data })),
      findMany: jest.fn(async () => []),
    },
    user: { findUnique: jest.fn(async () => ({ locale })) },
  };
  const features = { assertOn: jest.fn() };
  const agent = { runStudentTurn: jest.fn(async (_p: unknown, work: (c: unknown) => unknown, _opts?: unknown) => work({ messages: { create } })) };
  const ops = { recordUsage: jest.fn() };
  const service = new RevisionSheetService({ ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never, prisma as never, features as never, agent as never, ops as never);
  return { service, create, prisma, features, agent, ops };
}

it('makes a revision sheet from a topic’s own Learn content and saves it', async () => {
  const { service, create, prisma, agent, ops } = build(reply(SHEET));
  const result = await service.generate(student, 'ts1', 'en');
  expect(result).toMatchObject({ notes: SHEET.notes, onePage: SHEET.onePage, flashcards: SHEET.flashcards, topicSessionId: 'ts1', locale: 'en' });
  expect(prisma.topicRevisionSheet.create).toHaveBeenCalledWith({ data: { topicSessionId: 'ts1', studentId: 's1', locale: 'en', content: SHEET } });
  expect(agent.runStudentTurn.mock.calls[0]![2]).toEqual({ topicId: 't1' });
  expect(ops.recordUsage).toHaveBeenCalledWith({}, 'claude-haiku-5-5', student);
  expect(create.mock.calls[0]![0]).toMatchObject({ model: 'claude-haiku-5-5' });
  expect(create.mock.calls[0]![0].system).toContain('never add a new fact');
});

it('is idempotent — a second call returns the sheet already made, with no new Claude call', async () => {
  const { service, agent } = build(reply(SHEET), { row: { id: 'r1', topicSessionId: 'ts1', studentId: 's1', locale: 'en', content: SHEET, createdAt: new Date('2026-12-30T00:00:00Z') } });
  const result = await service.generate(student, 'ts1', 'en');
  expect(result).toMatchObject({ id: 'r1', notes: SHEET.notes });
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('get() reads an existing sheet with no AI call and no charge', async () => {
  const { service, agent } = build(reply(SHEET), { row: { id: 'r1', topicSessionId: 'ts1', studentId: 's1', locale: 'en', content: SHEET, createdAt: new Date('2026-12-30T00:00:00Z') } });
  const result = await service.get(student, 'ts1', 'en');
  expect(result).toMatchObject({ id: 'r1', notes: SHEET.notes });
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('get() returns null when nothing has been made yet', async () => {
  const { service } = build(reply(SHEET));
  expect(await service.get(student, 'ts1', 'en')).toBeNull();
});

it('refuses a topic whose Learn step hasn’t been opened yet — nothing charged', async () => {
  const { service, agent } = build(reply(SHEET), { session: { content: {} } });
  await expect(service.generate(student, 'ts1', 'en')).rejects.toThrow('Open the topic');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('checks the feature switch before anything is charged', async () => {
  const { service, features, agent } = build(reply(SHEET));
  features.assertOn.mockRejectedValue(new Error('FEATURE_PAUSED'));
  await expect(service.generate(student, 'ts1', 'en')).rejects.toThrow('FEATURE_PAUSED');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('a topic session that is not the student’s own is refused', async () => {
  const { service, prisma } = build(reply(SHEET));
  (prisma.topicSession.findFirst as jest.Mock).mockResolvedValue(null);
  await expect(service.generate(student, 'ts1', 'en')).rejects.toThrow('Topic not found');
});

it('throws, without saving anything, when the reply is not usable JSON', async () => {
  const { service, prisma } = build(reply('not json'));
  await expect(service.generate(student, 'ts1', 'en')).rejects.toThrow('couldn’t be made');
  expect(prisma.topicRevisionSheet.create).not.toHaveBeenCalled();
});

it('staff can’t make a revision sheet', async () => {
  const { service } = build(reply(SHEET));
  await expect(service.generate({ ...student, kind: 'STAFF' } as Principal, 'ts1', 'en')).rejects.toThrow('Student account');
});

it('lists every sheet this student has made, newest first, for the Revision page', async () => {
  const { service, prisma } = build(reply(SHEET));
  (prisma.topicRevisionSheet.findMany as jest.Mock).mockResolvedValue([
    { id: 'r1', topicSessionId: 'ts1', locale: 'en', createdAt: new Date('2026-12-30T00:00:00Z'), topicSession: { topicId: 't1', customTopicId: null, topic: { nameHi: 'भिन्न', nameEn: 'Fractions' }, customTopic: null } },
  ]);
  const result = await service.list(student);
  expect(result).toEqual([{ id: 'r1', topicSessionId: 'ts1', locale: 'en', title: 'Fractions', topic: { topicId: 't1' }, createdAt: '2026-12-30T00:00:00.000Z' }]);
});
