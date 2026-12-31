import type { Principal } from '@rajyarank/auth';
import { parseAnswerKeyText, StudentPapersService } from './student-papers.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;
const FREE_PLAN = { code: 'FREE', papersMarkedPerDay: 5 };

function build(opts: { paper?: Record<string, unknown>; paperReadingOn?: boolean; checkResults?: { ok: boolean; checked: boolean }[]; plan?: object; takePaperMark?: boolean } = {}) {
  const paper = { id: 'p1', answerKey: null, questions: null, ...opts.paper };
  const update = jest.fn(async (args: { data: Record<string, unknown> }) => ({ id: 'att1', paperId: 'p1', submittedAt: new Date('2026-01-01'), ...args.data }));
  const prisma = {
    studentPaperAttempt: {
      findFirst: jest.fn(async () => ({ id: 'att1', paperId: 'p1', studentId: 's1', submittedAt: null })),
      update,
    },
    studentPaper: { findUniqueOrThrow: jest.fn(async () => paper) },
    studentSubscription: { findUnique: jest.fn(async () => null) },
    studentFamilyMember: { findFirst: async () => null },
    studentSubscriptionPlan: { findUniqueOrThrow: jest.fn(async () => opts.plan ?? FREE_PLAN) },
  };
  const features = { isOn: jest.fn(async () => opts.paperReadingOn ?? true) };
  const answerCheck = { checkQuestions: jest.fn(async () => opts.checkResults ?? [{ ok: true, checked: true }]) };
  const quota = {
    takePaperMark: jest.fn(async () => opts.takePaperMark ?? true),
    giveBackPaperMark: jest.fn(async () => undefined),
  };
  const service = new StudentPapersService(prisma as never, {} as never, {} as never, features as never, answerCheck as never, quota as never);
  return { service, prisma, features, answerCheck, quota, update };
}

const O = (label: string, text = '') => ({ label, text });
const QUESTIONS = [{ number: '1', text: 'What is 2+2?' }, { number: '2', text: 'What is 3+3?' }];

describe('parseAnswerKeyText', () => {
  it('parses plain digit numbers', () => {
    expect(parseAnswerKeyText('1:A, 2:C, 3:B')).toEqual({ '1': 'A', '2': 'C', '3': 'B' });
  });

  it('parses a paper that starts at a high question number', () => {
    expect(parseAnswerKeyText('31:A, 32:B, 33:C')).toEqual({ '31': 'A', '32': 'B', '33': 'C' });
  });

  it('parses "Q.1" and "1(a)" style printed numbers', () => {
    expect(parseAnswerKeyText('Q.1:A, Q.2:B')).toEqual({ 'Q.1': 'A', 'Q.2': 'B' });
    expect(parseAnswerKeyText('1(a):A, 1(b):B')).toEqual({ '1(a)': 'A', '1(b)': 'B' });
  });

  it('accepts a dash or a dot as the separator, with or without spaces', () => {
    expect(parseAnswerKeyText('1 - A\n2. B\n3) C')).toEqual({ '1': 'A', '2': 'B', '3': 'C' });
  });

  it('accepts a Hindi option letter as the key', () => {
    expect(parseAnswerKeyText('1:क, 2:ख')).toEqual({ '1': 'क', '2': 'ख' });
  });

  it('reads a key in brackets of its own, and keeps a bracketed question number whole', () => {
    expect(parseAnswerKeyText('1:(A), 2.(b), 3-[C], 4: (क), 1(a):(D)')).toEqual({ '1': 'A', '2': 'B', '3': 'C', '4': 'क', '1(a)': 'D' });
    expect(parseAnswerKeyText('5(a), 6:(A')).toEqual({});
  });

  it('skips an unparseable line without losing the others', () => {
    expect(parseAnswerKeyText('1:A, garbage, 3:B')).toEqual({ '1': 'A', '3': 'B' });
  });
});

describe('submitAttempt — AU-05 fixes', () => {
  it('with no answer key, marks every question by its own printed number and scores when all are checked', async () => {
    const { service, answerCheck, update } = build({ paper: { questions: QUESTIONS }, checkResults: [{ ok: true, checked: true }, { ok: false, checked: true }] });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(answerCheck.checkQuestions).toHaveBeenCalledWith(
      [{ text: 'What is 2+2?', correctAnswer: '4' }, { text: 'What is 3+3?', correctAnswer: '7' }],
      student,
    );
    expect(result).toMatchObject({ score: 1, maxScore: 2, aiMarked: true, markNotes: [{ number: '1', status: 'correct' }, { number: '2', status: 'incorrect' }] });
    expect(update.mock.calls[0]![0].data).toMatchObject({ score: 1, maxScore: 2, markedByAi: true });
  });

  it('scores the questions it could check and leaves the rest "not marked" — never a score out of only the checked ones, never a guess', async () => {
    const { service, quota } = build({ paper: { questions: QUESTIONS }, checkResults: [{ ok: true, checked: true }, { ok: true, checked: false }] });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(result).toMatchObject({ score: 1, maxScore: 1, aiMarked: true, markNotes: [{ number: '1', status: 'correct' }, { number: '2', status: 'not_marked' }] });
    expect(quota.giveBackPaperMark).not.toHaveBeenCalled(); // at least one real check happened
  });

  it('a key covering only some questions keeps every question: key-scored ones and tutor-marked ones combine, never a score out of only the keyed ones', async () => {
    const { service, answerCheck } = build({
      paper: { answerKey: { '1': 'A' }, questions: [{ number: '1', text: 'kept but has a key' }, { number: '2', text: 'no key' }, { number: '3', text: 'no key either' }] },
      checkResults: [{ ok: true, checked: true }, { ok: false, checked: true }],
    });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': 'A', '2': 'right', '3': 'wrong' } });
    expect(answerCheck.checkQuestions).toHaveBeenCalledWith(
      [{ text: 'no key', correctAnswer: 'right' }, { text: 'no key either', correctAnswer: 'wrong' }],
      student,
    );
    expect(result).toMatchObject({
      score: 2, // key-correct (1) + ai-correct (2)
      maxScore: 3, // 1 keyed + 2 ai-checked, never just the 1 keyed question
      aiMarked: true,
      markNotes: [{ number: '1', status: 'correct' }, { number: '2', status: 'correct' }, { number: '3', status: 'incorrect' }],
    });
  });

  it('judges an MCQ answer against the paper\'s own option labels, not re-lettered ones', async () => {
    const { service, answerCheck } = build({ paper: { questions: [{ number: '1', text: 'भारत की राजधानी?', options: [O('क', 'मुंबई'), O('ख', 'दिल्ली')] }] } });
    await service.submitAttempt(student, 'att1', { answers: { '1': 'ख' } });
    expect(answerCheck.checkQuestions).toHaveBeenCalledWith([{ text: 'भारत की राजधानी?\nOptions: क. मुंबई ख. दिल्ली', correctAnswer: 'ख' }], student);
  });

  it('a marking attempt against the daily papersMarkedPerDay cap: refused when the day is used up, no AI call, no score', async () => {
    const { service, answerCheck, quota } = build({ paper: { questions: QUESTIONS }, takePaperMark: false });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(quota.takePaperMark).toHaveBeenCalledWith('s1', 5);
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false, markNotes: [{ number: '1', status: 'not_marked' }, { number: '2', status: 'not_marked' }] });
  });

  it('gives the day back when nothing could actually be checked', async () => {
    const { service, quota } = build({ paper: { questions: QUESTIONS }, checkResults: [{ ok: true, checked: false }, { ok: true, checked: false }] });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(quota.giveBackPaperMark).toHaveBeenCalledWith('s1', expect.any(Date));
    expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false });
  });

  it('never AI-marks with the switch off, even though questions were extracted', async () => {
    const { service, answerCheck, quota } = build({ paper: { questions: QUESTIONS }, paperReadingOn: false });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(quota.takePaperMark).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false });
  });

  it('a real answer key covering every question scores directly, with no AI call and no breakdown shown', async () => {
    const { service, answerCheck } = build({ paper: { answerKey: { '1': 'A', '2': 'B' }, questions: QUESTIONS } });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': 'A', '2': 'C' } });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: 1, maxScore: 2, aiMarked: false, markNotes: undefined });
  });

  it('no key and no extracted questions stays unscored, exactly as before this feature (old papers keep working)', async () => {
    const { service, answerCheck } = build({ paper: {} });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4' } });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false });
  });

  it('pairs "Q.1" on the paper with "1" in the key, and counts each question once', async () => {
    const { service, answerCheck } = build({ paper: { answerKey: { '1': 'A', '2': 'B' }, questions: [{ number: 'Q.1', text: 'x' }, { number: 'Q.2', text: 'y' }] } });
    const result = await service.submitAttempt(student, 'att1', { answers: { 'Q.1': 'A', 'Q.2': 'B' } });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: 2, maxScore: 2 });
  });

  it('scores a hand-typed paper whose key says "Q.1" against the box numbered 1', async () => {
    const { service } = build({ paper: { answerKey: { 'Q.1': 'A', 'Q.2': 'B' } } });
    expect(await service.submitAttempt(student, 'att1', { answers: { '1': 'A' } })).toMatchObject({ score: 1, maxScore: 2 });
  });

  it('refuses a second submit of the same attempt', async () => {
    const { service, prisma } = build({ paper: { answerKey: { '1': 'A' } } });
    (prisma.studentPaperAttempt.findFirst as jest.Mock).mockResolvedValueOnce({ id: 'att1', paperId: 'p1', studentId: 's1', submittedAt: new Date() });
    await expect(service.submitAttempt(student, 'att1', { answers: { '1': 'A' } })).rejects.toThrow('already submitted');
  });
});

describe('startAttempt — AU-05 fix: real question numbers and options, not a sequential index', () => {
  function buildStart(paper: Record<string, unknown>) {
    const create = jest.fn(async () => ({ id: 'att1' }));
    const prisma = {
      studentPaper: { findFirst: jest.fn(async () => ({ id: 'p1', studentId: 's1', deletedAt: null, assetId: 'a1', questionCount: null, answerKey: null, questions: null, ...paper })) },
      studentPaperAttempt: { create },
    };
    // false: short-circuits studentPlanAccess's own 'one_student_plan' check
    // so assertPlanOpen never needs user/studentFreeDays mocked here — this
    // test is about the questions startAttempt returns, not plan access.
    const features = { isOn: jest.fn(async () => false) };
    const service = new StudentPapersService(prisma as never, {} as never, {} as never, features as never, {} as never, {} as never);
    return { service, prisma };
  }

  it('returns the paper\'s own extracted questions (with real numbers and options) when the reader found any', async () => {
    const { service } = buildStart({ questions: [{ number: '31', text: 'Q31', options: [O('A', 'x')] }, { number: '32', text: 'Q32' }] });
    const result = await service.startAttempt(student, 'p1');
    expect(result).toEqual({ attemptId: 'att1', assetId: 'a1', questionCount: 2, questions: [{ number: '31', text: 'Q31', options: [O('A', 'x')] }, { number: '32', text: 'Q32' }] });
  });

  it('gives a box to a question the key has but the reader left out, so it is never marked wrong unseen', async () => {
    const { service } = buildStart({ questions: [{ number: '1', text: 'Q1' }, { number: '3', text: 'Q3' }], answerKey: { '1': 'A', '2': 'B', '3': 'C' } });
    const result = await service.startAttempt(student, 'p1');
    expect(result.questions!.map((q) => q.number)).toEqual(['1', '3', '2']);
    expect(result.questionCount).toBe(3);
  });

  it('a hand-typed key that starts at 31 gets boxes numbered from 31', async () => {
    const { service } = buildStart({ answerKey: { '31': 'A', '32': 'B' } });
    expect((await service.startAttempt(student, 'p1')).questions!.map((q) => q.number)).toEqual(['31', '32']);
  });

  it('a hand-typed key numbered from 1 keeps the plain 1..n boxes', async () => {
    const { service } = buildStart({ questionCount: 5, answerKey: { 'Q.1': 'A', '2': 'B' } });
    expect(await service.startAttempt(student, 'p1')).toMatchObject({ questionCount: 5, questions: null });
  });

  it('falls back to null (sequential 1..n) for a hand-typed paper with only a question count', async () => {
    const { service } = buildStart({ questionCount: 10 });
    const result = await service.startAttempt(student, 'p1');
    expect(result).toEqual({ attemptId: 'att1', assetId: 'a1', questionCount: 10, questions: null });
  });
});
