import { examKey, examKeys } from './exam-match';

describe('examKey', () => {
  it.each([
    ['SBI PO', 'sbi  po'],
    ['SBI PO', 'PO, SBI'],
    ['SBI PO', 'SBI PO Exam 2027'],
    ['BPSC', 'BPSC परीक्षा'],
    ['SSC CGL', 'SSC-CGL Syllabus'],
  ])('%s is the same exam as %s', (a, b) => expect(examKey(a)).toBe(examKey(b)));

  it.each([
    ['SBI PO', 'SBI Clerk'],
    ['SSC', 'SSC CGL'],
    ['SSC CGL', 'SSC CHSL'],
    ['Railway Group C', 'Railway Group D'],
  ])('%s is not %s', (a, b) => expect(examKey(a)).not.toBe(examKey(b)));

  it('has nothing left of a name with no exam in it', () => expect(examKey('Exam 2027')).toBe(''));
});

describe('examKeys', () => {
  const po = (body: string) => ({ code: `${body}_PO`, nameHi: 'पीओ', nameEn: 'Probationary Officer (PO)', examBody: { code: body, nameHi: body, nameEn: body } });
  it('tells two bodies’ exams with one name apart', () => {
    expect(examKeys(po('SBI'))).toContain(examKey('SBI PO'));
    expect(examKeys(po('SBI'))).toContain(examKey('SBI Probationary Officer (PO)'));
    expect(examKeys(po('IBPS'))).not.toContain(examKey('SBI PO'));
    expect(examKeys(po('SBI'))).not.toContain(examKey('Probationary Officer (PO)'));
  });
});
