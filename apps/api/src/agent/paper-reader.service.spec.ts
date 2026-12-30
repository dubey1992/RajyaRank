import type { Principal } from '@rajyarank/auth';
import { MAX_PAPER_READ_BYTES } from '@rajyarank/contracts';
import { PaperReaderService } from './paper-reader.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;
const Q = (number: string, text: string, options: string[] = []) => ({ number, text, options });
const reply = (data: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const OK = { title: null, year: null, questions: [], answerKey: [] };

function build(answer: unknown, asset: Record<string, unknown> = {}, locale = 'en') {
  const create = jest.fn(async (_body: Record<string, any>, _opts: unknown) => answer);
  const prisma = {
    mediaAsset: {
      findUnique: jest.fn(async () => ({ id: 'a1', ownerUserId: 's1', status: 'READY', storageKey: 'uploads/a1/paper.pdf', mimeType: 'application/pdf', sizeBytes: 1000, ...asset })),
    },
    user: { findUnique: jest.fn(async () => ({ locale })) },
  };
  const features = { assertOn: jest.fn() };
  const s3 = { read: jest.fn(async () => Buffer.from('%PDF-1.7 fake bytes')) };
  const agent = { runStudentTurn: jest.fn(async (_p: unknown, work: (c: unknown) => unknown) => work({ messages: { create } })) };
  const ops = { recordUsage: jest.fn() };
  const service = new PaperReaderService({ ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5' } as never, prisma as never, features as never, s3 as never, agent as never, ops as never);
  return { service, create, prisma, features, s3, agent, ops };
}

it('reads questions and a printed answer key, formatted for the existing answerKeyText field', async () => {
  const { service, create, ops } = build(
    reply({ title: 'UPSC Prelims 2023', year: 2023, questions: [Q('1', 'What is 2+2?', ['3', '4']), Q('2', 'Capital of France?', ['Paris', 'Lyon'])], answerKey: [{ number: '1', key: 'B' }, { number: '2', key: 'a' }] }),
  );
  const result = await service.read(student, 'a1');
  expect(result).toEqual({ title: 'UPSC Prelims 2023', year: 2023, answerKeyText: '1:B, 2:A', questionCount: 2, questions: [] });
  expect(ops.recordUsage).toHaveBeenCalledTimes(1);
  const body = create.mock.calls[0]![0];
  expect(body.messages[0].content[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } });
});

it('with no printed key, keeps the extracted questions so an attempt can be marked later', async () => {
  const { service } = build(reply({ ...OK, questions: [Q('1', 'What is 2+2?')] }));
  const result = await service.read(student, 'a1');
  expect(result).toEqual({ title: null, year: null, answerKeyText: '', questionCount: 1, questions: [{ number: '1', text: 'What is 2+2?', options: [] }] });
});

it('sends an image block for a photo asset', async () => {
  const { service, create } = build(reply(OK), { mimeType: 'image/jpeg' });
  await service.read(student, 'a1');
  expect(create.mock.calls[0]![0].messages[0].content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg' } });
});

it('drops a question with a phone or ID number, and stops at 200', async () => {
  const many = Array.from({ length: 250 }, (_, i) => Q(String(i + 1), `Question number ${i}`));
  const { service } = build(reply({ ...OK, questions: [Q('a', 'Call 98765 43210'), Q('b', 'Fine', ['Roll ९८७६५४३२१०']), ...many] }));
  const result = await service.read(student, 'a1');
  expect(result.questions).toHaveLength(200);
  expect(result.questions.some((q) => q.number === 'a' || q.number === 'b')).toBe(false);
});

it('dedupes repeated question numbers', async () => {
  const { service } = build(reply({ ...OK, questions: [Q('1', 'First'), Q('1', 'Duplicate')] }));
  const result = await service.read(student, 'a1');
  expect(result.questions).toEqual([{ number: '1', text: 'First', options: [] }]);
});

it.each([
  ['too much on the page', reply('{"title":"x', 'max_tokens'), 'one part at a time'],
  ['a refusal', { stop_reason: 'refusal', content: [], usage: {} }, 'couldn’t be read'],
  ['broken JSON', reply('Sure! Here'), 'couldn’t be read'],
  ['the wrong shape', reply([{ title: 'x' }]), 'couldn’t be read'],
])('%s fails inside the paid turn, so it is refunded', async (_n, answer, words) => {
  const { service, agent } = build(answer);
  await expect(service.read(student, 'a1')).rejects.toThrow(words);
  await expect(agent.runStudentTurn.mock.results[0]!.value).rejects.toThrow(words);
});

it('a file too large to read is refused before anything is charged', async () => {
  const { service, agent } = build(reply(OK), { sizeBytes: MAX_PAPER_READ_BYTES + 1 });
  await expect(service.read(student, 'a1')).rejects.toThrow('too large');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('an upload that is not ready, or not the student’s own, is refused', async () => {
  const notReady = build(reply(OK), { status: 'UPLOADING' });
  await expect(notReady.service.read(student, 'a1')).rejects.toThrow('not ready');
  const notOwned = build(reply(OK), { ownerUserId: 'someone-else' });
  await expect(notOwned.service.read(student, 'a1')).rejects.toThrow('not found');
});

it('staff can’t use it', async () => {
  await expect(build(reply(OK)).service.read({ ...student, kind: 'STAFF' } as Principal, 'a1')).rejects.toThrow('Student account');
});

it('asks in the student’s own language when the file can’t be read', async () => {
  const { service } = build(reply('not json'), {}, 'hi');
  await expect(service.read(student, 'a1')).rejects.toThrow('नहीं पढ़ी जा सकी');
});
