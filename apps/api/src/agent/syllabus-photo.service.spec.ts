import type { Principal } from '@rajyarank/auth';
import { jpegFixture } from '../../test/jpeg-fixture';
import { SyllabusPhotoService } from './syllabus-photo.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;
const T = (topic: string, subject = '', chapter = '') => ({ subject, chapter, topic });
const reply = (topics: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: typeof topics === 'string' ? topics : JSON.stringify({ topics }) }] });

function build(answer: unknown, locale = 'en') {
  const create = jest.fn(async (_body: Record<string, any>, _opts: unknown) => answer);
  const prisma = {
    user: { findUnique: jest.fn(async () => ({ locale })) },
    studentProfile: { findUnique: jest.fn(async () => ({ classLevel: '7', board: 'CBSE', targetExamId: null })) },
    topic: { findMany: jest.fn(async () => [{ id: 't1', nameEn: 'Fractions', nameHi: 'भिन्न', chapter: { subject: { nameEn: 'Mathematics', nameHi: 'गणित' } }, lessons: [] }]) },
    // No create: saving anything from here would throw.
    customTopic: { findMany: jest.fn(async () => [{ subject: 'Maths', moduleName: null, name: 'integers' }]) },
  };
  const agent = { runStudentTurn: jest.fn(async (_p: unknown, work: (c: unknown) => unknown) => work({ messages: { create } })) };
  const ops = { recordUsage: jest.fn() };
  const service = new SyllabusPhotoService({ ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5' } as never, prisma as never, { assertOn: jest.fn() } as never, agent as never, ops as never);
  return { service, create, agent, ops };
}

it('turns three topics in a photo into three suggestions, linked and marked if already added', async () => {
  const { service, create, ops } = build(reply([T('Fractions', 'Maths', 'Chapter 2'), T('Integers', 'Maths'), T('Light', 'Science')]));
  const { suggestions } = await service.read(student, jpegFixture());
  expect(suggestions).toEqual([
    { subject: 'Maths', chapter: 'Chapter 2', name: 'Fractions', alreadyAdded: false, match: expect.objectContaining({ topicId: 't1' }) },
    { subject: 'Maths', chapter: null, name: 'Integers', alreadyAdded: true, match: null },
    { subject: 'Science', chapter: null, name: 'Light', alreadyAdded: false, match: null },
  ]);
  expect(ops.recordUsage).toHaveBeenCalledTimes(1);

  const body = create.mock.calls[0]![0];
  const sent = Buffer.from(body.messages[0].content[0].source.data, 'base64');
  expect(sent.includes('SECRET-PLACE')).toBe(false);
  // Haiku 5.5 rejects these, and forced structure is what keeps the answer safe to parse.
  for (const key of ['temperature', 'top_p', 'fallbacks', 'tool_choice']) expect(body).not.toHaveProperty(key);
  expect(body.output_config.format.type).toBe('json_schema');
});

it('drops repeats, blanks and anything with a phone or ID number, and stops at 100', async () => {
  const many = Array.from({ length: 150 }, (_, i) => T(`Topic number ${i}`));
  const { service } = build(reply([T('Light'), T(' light '), T('  '), T('Call 98765 43210'), T('Roll ९८७६५४३२१०'), T('Sound', 'Tel 98765-43210'), ...many]));
  const names = (await service.read(student, jpegFixture())).suggestions.map((s) => s.name);
  expect(names).toHaveLength(100);
  expect(names.slice(0, 2)).toEqual(['Light', 'Topic number 0']);
});

it('returns an empty list for a photo with no topics', async () => {
  expect(await build(reply([])).service.read(student, jpegFixture())).toEqual({ suggestions: [] });
});

it.each([
  ['a page with too much on it', reply('{"topics":[{"sub', 'max_tokens'), 'one part at a time'],
  ['a refusal', { stop_reason: 'refusal', content: [], usage: {} }, 'couldn’t be read'],
  ['broken JSON', reply('Sure! Here are'), 'couldn’t be read'],
  ['the wrong shape', reply([{ name: 'x' }]), 'couldn’t be read'],
])('%s fails inside the paid turn, so it is refunded', async (_n, answer, words) => {
  const { service, agent } = build(answer);
  await expect(service.read(student, jpegFixture())).rejects.toThrow(words);
  await expect(agent.runStudentTurn.mock.results[0]!.value).rejects.toThrow(words);
});

it('a file that isn’t a photo is refused in the student’s language before anything is charged', async () => {
  const { service, agent } = build(reply([]), 'hi');
  await expect(service.read(student, Buffer.from('%PDF-1.7'))).rejects.toThrow('JPEG फ़ोटो चुनें');
  await expect(service.read(student, undefined)).rejects.toThrow('JPEG फ़ोटो चुनें');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('staff can’t use it', async () => {
  await expect(build(reply([])).service.read({ ...student, kind: 'STAFF' } as Principal, jpegFixture())).rejects.toThrow('Student account');
});
