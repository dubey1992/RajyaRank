import type { Principal } from '@rajyarank/auth';
import { StudentPapersService } from './student-papers.service';

const student = { userId: 's1', kind: 'STUDENT', orgId: null } as unknown as Principal;

function build(opts: { paper?: Record<string, unknown>; paperReadingOn?: boolean; checkResults?: { ok: boolean; checked: boolean }[] } = {}) {
  const paper = { id: 'p1', answerKey: null, questions: null, ...opts.paper };
  const update = jest.fn(async (args: { data: Record<string, unknown> }) => ({ id: 'att1', paperId: 'p1', submittedAt: new Date('2026-01-01'), ...args.data }));
  const prisma = {
    studentPaperAttempt: {
      findFirst: jest.fn(async () => ({ id: 'att1', paperId: 'p1', studentId: 's1', submittedAt: null })),
      update,
    },
    studentPaper: { findUniqueOrThrow: jest.fn(async () => paper) },
  };
  const features = { isOn: jest.fn(async () => opts.paperReadingOn ?? true) };
  const answerCheck = { checkQuestions: jest.fn(async () => opts.checkResults ?? [{ ok: true, checked: true }]) };
  const service = new StudentPapersService(prisma as never, {} as never, {} as never, features as never, answerCheck as never);
  return { service, prisma, features, answerCheck, update };
}

const QUESTIONS = [{ number: '1', text: 'What is 2+2?' }, { number: '2', text: 'What is 3+3?' }];

describe('submitAttempt — AU-05 AI marking fallback', () => {
  it('with no answer key, marks every question and scores when all are checked', async () => {
    const { service, answerCheck, update } = build({ paper: { questions: QUESTIONS }, checkResults: [{ ok: true, checked: true }, { ok: false, checked: true }] });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(answerCheck.checkQuestions).toHaveBeenCalledWith(
      [{ text: 'What is 2+2?', correctAnswer: '4' }, { text: 'What is 3+3?', correctAnswer: '7' }],
      student,
    );
    expect(result).toMatchObject({ score: 1, maxScore: 2, aiMarked: true, markNotes: [{ number: '1', ok: true }, { number: '2', ok: false }] });
    expect(update.mock.calls[0]![0].data).toMatchObject({ score: 1, maxScore: 2, markedByAi: true });
  });

  it('stays unscored, not partially scored, when even one question could not be checked', async () => {
    const { service, answerCheck } = build({ paper: { questions: QUESTIONS }, checkResults: [{ ok: true, checked: true }, { ok: true, checked: false }] });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(answerCheck.checkQuestions).toHaveBeenCalled();
    expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false, markNotes: undefined });
  });

  it('never AI-marks with the switch off, even though questions were extracted', async () => {
    const { service, answerCheck } = build({ paper: { questions: QUESTIONS }, paperReadingOn: false });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4', '2': '7' } });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false });
  });

  it('a real answer key takes priority over AI marking, even if questions are also stored', async () => {
    const { service, answerCheck } = build({ paper: { answerKey: { '1': 'A', '2': 'B' }, questions: QUESTIONS } });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': 'A', '2': 'C' } });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: 1, maxScore: 2, aiMarked: false, markNotes: undefined });
  });

  it('no key and no extracted questions stays unscored, exactly as before this feature', async () => {
    const { service, answerCheck } = build({ paper: {} });
    const result = await service.submitAttempt(student, 'att1', { answers: { '1': '4' } });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(result).toMatchObject({ score: null, maxScore: null, aiMarked: false });
  });
});
