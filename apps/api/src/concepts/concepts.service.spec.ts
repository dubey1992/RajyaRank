import { ConceptsService } from './concepts.service';

/**
 * AT-01 — the two reader methods behind the public syllabus page and the
 * admin "syllabus coverage" screen. Both are plain reads with no permission
 * check in the service itself (that's the controller's job, same convention
 * as every other service in this codebase).
 */

function buildService() {
  const prisma = {
    concept: { findMany: jest.fn() },
    lessonConcept: { findMany: jest.fn() },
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
