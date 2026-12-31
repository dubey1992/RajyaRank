import type { Principal } from '@rajyarank/auth';
import { MAX_PAPER_PAGES, MAX_PAPER_READ_BYTES } from '@rajyarank/contracts';
import { PDFDocument } from 'pdf-lib';
import { AppError } from '../common/errors/app-error';
import { PaperReaderService } from './paper-reader.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;
const O = (label: string, text = '') => ({ label, text });
const Q = (number: string, text: string, options: { label: string; text: string }[] = []) => ({ number, text, options });
const reply = (data: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const OK = { title: null, year: null, questions: [], answerKey: [] };

const kept = new Map<string, string>();
const redis = {
  get: async (key: string) => kept.get(key) ?? null,
  del: async (key: string) => kept.delete(key),
  set: async (key: string, value: string, ...how: unknown[]) => (how.includes('NX') && kept.has(key) ? null : (kept.set(key, value), 'OK')),
};
beforeEach(() => kept.clear());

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
  const service = new PaperReaderService({ ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5' } as never, prisma as never, features as never, s3 as never, agent as never, ops as never, { client: redis } as never);
  return { service, create, prisma, features, s3, agent, ops };
}

it('reads questions and a printed answer key, formatted for the existing answerKeyText field', async () => {
  const { service, create, ops } = build(
    reply({
      title: 'UPSC Prelims 2023',
      year: 2023,
      questions: [Q('1', 'What is 2+2?', [O('A', '3'), O('B', '4')]), Q('2', 'Capital of France?', [O('A', 'Paris'), O('B', 'Lyon')])],
      answerKey: [{ number: '1', key: 'B' }, { number: '2', key: 'a' }],
    }),
  );
  const result = await service.read(student, 'a1');
  expect(result).toEqual({
    title: 'UPSC Prelims 2023',
    year: 2023,
    answerKeyText: '1:B, 2:A',
    questionCount: 2,
    questions: [Q('1', 'What is 2+2?', [O('A', '3'), O('B', '4')]), Q('2', 'Capital of France?', [O('A', 'Paris'), O('B', 'Lyon')])],
    droppedForPrivacy: 0,
  });
  expect(ops.recordUsage).toHaveBeenCalledTimes(1);
  const body = create.mock.calls[0]![0];
  expect(body.messages[0].content[0]).toMatchObject({ type: 'document', source: { media_type: 'application/pdf' } });
});

it('keeps a printed answer key\'s own option labels (Hindi letters), not re-lettered A/B/C/D', async () => {
  const { service } = build(reply({ ...OK, questions: [Q('1', 'भारत की राजधानी?', [O('क', 'मुंबई'), O('ख', 'दिल्ली'), O('ग', 'चेन्नई')])] }));
  const result = await service.read(student, 'a1');
  expect(result.questions[0]!.options).toEqual([O('क', 'मुंबई'), O('ख', 'दिल्ली'), O('ग', 'चेन्नई')]);
});

it('keeps the extracted questions even when the key only covers some of them — nothing is thrown away', async () => {
  const { service } = build(
    reply({ ...OK, questions: [Q('31', 'Q31 text'), Q('32', 'Q32 text'), Q('33', 'Q33 text')], answerKey: [{ number: '31', key: 'A' }] }),
  );
  const result = await service.read(student, 'a1');
  expect(result.answerKeyText).toBe('31:A');
  expect(result.questions.map((q) => q.number)).toEqual(['31', '32', '33']);
});

it('with no printed key, keeps the extracted questions so an attempt can be marked later', async () => {
  const { service } = build(reply({ ...OK, questions: [Q('1', 'What is 2+2?')] }));
  const result = await service.read(student, 'a1');
  expect(result).toEqual({ title: null, year: null, answerKeyText: '', questionCount: 1, questions: [{ number: '1', text: 'What is 2+2?', options: [] }], droppedForPrivacy: 0 });
});

it('sends an image block for a photo asset', async () => {
  const { service, create } = build(reply(OK), { mimeType: 'image/jpeg' });
  await service.read(student, 'a1');
  expect(create.mock.calls[0]![0].messages[0].content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg' } });
});

it('keeps a maths/data question with several separate numbers that add up to 10+ digits in total', async () => {
  const { service } = build(reply({ ...OK, questions: [Q('1', 'In 2024, out of 1200000 candidates, 345000 qualified — find the percentage.')] }));
  const result = await service.read(student, 'a1');
  expect(result.questions.map((q) => q.number)).toEqual(['1']);
  expect(result.droppedForPrivacy).toBe(0);
});

it('keeps a number series and a subtraction, which only look long when every digit is counted', async () => {
  const { service } = build(reply({ ...OK, questions: [Q('1', 'Find the next term: 2 4 8 16 32 64 128 ?'), Q('2', 'Find 1200000 - 345000')] }));
  expect(await service.read(student, 'a1')).toMatchObject({ questionCount: 2, droppedForPrivacy: 0 });
});

it('drops a question with a phone or ID number (one number-shaped token, 10+ digits), tells how many, and stops at 200', async () => {
  const many = Array.from({ length: 250 }, (_, i) => Q(String(i + 3), `Question number ${i}`));
  const { service } = build(reply({ ...OK, questions: [Q('a', 'Call 98765 43210'), Q('b', 'Fine', [O('1', 'Roll ९८७६५४३२१०')]), ...many] }));
  const result = await service.read(student, 'a1');
  expect(result.questions).toHaveLength(200);
  expect(result.questions.some((q) => q.number === 'a' || q.number === 'b')).toBe(false);
  expect(result.droppedForPrivacy).toBe(2);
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

it('a PDF with too many pages is refused before anything is charged', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 0; i < MAX_PAPER_PAGES + 1; i++) doc.addPage();
  const bytes = Buffer.from(await doc.save());
  const { service, agent, s3 } = build(reply(OK));
  s3.read.mockResolvedValueOnce(bytes);
  await expect(service.read(student, 'a1')).rejects.toThrow('more than');
  expect(agent.runStudentTurn).not.toHaveBeenCalled();
});

it('a PDF within the page limit is read as usual', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 0; i < MAX_PAPER_PAGES; i++) doc.addPage();
  const bytes = Buffer.from(await doc.save());
  const { service, agent, s3 } = build(reply(OK));
  s3.read.mockResolvedValueOnce(bytes);
  await service.read(student, 'a1');
  expect(agent.runStudentTurn).toHaveBeenCalledTimes(1);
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

it('asks in the student’s own language when a PDF has too many pages', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 0; i < MAX_PAPER_PAGES + 1; i++) doc.addPage();
  const bytes = Buffer.from(await doc.save());
  const { service, s3 } = build(reply(OK), {}, 'hi');
  s3.read.mockResolvedValueOnce(bytes);
  await expect(service.read(student, 'a1')).rejects.toThrow('ज़्यादा पेज');
});

describe('a long paper', () => {
  /** A PDF whose pages are 100, 101, 102... wide, so a test can tell from the
   *  bytes sent which pages they are. */
  const pdf = async (pages: number) => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < pages; i++) doc.addPage([100 + i, 500]);
    return Buffer.from(await doc.save());
  };
  const pagesIn = async (body: Record<string, any>) => {
    const doc = await PDFDocument.load(Buffer.from(body.messages[0].content[0].source.data, 'base64'));
    return doc.getPages().map((page) => Math.round(page.getWidth()) - 100);
  };
  const noteIn = (body: Record<string, any>) => body.messages[0].content[1].text as string;
  async function long(pages: number, answer: (pages: number[], body: Record<string, any>) => unknown) {
    const made = build(reply(OK));
    made.s3.read.mockResolvedValue(await pdf(pages));
    made.create.mockImplementation(async (body) => answer(await pagesIn(body), body));
    return made;
  }

  it('reads 120 questions on 12 pages in parts, in order, for one charge', async () => {
    const { service, create, agent, ops } = await long(12, (pages) =>
      // Ten a page, the page after the part included, as a model might.
      reply({ ...OK, title: pages[0] === 0 ? 'BPSC 2024' : null, questions: pages.flatMap((n) => Array.from({ length: 10 }, (_, i) => Q(String(n * 10 + i + 1), `Question ${n * 10 + i + 1}`))), answerKey: pages.includes(11) ? [{ number: '120', key: 'c' }] : [] }),
    );
    const result = await service.read(student, 'a1');
    expect(result.questions.map((q) => q.number)).toEqual(Array.from({ length: 120 }, (_, i) => String(i + 1)));
    expect(result).toMatchObject({ title: 'BPSC 2024', questionCount: 120, answerKeyText: '120:C' });
    expect(create).toHaveBeenCalledTimes(3);
    expect(await Promise.all(create.mock.calls.map(([body]) => pagesIn(body)))).toEqual([[0, 1, 2, 3, 4], [4, 5, 6, 7, 8], [8, 9, 10, 11]]);
    expect(create.mock.calls.map(([body]) => noteIn(body).includes('never list a question that starts on that last page'))).toEqual([true, true, false]);
    expect(agent.runStudentTurn).toHaveBeenCalledTimes(1);
    expect(ops.recordUsage).toHaveBeenCalledTimes(3);
  });

  it('halves pages that are too full for one answer, and loses nothing', async () => {
    const { service, create } = await long(4, (pages) => (pages.length > 3 ? reply('{"tit', 'max_tokens') : reply({ ...OK, questions: pages.map((n) => Q(String(n + 1), `Question ${n + 1}`)) })));
    expect((await service.read(student, 'a1')).questions.map((q) => q.number)).toEqual(['1', '2', '3', '4']);
    expect(await Promise.all(create.mock.calls.map(([body]) => pagesIn(body)))).toEqual([[0, 1, 2, 3], [0, 1, 2], [2, 3]]);
  });

  it('a single page that is too full still says so', async () => {
    const { service } = await long(1, () => reply('{"tit', 'max_tokens'));
    await expect(service.read(student, 'a1')).rejects.toThrow('too much on this paper');
  });

  it('keeps the whole question when a page end cut it in one part', async () => {
    const { service } = await long(8, (pages) => reply({ ...OK, questions: [pages[0] === 0 ? Q('Q.9', 'Which of these') : Q('9', 'Which of these is a river?', [O('A', 'Kosi')])] }));
    expect((await service.read(student, 'a1')).questions).toEqual([Q('Q.9', 'Which of these is a river?', [O('A', 'Kosi')])]);
  });

  it('fails as a whole when one part can’t be read, so no questions go missing unseen', async () => {
    const { service } = await long(8, (pages) => (pages[0] === 0 ? reply({ ...OK, questions: [Q('1', 'x')] }) : reply('not json')));
    await expect(service.read(student, 'a1')).rejects.toThrow('couldn’t be read');
  });
});

describe('a read that carries on by itself', () => {
  it('answers at once, then gives the result', async () => {
    const { service } = build(reply({ ...OK, title: 'Mock', questions: [Q('1', 'x')] }));
    expect(await service.start(student, 'a1')).toEqual({ status: 'READING', result: null });
    await service.settled();
    expect(await service.status(student, 'a1')).toMatchObject({ status: 'READY', result: { title: 'Mock', questionCount: 1 } });
  });

  it('a second press joins the read that is running, for one charge', async () => {
    const { service, agent } = build(reply(OK));
    let finish = () => {};
    agent.runStudentTurn.mockImplementationOnce(() => new Promise((_, reject) => { finish = () => reject(AppError.conflict('x')); }));
    await service.start(student, 'a1');
    await service.start(student, 'a1');
    expect(await service.status(student, 'a1')).toEqual({ status: 'READING', result: null });
    await new Promise((done) => setTimeout(done, 20));
    expect(agent.runStudentTurn).toHaveBeenCalledTimes(1);
    finish();
    await service.settled();
  });

  it('passes on what stopped it, code and all, and can be started again', async () => {
    const { service, agent } = build(reply(OK));
    agent.runStudentTurn.mockRejectedValueOnce(AppError.parentConsentRequired());
    await service.start(student, 'a1');
    await service.settled();
    await expect(service.status(student, 'a1')).rejects.toMatchObject({ code: 'PARENT_CONSENT_REQUIRED' });
    await service.start(student, 'a1');
    await service.settled();
    expect(await service.status(student, 'a1')).toMatchObject({ status: 'READY' });
  });

  it('another student can’t see it, and a read nobody finished says so', async () => {
    const { service } = build(reply(OK));
    await service.start(student, 'a1');
    await service.settled();
    await expect(service.status({ ...student, userId: 's2' }, 'a1')).rejects.toThrow('stopped partway');
  });

  it('checks the file before starting', async () => {
    const { service, agent } = build(reply(OK), { ownerUserId: 'someone-else' });
    await expect(service.start(student, 'a1')).rejects.toThrow('not found');
    expect(agent.runStudentTurn).not.toHaveBeenCalled();
  });
});
