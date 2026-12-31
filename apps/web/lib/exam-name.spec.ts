import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { examName, examPageHas, examTitle, type NamedExam } from './exam-name';

/** The seeded exams, read from the seed itself so a new one is checked too. */
const seed = readFileSync(path.resolve(__dirname, '../../api/prisma/seed.ts'), 'utf8');
const rows = (from: string, to: string) => seed.slice(seed.indexOf(from), seed.indexOf(to, seed.indexOf(from)));
const names = String.raw`nameEn: '([^']+)', nameHi: '([^']+)'`;

const states = new Map([...rows('const OTHER_STATES', '] as const').matchAll(new RegExp(`code: '(\\w+)', ${names}`, 'g'))].map((m) => [m[1]!, { nameEn: m[2]!, nameHi: m[3]! }]));
states.set('BR', { nameEn: 'Bihar', nameHi: 'बिहार' }).set('JH', { nameEn: 'Jharkhand', nameHi: 'झारखंड' });

type Seeded = { exam: NamedExam; state: { nameEn: string; nameHi: string } | null };
const body = (code: string) => ({ code, nameEn: code, nameHi: code });
const seeded: Seeded[] = [
  ...[...seed.matchAll(/upsertExam\('(\w+)', '([^']+)', '([^']+)', (\w+)\.id, (bihar|jharkhand)\.id\)/g)].map((m) => ({
    exam: { code: m[1]!, nameEn: m[2]!, nameHi: m[3]!, examBody: body(m[4]!.toUpperCase()) },
    state: states.get(m[5] === 'bihar' ? 'BR' : 'JH')!,
  })),
  ...[...rows('const CENTRAL_EXAMS', '] as const').matchAll(new RegExp(`code: '(\\w+)', body: '(\\w+)', ${names}`, 'g'))].map((m) => ({
    exam: { code: m[1]!, nameEn: m[3]!, nameHi: m[4]!, examBody: body(m[2]!) },
    state: null,
  })),
  ...[...rows('const STATE_PSC', '] as const').matchAll(new RegExp(`state: '(\\w+)', ${names}`, 'g'))].map((m) => ({
    exam: { code: `${m[1]}_PSC_CCE`, nameEn: m[2]!, nameHi: m[3]!, examBody: body(`${m[1]}_PSC`) },
    state: states.get(m[1]!)!,
  })),
];
const name = (code: string, locale: 'hi' | 'en') => {
  const { exam, state } = seeded.find((s) => s.exam.code === code)!;
  return examName(exam, state, locale);
};

test('the seed still has its 66 exams', () => {
  assert.ok(seeded.length >= 66, `read ${seeded.length} exams from the seed`);
  assert.ok(seeded.every((s) => s.exam.nameEn && s.exam.nameHi && s.state !== undefined));
});

test('no two exams share a page title, and none is only "Clerk" or "Assistant"', () => {
  for (const locale of ['hi', 'en'] as const) {
    const titles = seeded.map((s) => examTitle(examName(s.exam, s.state, locale), locale));
    assert.deepEqual(titles.filter((t, i) => titles.indexOf(t) !== i), []);
    for (const t of titles) assert.doesNotMatch(t, /^(Clerk|Assistant|Group D|क्लर्क|सहायक|ग्रुप डी)( Exam| परीक्षा)?:/);
  }
  // Without the helper, six pairs shared an English title.
  const bare = seeded.map((s) => s.exam.nameEn);
  assert.equal(bare.filter((t, i) => bare.indexOf(t) !== i).length, 6);
});

test('an exam is named the way people search for it', () => {
  const expected: [string, string, string][] = [
    ['RRB_GROUP_D', 'RRB Group D', 'RRB ग्रुप डी'],
    ['IBPS_CLERK', 'IBPS Clerk', 'IBPS क्लर्क'],
    ['SSC_CGL', 'SSC CGL (Combined Graduate Level)', 'SSC सीजीएल (संयुक्त स्नातक स्तरीय)'],
    ['JSSC_CGL', 'JSSC CGL (Combined Graduate Level)', 'JSSC सीजीएल (संयुक्त स्नातक स्तरीय)'],
    ['UPSC_CSE', 'UPSC CSE (Civil Services Examination)', 'UPSC सिविल सेवा परीक्षा'],
    // Never "IBPS PO": that is another exam.
    ['IBPS_RRB_PO', 'IBPS RRB Officer Scale I (PO)', 'IBPS आरआरबी अधिकारी स्केल I (पीओ)'],
    ['UP_PSC_CCE', 'Uttar Pradesh PCS (Combined State/Upper Subordinate Services) Examination', 'उत्तर प्रदेश पीसीएस (संयुक्त राज्य/उच्च अधीनस्थ सेवा) परीक्षा'],
    ['AS_PSC_CCE', 'Assam Combined Competitive Examination (CCE)', 'असम संयुक्त प्रतियोगी परीक्षा'],
  ];
  for (const [code, en, hi] of expected) {
    assert.equal(name(code, 'en'), en);
    assert.equal(name(code, 'hi'), hi);
  }
  // Names that are clear already stay as they are.
  for (const code of ['AGNIVEER_ARMY', 'AFCAT', 'CTET', 'BSEB_STET', 'BPSSC_SI', 'HR_PSC_CCE']) {
    assert.equal(name(code, 'en'), seeded.find((s) => s.exam.code === code)!.exam.nameEn);
    assert.equal(name(code, 'hi'), seeded.find((s) => s.exam.code === code)!.exam.nameHi);
  }
});

test('the title says "Exam" once', () => {
  assert.equal(examTitle('RRB Group D', 'en'), 'RRB Group D Exam: Guides and Practice');
  assert.equal(examTitle('RRB ग्रुप डी', 'hi'), 'RRB ग्रुप डी परीक्षा: गाइड और अभ्यास');
  assert.equal(examTitle('Bihar Police Sub-Inspector Examination', 'en'), 'Bihar Police Sub-Inspector Examination: Guides and Practice');
  assert.equal(examTitle('बिहार पुलिस उप-निरीक्षक परीक्षा', 'hi'), 'बिहार पुलिस उप-निरीक्षक परीक्षा: गाइड और अभ्यास');
});

test('an exam page names courses and a syllabus only when it has them', () => {
  const none = { courses: false, syllabus: false };
  assert.doesNotMatch(examPageHas(none, 'en'), /course|syllabus/i);
  assert.doesNotMatch(examPageHas(none, 'hi'), /कोर्स|सिलेबस/);
  assert.match(examPageHas({ ...none, courses: true }, 'en'), /its courses and/);
  assert.match(examPageHas({ ...none, syllabus: true }, 'hi'), /सिलेबस/);
  assert.match(examPageHas({ courses: true, syllabus: true }, 'en'), /courses, syllabus/);
});
