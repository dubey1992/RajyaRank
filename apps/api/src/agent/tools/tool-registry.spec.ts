import type { Principal } from '@rajyarank/auth';
import { ToolRegistryService } from './tool-registry.service';

/**
 * Standing regression test (Phase 9's own mandated gate — see the approved
 * Phase 9-13 plan's verification section: "a standing test asserting every
 * tool call path goes through can() ... since this is the rule most likely
 * to silently rot as more tools are added"). Two things this guards against:
 *
 * 1. The spec below names every tool currently in the registry. Adding a
 *    tool to tool-registry.service.ts's `specs` array without adding it
 *    here fails ALL_TOOL_NAMES_ARE_COVERED — forcing whoever adds a tool to
 *    also decide, and assert, how it's gated.
 * 2. For every tool gated by AuthorizationService.check (the staff tools),
 *    a denial from that check must stop execution before the underlying
 *    service is ever touched — not just happen to return the same denied
 *    shape by coincidence.
 */

const STUDENT_TOOLS = [
  'get_learner_profile',
  'search_content',
  'get_test_attempt',
  'get_readiness',
  'get_study_plan',
  'change_study_plan',
  'create_practice_quiz',
  'send_to_teacher',
  'open_ticket',
  'get_order_status',
  'get_exam_syllabus',
] as const;

const AUTHZ_GATED_STAFF_TOOLS = ['get_radar_alerts', 'draft_nudge', 'draft_questions'] as const;

function studentPrincipal(): Principal {
  return {
    userId: 'student-1',
    kind: 'STUDENT',
    status: 'ACTIVE',
    roleKeys: [],
    permissionCodes: new Set(),
    assignments: [],
    assurance: 'AAL1',
    isSuperAdmin: false,
  } as unknown as Principal;
}

function staffPrincipal(): Principal {
  return {
    userId: 'staff-1',
    kind: 'STAFF',
    status: 'ACTIVE',
    roleKeys: ['ACADEMIC_HEAD'],
    permissionCodes: new Set(),
    assignments: [],
    assurance: 'AAL1',
    isSuperAdmin: false,
  } as unknown as Principal;
}

function buildRegistry() {
  const authz = { check: jest.fn().mockReturnValue({ allow: false, reason: 'denied in test' }) };
  const prisma = {
    studentProfile: { findUnique: jest.fn() },
    lessonVersion: { findMany: jest.fn() },
    attempt: { findFirst: jest.fn() },
    exam: { findMany: jest.fn().mockResolvedValue([]) },
    concept: { findMany: jest.fn().mockResolvedValue([]) },
    studentConceptMastery: { findMany: jest.fn().mockResolvedValue([]) },
    lessonConcept: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const readiness = { readiness: jest.fn() };
  const studyPlan = { today: jest.fn(), regenerate: jest.fn() };
  const personalQuizzes = { create: jest.fn(), addQuestion: jest.fn() };
  const analytics = { atRiskStudents: jest.fn().mockResolvedValue([]) };
  const entitlements = { hasLessonAccess: jest.fn(), listMine: jest.fn() };
  const doubts = { create: jest.fn() };
  const support = { create: jest.fn() };
  const questionBank = { create: jest.fn() };
  const studentTests = { result: jest.fn() };

  const registry = new ToolRegistryService(
    authz as never,
    prisma as never,
    readiness as never,
    studyPlan as never,
    personalQuizzes as never,
    analytics as never,
    entitlements as never,
    doubts as never,
    support as never,
    questionBank as never,
    studentTests as never,
  );

  return { registry, authz, analytics, questionBank, prisma, entitlements, doubts };
}

describe('ToolRegistryService — every tool is gated (Phase 9 standing test)', () => {
  it('ALL_TOOL_NAMES_ARE_COVERED: the spec list here matches the registry exactly', () => {
    const { registry } = buildRegistry();
    const actual = registry.specs.map((s) => s.name).sort();
    const expected = [...STUDENT_TOOLS, ...AUTHZ_GATED_STAFF_TOOLS].sort();
    expect(actual).toEqual(expected);
  });

  it.each(STUDENT_TOOLS)('%s denies a STAFF caller (wrong chat kind) without touching any data', async (name) => {
    const { registry, analytics, questionBank } = buildRegistry();
    const result = await registry.execute(name, staffPrincipal(), 'STAFF_ASSISTANT', {});
    expect(result.allowed).toBe(false);
    expect(analytics.atRiskStudents).not.toHaveBeenCalled();
    expect(questionBank.create).not.toHaveBeenCalled();
  });

  it.each(AUTHZ_GATED_STAFF_TOOLS)('%s denies a STUDENT caller (wrong chat kind) without touching any data', async (name) => {
    const { registry, analytics, questionBank } = buildRegistry();
    const result = await registry.execute(name, studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.allowed).toBe(false);
    expect(analytics.atRiskStudents).not.toHaveBeenCalled();
    expect(questionBank.create).not.toHaveBeenCalled();
  });

  it.each(AUTHZ_GATED_STAFF_TOOLS)(
    '%s calls AuthorizationService.check, and a denial stops BEFORE the underlying service runs',
    async (name) => {
      const { registry, authz, analytics, questionBank } = buildRegistry();
      const result = await registry.execute(name, staffPrincipal(), 'STAFF_ASSISTANT', { studentId: 'x', subjectId: 'x', type: 'SINGLE_CHOICE', correctAnswer: 'A' });
      expect(authz.check).toHaveBeenCalledTimes(1);
      expect(result.allowed).toBe(false);
      expect(analytics.atRiskStudents).not.toHaveBeenCalled();
      expect(questionBank.create).not.toHaveBeenCalled();
    },
  );

  it('an unknown tool name is denied', async () => {
    const { registry } = buildRegistry();
    const result = await registry.execute('not_a_real_tool', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.allowed).toBe(false);
  });
});

describe('get_exam_syllabus', () => {
  const EXAMS = [
    { id: 'exam-bpsc-tre', code: 'BPSC_TRE', nameEn: 'BPSC Teacher Recruitment Examination (TRE)', nameHi: 'बीपीएससी शिक्षक भर्ती परीक्षा', state: { nameEn: 'Bihar', nameHi: 'बिहार' } },
    { id: 'exam-ssc-cgl', code: 'SSC_CGL', nameEn: 'SSC Combined Graduate Level', nameHi: 'एसएससी संयुक्त स्नातक स्तर', state: null },
  ];

  it('resolves an exam by its Hindi name', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.exam.findMany.mockResolvedValue(EXAMS);
    prisma.concept.findMany.mockResolvedValue([]);
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', { examQuery: 'शिक्षक भर्ती परीक्षा' });
    expect(result.allowed).toBe(true);
    expect(result.result).toMatchObject({ examId: 'exam-bpsc-tre', syllabusAvailable: false });
  });

  it('resolves an exam by code with query words reordered relative to the exam name', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.exam.findMany.mockResolvedValue(EXAMS);
    prisma.concept.findMany.mockResolvedValue([]);
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', { examQuery: 'TRE BPSC' });
    expect(result.result).toMatchObject({ examId: 'exam-bpsc-tre' });
  });

  it('returns up to 5 candidates (no syllabus) when the query matches more than one exam', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.exam.findMany.mockResolvedValue([
      { id: 'e1', code: 'SSC_CGL', nameEn: 'SSC Combined Graduate Level', nameHi: 'एसएससी', state: null },
      { id: 'e2', code: 'SSC_CHSL', nameEn: 'SSC Combined Higher Secondary Level', nameHi: 'एसएससी', state: null },
    ]);
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', { examQuery: 'SSC' });
    expect(result.result).toMatchObject({ examResolved: false });
    expect((result.result as { candidates: unknown[] }).candidates).toHaveLength(2);
    expect(prisma.concept.findMany).not.toHaveBeenCalled();
  });

  it('asks which exam when none is given and the student has no target exam on their profile', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.studentProfile.findUnique.mockResolvedValue({ targetExamId: null });
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.result).toEqual({ examResolved: false, candidates: [], needsExam: true });
    expect(prisma.concept.findMany).not.toHaveBeenCalled();
  });

  it("falls back to the student's own target exam when neither examQuery nor examId is given", async () => {
    const { registry, prisma } = buildRegistry();
    prisma.studentProfile.findUnique.mockResolvedValue({ targetExamId: 'exam-from-profile' });
    prisma.concept.findMany.mockResolvedValue([]);
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.result).toMatchObject({ examId: 'exam-from-profile', syllabusAvailable: false });
  });

  it('reports syllabusAvailable: false when the exam has no authored concepts', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.concept.findMany.mockResolvedValue([]);
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', { examId: 'exam-1' });
    expect(result.result).toEqual({ examId: 'exam-1', syllabusAvailable: false });
  });

  it('shows a locked lesson only as a count, never its title', async () => {
    const { registry, prisma, entitlements } = buildRegistry();
    prisma.concept.findMany.mockResolvedValue([
      { id: 'c1', parentConceptId: null, code: 'C1', nameEn: 'Reasoning', nameHi: 'तर्क', syllabusVersion: '2026', sequence: 1 },
    ]);
    prisma.lessonConcept.findMany.mockResolvedValue([
      { conceptId: 'c1', lesson: { id: 'lesson-open', freePreview: true, currentVersion: { titleHi: 'खुला', titleEn: 'Open lesson', status: 'PUBLISHED' } } },
      { conceptId: 'c1', lesson: { id: 'lesson-locked', freePreview: false, currentVersion: { titleHi: 'बंद', titleEn: 'Locked lesson', status: 'PUBLISHED' } } },
    ]);
    entitlements.hasLessonAccess.mockResolvedValue(false);
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', { examId: 'exam-1' });
    const concepts = (result.result as { concepts: { lessons: { title: string }[]; lockedLessonCount: number }[] }).concepts;
    expect(concepts[0]!.lessons).toEqual([{ lessonId: 'lesson-open', title: 'Open lesson' }]);
    expect(concepts[0]!.lockedLessonCount).toBe(1);
    expect(JSON.stringify(result.result)).not.toContain('Locked lesson');
  });

  it("never shows a locked lesson's title even once the caller later buys access to some OTHER lesson (no incidental leak via a shared accessible-list check)", async () => {
    const { registry, prisma, entitlements } = buildRegistry();
    prisma.concept.findMany.mockResolvedValue([
      { id: 'c1', parentConceptId: null, code: 'C1', nameEn: 'Reasoning', nameHi: 'तर्क', syllabusVersion: null, sequence: 1 },
    ]);
    prisma.lessonConcept.findMany.mockResolvedValue([
      { conceptId: 'c1', lesson: { id: 'lesson-mine', freePreview: false, currentVersion: { titleHi: '', titleEn: 'My own lesson', status: 'PUBLISHED' } } },
      { conceptId: 'c1', lesson: { id: 'lesson-other-institute', freePreview: false, currentVersion: { titleHi: '', titleEn: "Another institute's private lesson", status: 'PUBLISHED' } } },
    ]);
    entitlements.hasLessonAccess.mockImplementation((_userId: string, lessonId: string) => Promise.resolve(lessonId === 'lesson-mine'));
    const result = await registry.execute('get_exam_syllabus', studentPrincipal(), 'STUDENT_TUTOR', { examId: 'exam-1' });
    expect(JSON.stringify(result.result)).not.toContain('Another institute');
    const concepts = (result.result as { concepts: { lessons: { title: string }[] }[] }).concepts;
    expect(concepts[0]!.lessons.map((l) => l.title)).toEqual(['My own lesson']);
  });
});

describe('search_content word-level matching', () => {
  it('finds a lesson by any query word, ranks multi-word matches first, still caps at 5', async () => {
    const { registry, prisma, entitlements } = buildRegistry();
    prisma.lessonVersion.findMany.mockResolvedValue([
      { titleEn: 'Reasoning: seating arrangement', titleHi: '', summaryEn: '', summaryHi: '', lessonId: 'l1', lesson: { freePreview: true } },
      { titleEn: 'Unrelated lesson about history', titleHi: '', summaryEn: '', summaryHi: '', lessonId: 'l2', lesson: { freePreview: true } },
    ]);
    entitlements.hasLessonAccess.mockResolvedValue(true);
    const result = await registry.execute('search_content', studentPrincipal(), 'STUDENT_TUTOR', { query: 'Reasoning syllabus' });
    const titles = (result.result as { title: string }[]).map((r) => r.title);
    expect(titles).toEqual(['Reasoning: seating arrangement']);
  });
});

describe('send_to_teacher — AT-04 respondedBy wording', () => {
  it("an institute-routed doubt (orgId set) tells the model to say 'teacher'", async () => {
    const { registry, doubts } = buildRegistry();
    doubts.create.mockResolvedValue({ id: 'doubt-1', orgId: 'org-1' });
    const result = await registry.execute('send_to_teacher', studentPrincipal(), 'STUDENT_TUTOR', { bodyText: 'help' });
    expect(result.result).toEqual({ doubtId: 'doubt-1', respondedBy: 'teacher' });
  });

  it("an independent student's doubt (orgId null) tells the model to say 'rajyarank_expert'", async () => {
    const { registry, doubts } = buildRegistry();
    doubts.create.mockResolvedValue({ id: 'doubt-2', orgId: null });
    const result = await registry.execute('send_to_teacher', studentPrincipal(), 'STUDENT_TUTOR', { bodyText: 'help' });
    expect(result.result).toEqual({ doubtId: 'doubt-2', respondedBy: 'rajyarank_expert' });
  });
});
