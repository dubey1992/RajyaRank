import { ConceptsService } from './concepts.service';

/**
 * AT-01 — the two reader methods behind the public syllabus page and the
 * admin "syllabus coverage" screen. Both are plain reads with no permission
 * check in the service itself (that's the controller's job, same convention
 * as every other service in this codebase).
 */

function buildService() {
  const prisma = {
    concept: { findMany: jest.fn(), groupBy: jest.fn() },
    lessonConcept: { findMany: jest.fn() },
    exam: { findUnique: jest.fn(), findMany: jest.fn() },
    syllabusLibrary: { findMany: jest.fn() },
  };
  const audit = { record: jest.fn() };
  const service = new ConceptsService(prisma as never, audit as never);
  return { service, prisma };
}

describe('ConceptsService.publicSyllabus', () => {
  it('reports syllabusAvailable: false for an exam with no concepts', async () => {
    const { service, prisma } = buildService();
    prisma.concept.findMany.mockResolvedValue([]);
    const result = await service.publicSyllabus('exam-1');
    expect(result).toEqual({ examId: 'exam-1', syllabusAvailable: false, latestSyllabusVersion: null, lastUpdatedAt: null, totalConcepts: 0, concepts: [] });
    expect(prisma.lessonConcept.findMany).not.toHaveBeenCalled();
  });

  it('builds a 2-level tree, lists only published lessons, and reports the latest syllabusVersion', async () => {
    const { service, prisma } = buildService();
    prisma.concept.findMany.mockResolvedValue([
      { id: 'root-1', parentConceptId: null, code: 'R1', nameHi: 'रीजनिंग', nameEn: 'Reasoning', syllabusVersion: '2025', updatedAt: new Date('2026-01-01T00:00:00Z') },
      { id: 'child-1', parentConceptId: 'root-1', code: 'C1', nameHi: 'सीटिंग अरेंजमेंट', nameEn: 'Seating arrangement', syllabusVersion: '2026', updatedAt: new Date('2026-06-01T00:00:00Z') },
    ]);
    prisma.lessonConcept.findMany.mockResolvedValue([
      { conceptId: 'child-1', lesson: { id: 'lesson-published', currentVersion: { titleHi: 'पब्लिश्ड', titleEn: 'Published lesson', status: 'PUBLISHED' } } },
      { conceptId: 'child-1', lesson: { id: 'lesson-draft', currentVersion: { titleHi: 'ड्राफ्ट', titleEn: 'Draft lesson', status: 'DRAFT' } } },
    ]);
    const result = await service.publicSyllabus('exam-1');
    expect(result.syllabusAvailable).toBe(true);
    expect(result.latestSyllabusVersion).toBe('2026');
    expect(result.lastUpdatedAt).toBe('2026-06-01T00:00:00.000Z');
    expect(result.totalConcepts).toBe(2);
    expect(result.concepts).toEqual([
      {
        id: 'root-1',
        code: 'R1',
        nameHi: 'रीजनिंग',
        nameEn: 'Reasoning',
        syllabusVersion: '2025',
        lessons: [],
        children: [
          {
            id: 'child-1',
            code: 'C1',
            nameHi: 'सीटिंग अरेंजमेंट',
            nameEn: 'Seating arrangement',
            syllabusVersion: '2026',
            lessons: [{ lessonId: 'lesson-published', titleHi: 'पब्लिश्ड', titleEn: 'Published lesson' }],
            children: [],
          },
        ],
      },
    ]);
  });
});

describe('ConceptsService.checkedAiDraftFor (OL-12 follow-up)', () => {
  it('returns null when the exam itself is unknown', async () => {
    const { service, prisma } = buildService();
    prisma.exam.findUnique.mockResolvedValue(null);
    expect(await service.checkedAiDraftFor('nope')).toBeNull();
    expect(prisma.syllabusLibrary.findMany).not.toHaveBeenCalled();
  });

  it('returns null when nothing was ever kept for this exam', async () => {
    const { service, prisma } = buildService();
    prisma.exam.findUnique.mockResolvedValue({ code: 'SBI_PO', nameHi: 'एसबीआई पीओ', nameEn: 'SBI PO' });
    prisma.syllabusLibrary.findMany.mockResolvedValue([]);
    expect(await service.checkedAiDraftFor('exam-1')).toBeNull();
  });

  it('matches a checked draft by the exam’s English name', async () => {
    const { service, prisma } = buildService();
    prisma.exam.findUnique.mockResolvedValue({ code: 'SBI_PO', nameHi: 'एसबीआई पीओ', nameEn: 'SBI PO' });
    const en = {
      key: 'po sbi|en', title: 'SBI PO', locale: 'en', source: 'OFFICIAL', sourceTitle: 'Official notice', sourceUrl: 'https://sbi.co.in/notice',
      builtAt: new Date('2027-01-01T00:00:00.000Z'), checkedAt: new Date('2027-01-05T00:00:00.000Z'),
      topics: [{ subject: 'Reasoning', chapter: null, name: 'Puzzles', minutes: 60 }],
    };
    prisma.syllabusLibrary.findMany.mockResolvedValue([en]);
    const result = await service.checkedAiDraftFor('exam-1');
    expect(result).toEqual({
      title: 'SBI PO', locale: 'en', source: 'OFFICIAL', sourceTitle: 'Official notice', sourceUrl: 'https://sbi.co.in/notice',
      builtAt: '2027-01-01T00:00:00.000Z', checkedAt: '2027-01-05T00:00:00.000Z',
      topics: en.topics,
    });
    expect(prisma.syllabusLibrary.findMany.mock.calls[0]![0].where.key.in).toEqual(expect.arrayContaining(['po sbi|en', 'po sbi|hi']));
  });

  it('prefers the draft in the page’s own language, then falls back to the other one', async () => {
    const { service, prisma } = buildService();
    prisma.exam.findUnique.mockResolvedValue({ code: 'SBI_PO', nameHi: 'एसबीआई पीओ', nameEn: 'SBI PO' });
    const draft = (locale: string) => ({
      key: `po sbi|${locale}`, title: locale, locale, source: 'OFFICIAL', sourceTitle: null, sourceUrl: null,
      builtAt: new Date('2027-01-01T00:00:00.000Z'), checkedAt: new Date('2027-01-05T00:00:00.000Z'), topics: [],
    });
    prisma.syllabusLibrary.findMany.mockResolvedValue([draft('en'), draft('hi')]);
    expect(await service.checkedAiDraftFor('exam-1', 'hi')).toMatchObject({ locale: 'hi' });
    expect(await service.checkedAiDraftFor('exam-1', 'en')).toMatchObject({ locale: 'en' });
    expect(await service.checkedAiDraftFor('exam-1')).toMatchObject({ locale: 'en' });
    prisma.syllabusLibrary.findMany.mockResolvedValue([draft('en')]);
    expect(await service.checkedAiDraftFor('exam-1', 'hi')).toMatchObject({ locale: 'en' });
    prisma.syllabusLibrary.findMany.mockResolvedValue([draft('hi')]);
    expect(await service.checkedAiDraftFor('exam-1', 'en')).toMatchObject({ locale: 'hi' });
  });

  it('shows an AI-written row (shared_ai_syllabus) as source AI, with no page to cite', async () => {
    const { service, prisma } = buildService();
    prisma.exam.findUnique.mockResolvedValue({ code: 'NDA', nameHi: 'एनडीए', nameEn: 'NDA' });
    const ai = {
      key: 'nda|en', title: 'NDA', locale: 'en', source: 'AI', sourceTitle: null, sourceUrl: null,
      builtAt: new Date('2027-02-01T00:00:00.000Z'), checkedAt: new Date('2027-02-02T00:00:00.000Z'),
      topics: [{ subject: 'GK', chapter: null, name: 'Current affairs', minutes: 40 }],
    };
    prisma.syllabusLibrary.findMany.mockResolvedValue([ai]);
    const result = await service.checkedAiDraftFor('exam-2');
    expect(result).toMatchObject({ source: 'AI', sourceTitle: null, sourceUrl: null });
  });
});

describe('ConceptsService.syllabusExams (OL-12 follow-up)', () => {
  it('without includeCheckedDrafts, returns only exams with concepts of their own', async () => {
    const { service, prisma } = buildService();
    prisma.concept.groupBy.mockResolvedValue([{ examId: 'e1', _max: { updatedAt: new Date('2027-01-01T00:00:00.000Z') }, _count: { _all: 12 } }]);
    const result = await service.syllabusExams();
    expect(result).toEqual([{ id: 'e1', updatedAt: '2027-01-01T00:00:00.000Z', topics: { hi: 12, en: 12 } }]);
    expect(prisma.syllabusLibrary.findMany).not.toHaveBeenCalled();
  });

  it('with includeCheckedDrafts, also lists exams with no concepts but a checked draft', async () => {
    const { service, prisma } = buildService();
    prisma.concept.groupBy.mockResolvedValue([]);
    prisma.syllabusLibrary.findMany.mockResolvedValue([{ key: 'po sbi|en', locale: 'en', topics: [{}, {}, {}], checkedAt: new Date('2027-02-02T00:00:00.000Z') }]);
    prisma.exam.findMany.mockResolvedValue([{ id: 'e2', code: 'SBI_PO', nameHi: 'एसबीआई पीओ', nameEn: 'SBI PO' }]);
    const result = await service.syllabusExams(true);
    // The Hindi page shows the English draft, so it has no topics in Hindi.
    expect(result).toEqual([{ id: 'e2', updatedAt: '2027-02-02T00:00:00.000Z', topics: { hi: 0, en: 3 } }]);
  });

  it('counts each language from its own draft, and dates the exam by the newer one', async () => {
    const { service, prisma } = buildService();
    prisma.concept.groupBy.mockResolvedValue([]);
    prisma.syllabusLibrary.findMany.mockResolvedValue([
      { key: 'po sbi|en', locale: 'en', topics: [{}, {}, {}], checkedAt: new Date('2027-02-02T00:00:00.000Z') },
      { key: 'po sbi|hi', locale: 'hi', topics: [{}, {}], checkedAt: new Date('2027-02-05T00:00:00.000Z') },
    ]);
    prisma.exam.findMany.mockResolvedValue([{ id: 'e2', code: 'SBI_PO', nameHi: 'एसबीआई पीओ', nameEn: 'SBI PO' }]);
    expect(await service.syllabusExams(true)).toEqual([{ id: 'e2', updatedAt: '2027-02-05T00:00:00.000Z', topics: { hi: 2, en: 3 } }]);
  });

  it('with includeCheckedDrafts but nothing checked, skips the exam lookup entirely', async () => {
    const { service, prisma } = buildService();
    prisma.concept.groupBy.mockResolvedValue([]);
    prisma.syllabusLibrary.findMany.mockResolvedValue([]);
    const result = await service.syllabusExams(true);
    expect(result).toEqual([]);
    expect(prisma.exam.findMany).not.toHaveBeenCalled();
  });
});

describe('ConceptsService.coverageByExam', () => {
  it('counts concepts with zero linked lessons per exam, worst-covered first', async () => {
    const { service, prisma } = buildService();
    prisma.concept.findMany.mockResolvedValue([
      { id: 'c1', examId: 'exam-a', exam: { nameHi: 'परीक्षा ए', nameEn: 'Exam A' }, _count: { lessons: 0 } },
      { id: 'c2', examId: 'exam-a', exam: { nameHi: 'परीक्षा ए', nameEn: 'Exam A' }, _count: { lessons: 2 } },
      { id: 'c3', examId: 'exam-b', exam: { nameHi: 'परीक्षा बी', nameEn: 'Exam B' }, _count: { lessons: 0 } },
      { id: 'c4', examId: 'exam-b', exam: { nameHi: 'परीक्षा बी', nameEn: 'Exam B' }, _count: { lessons: 0 } },
    ]);
    const result = await service.coverageByExam({ kind: 'STAFF', isSuperAdmin: true } as never);
    expect(result).toEqual([
      { examId: 'exam-b', nameHi: 'परीक्षा बी', nameEn: 'Exam B', conceptCount: 2, conceptsWithNoLessonCount: 2 },
      { examId: 'exam-a', nameHi: 'परीक्षा ए', nameEn: 'Exam A', conceptCount: 2, conceptsWithNoLessonCount: 1 },
    ]);
  });
});
