import type { Principal } from '@rajyarank/auth';
import type { FeatureKey } from '@rajyarank/contracts';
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
  'get_exam_notices',
  'check_eligibility',
  'save_eligibility_profile_field',
  'get_my_batch',
  'get_due_retests',
  'draft_syllabus',
  'set_goal',
  'build_study_plan',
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

function buildRegistry(paused: readonly FeatureKey[] = []) {
  const authz = { check: jest.fn().mockReturnValue({ allow: false, reason: 'denied in test' }) };
  const prisma = {
    studentProfile: { findUnique: jest.fn() },
    lessonVersion: { findMany: jest.fn() },
    attempt: { findFirst: jest.fn() },
    exam: { findMany: jest.fn().mockResolvedValue([]) },
    concept: { findMany: jest.fn().mockResolvedValue([]) },
    studentConceptMastery: { findMany: jest.fn().mockResolvedValue([]) },
    lessonConcept: { findMany: jest.fn().mockResolvedValue([]) },
    officialNotice: { findMany: jest.fn().mockResolvedValue([]) },
    batchMembership: { findMany: jest.fn().mockResolvedValue([]) },
    batch: { findMany: jest.fn().mockResolvedValue([]) },
    batchSession: { findMany: jest.fn().mockResolvedValue([]) },
    attendanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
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
  const studentService = { checkNoticeEligibility: jest.fn(), updateGoals: jest.fn() };
  const attendance = { myClassNotes: jest.fn().mockResolvedValue([]) };
  const mistakeRetests = { dueForStudent: jest.fn().mockResolvedValue([]), advanceDue: jest.fn() };

  const drafts = { start: jest.fn().mockResolvedValue({ id: 'draft-1', title: 'SBI PO', status: 'BUILDING', source: null, topics: [] }) };
  // Default: keeps every question, same as the real service fails open with
  // (shorter than the question list -> every index reads as "not false").
  const answerCheck = { checkQuestions: jest.fn().mockResolvedValue([]) };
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
    studentService as never,
    attendance as never,
    mistakeRetests as never,
    { isOn: jest.fn(async (key: FeatureKey) => !paused.includes(key)), assertOn: jest.fn(), pausedFor: jest.fn().mockResolvedValue([]) } as never,
    drafts as never,
    answerCheck as never,
  );

  return { drafts, registry, authz, analytics, questionBank, prisma, entitlements, doubts, studentService, attendance, personalQuizzes, mistakeRetests, answerCheck };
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

describe('tools that belong to a feature switch', () => {
  it.each([
    ['check_eligibility', 'tutor_eligibility', 'STUDENT_TUTOR'],
    ['save_eligibility_profile_field', 'tutor_eligibility', 'STUDENT_TUTOR'],
    ['draft_questions', 'ai_question_drafts', 'STAFF_ASSISTANT'],
  ] as const)('%s is neither offered nor run while %s is paused', async (tool, feature, kind) => {
    const { registry, authz, questionBank, studentService } = buildRegistry([feature]);
    const names = (paused: FeatureKey[]) => registry.specsFor(kind, paused).map((s) => s.name);
    expect(names([])).toContain(tool);
    expect(names([feature])).not.toContain(tool);

    const caller = kind === 'STUDENT_TUTOR' ? studentPrincipal() : staffPrincipal();
    const result = await registry.execute(tool, caller, kind, {});
    expect(result).toEqual({ allowed: false, denyReason: 'This feature is paused.' });
    expect(authz.check).not.toHaveBeenCalled();
    expect(questionBank.create).not.toHaveBeenCalled();
    expect(studentService.checkNoticeEligibility).not.toHaveBeenCalled();
    expect(studentService.updateGoals).not.toHaveBeenCalled();
  });

  it('pausing one feature leaves every other tool on offer', () => {
    const { registry } = buildRegistry();
    const all = registry.specsFor('STUDENT_TUTOR').length;
    expect(registry.specsFor('STUDENT_TUTOR', ['tutor_eligibility'])).toHaveLength(all - 2);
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

describe('get_exam_notices — AT-05', () => {
  it('a notice field the model could cite (a real deadline date and the official link) comes through verbatim', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.officialNotice.findMany.mockResolvedValue([
      {
        id: 'notice-1',
        noticeNumber: 'BPSC/2026/14',
        titleHi: '',
        titleEn: 'BPSC TRE Notification',
        bodyHi: '',
        bodyEn: 'Applications open with 5000 vacancies.',
        proposedApplicationDeadline: new Date('2027-01-15T00:00:00.000Z'),
        proposedExamDate: null,
        minAge: 21,
        maxAge: 37,
        eligibleQualifications: ['GRADUATE'],
        eligibleCategories: [],
        sourceUrl: 'https://example.gov.in/notice.pdf',
        publishedAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    ]);
    const result = await registry.execute('get_exam_notices', studentPrincipal(), 'STUDENT_TUTOR', { examId: 'exam-1' });
    const notice = (result.result as { notices: Record<string, unknown>[] }).notices[0]!;
    expect(notice.applicationDeadline).toBe('2027-01-15T00:00:00.000Z');
    expect(notice.sourceUrl).toBe('https://example.gov.in/notice.pdf');
    expect(notice.checkedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it("a fact the notice doesn't mention stays null — never fabricated — so the model can say 'not in the notice'", async () => {
    const { registry, prisma } = buildRegistry();
    prisma.officialNotice.findMany.mockResolvedValue([
      {
        id: 'notice-2',
        noticeNumber: 'JSSC/2026/02',
        titleHi: '',
        titleEn: 'JSSC CGL Notification',
        bodyHi: '',
        bodyEn: 'Notification released.',
        proposedApplicationDeadline: null,
        proposedExamDate: null,
        minAge: null,
        maxAge: null,
        eligibleQualifications: [],
        eligibleCategories: [],
        sourceUrl: null,
        publishedAt: null,
      },
    ]);
    const result = await registry.execute('get_exam_notices', studentPrincipal(), 'STUDENT_TUTOR', { examId: 'exam-2' });
    const notice = (result.result as { notices: Record<string, unknown>[] }).notices[0]!;
    expect(notice.applicationDeadline).toBeNull();
    expect(notice.minAge).toBeNull();
    expect(notice.sourceUrl).toBeNull();
  });

  it('falls back to the student\'s own target exam when neither examQuery nor examId is given', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.studentProfile.findUnique.mockResolvedValue({ targetExamId: 'exam-mine' });
    prisma.officialNotice.findMany.mockResolvedValue([]);
    const result = await registry.execute('get_exam_notices', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect((result.result as { examId: string }).examId).toBe('exam-mine');
  });

  it('no target exam and nothing given: needsExam, no notices fabricated', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.studentProfile.findUnique.mockResolvedValue({ targetExamId: null });
    const result = await registry.execute('get_exam_notices', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.result).toEqual({ examResolved: false, candidates: [], needsExam: true });
  });
});

describe('check_eligibility — AT-05', () => {
  it("passes through the matcher's verdict untouched, and never accepts a studentId in its input (can't target anyone else)", async () => {
    const { registry, studentService } = buildRegistry();
    const verdict = {
      overall: 'ELIGIBLE',
      age: { verdict: 'MATCH', minAge: 21, maxAge: 37, studentAge: 25 },
      qualification: { verdict: 'MATCH', eligible: ['GRADUATE'], studentQualification: 'GRADUATE' },
      category: { verdict: 'NOT_APPLICABLE', eligible: [], studentCategory: null },
    };
    studentService.checkNoticeEligibility.mockResolvedValue(verdict);
    const principal = studentPrincipal();
    const result = await registry.execute('check_eligibility', principal, 'STUDENT_TUTOR', { noticeId: 'notice-1' });
    expect(result.result).toEqual(verdict);
    expect(studentService.checkNoticeEligibility).toHaveBeenCalledWith(principal, 'notice-1');
    const spec = registry.specs.find((s) => s.name === 'check_eligibility')!;
    expect(JSON.stringify(spec.inputSchema)).not.toContain('studentId');
  });

  it('a not-eligible verdict (age mismatch) passes through just as plainly', async () => {
    const { registry, studentService } = buildRegistry();
    const verdict = {
      overall: 'NOT_ELIGIBLE',
      age: { verdict: 'MISMATCH', minAge: 21, maxAge: 37, studentAge: 19 },
      qualification: { verdict: 'MATCH', eligible: ['GRADUATE'], studentQualification: 'GRADUATE' },
      category: { verdict: 'NOT_APPLICABLE', eligible: [], studentCategory: null },
    };
    studentService.checkNoticeEligibility.mockResolvedValue(verdict);
    const result = await registry.execute('check_eligibility', studentPrincipal(), 'STUDENT_TUTOR', { noticeId: 'notice-1' });
    expect((result.result as { overall: string }).overall).toBe('NOT_ELIGIBLE');
  });

  it('a missing noticeId is denied before the matcher is ever called', async () => {
    const { registry, studentService } = buildRegistry();
    const result = await registry.execute('check_eligibility', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.allowed).toBe(false);
    expect(studentService.checkNoticeEligibility).not.toHaveBeenCalled();
  });
});

describe('save_eligibility_profile_field — AT-05', () => {
  it('an invalid qualification value is dropped rather than passed through to the profile', async () => {
    const { registry, studentService } = buildRegistry();
    studentService.updateGoals.mockResolvedValue({ qualification: null, category: 'OBC' });
    const principal = studentPrincipal();
    await registry.execute('save_eligibility_profile_field', principal, 'STUDENT_TUTOR', { qualification: 'not-a-real-value', category: 'OBC' });
    expect(studentService.updateGoals).toHaveBeenCalledWith(principal, { category: 'OBC' });
  });

  it('a valid qualification and category both save', async () => {
    const { registry, studentService } = buildRegistry();
    studentService.updateGoals.mockResolvedValue({ qualification: 'GRADUATE', category: 'General' });
    const principal = studentPrincipal();
    const result = await registry.execute('save_eligibility_profile_field', principal, 'STUDENT_TUTOR', { qualification: 'GRADUATE', category: 'General' });
    expect(studentService.updateGoals).toHaveBeenCalledWith(principal, { qualification: 'GRADUATE', category: 'General' });
    expect(result.result).toEqual({ saved: true, qualification: 'GRADUATE', category: 'General' });
  });

  it('nothing valid to save is denied before touching the profile', async () => {
    const { registry, studentService } = buildRegistry();
    const result = await registry.execute('save_eligibility_profile_field', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.allowed).toBe(false);
    expect(studentService.updateGoals).not.toHaveBeenCalled();
  });
});

describe('get_my_batch — AT-06', () => {
  it('an independent student (no active batch membership) gets { inBatch: false }, no session/attendance queries run', async () => {
    const { registry, prisma } = buildRegistry();
    prisma.batchMembership.findMany.mockResolvedValue([]);
    const result = await registry.execute('get_my_batch', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.result).toEqual({ inBatch: false });
    expect(prisma.batch.findMany).not.toHaveBeenCalled();
    expect(prisma.batchSession.findMany).not.toHaveBeenCalled();
  });

  it("looks up only the calling student's own membership — never another student's batchId", async () => {
    const { registry, prisma } = buildRegistry();
    prisma.batchMembership.findMany.mockResolvedValue([{ batchId: 'batch-mine' }]);
    prisma.batch.findMany.mockResolvedValue([{ id: 'batch-mine', nameHi: 'बैच', nameEn: 'My batch' }]);
    const principal = studentPrincipal();
    await registry.execute('get_my_batch', principal, 'STUDENT_TUTOR', {});
    expect(prisma.batchMembership.findMany).toHaveBeenCalledWith({ where: { studentId: principal.userId, status: 'ACTIVE' }, select: { batchId: true } });
    // Attendance records for the window are scoped to this same studentId.
    expect(prisma.attendanceRecord.findMany.mock.calls.every((call) => call[0]?.where?.studentId === principal.userId || !call[0]?.where?.studentId)).toBe(true);
  });

  it('returns next sessions, the last 3 class notes, and a 14-day attendance summary for a batch the student is in', async () => {
    const { registry, prisma, attendance } = buildRegistry();
    prisma.batchMembership.findMany.mockResolvedValue([{ batchId: 'batch-1' }]);
    prisma.batch.findMany.mockResolvedValue([{ id: 'batch-1', nameHi: 'बैच 1', nameEn: 'Batch 1' }]);
    prisma.batchSession.findMany
      .mockResolvedValueOnce([{ id: 'session-next', startsAt: new Date('2027-01-10T00:00:00.000Z'), subject: { nameHi: 'गणित', nameEn: 'Maths' } }])
      .mockResolvedValueOnce([{ id: 'session-past-1' }, { id: 'session-past-2' }]);
    attendance.myClassNotes.mockResolvedValue([
      { sessionId: 'note-1', topicCoveredEn: 'Topic A' },
      { sessionId: 'note-2', topicCoveredEn: 'Topic B' },
      { sessionId: 'note-3', topicCoveredEn: 'Topic C' },
      { sessionId: 'note-4', topicCoveredEn: 'Topic D' },
    ]);
    prisma.attendanceRecord.findMany.mockResolvedValue([
      { sessionId: 'session-past-1', status: 'PRESENT' },
      { sessionId: 'session-past-2', status: 'ABSENT' },
    ]);
    const result = await registry.execute('get_my_batch', studentPrincipal(), 'STUDENT_TUTOR', {});
    const batches = (result.result as { inBatch: true; batches: Record<string, unknown>[] }).batches;
    expect(batches).toHaveLength(1);
    expect(batches[0]!.nextSessions).toEqual([{ sessionId: 'session-next', startsAt: '2027-01-10T00:00:00.000Z', subjectNameHi: 'गणित', subjectNameEn: 'Maths' }]);
    expect((batches[0]!.recentClassNotes as unknown[]).length).toBe(3);
    expect(batches[0]!.attendanceLast14Days).toEqual({ percentPresent: 50, absences: 1 });
  });
});

describe('get_due_retests / create_practice_quiz — AT-07', () => {
  it("passes through the student's own due re-tests untouched", async () => {
    const { registry, mistakeRetests } = buildRegistry();
    const due = [{ retestId: 'r1', stage: 'DAY_3', mistakeType: 'CONCEPT_GAP', conceptIds: ['c1'], conceptNames: [{ id: 'c1', nameHi: 'x', nameEn: 'Concept 1' }], dueSince: '2026-12-20T00:00:00.000Z' }];
    mistakeRetests.dueForStudent.mockResolvedValue(due);
    const principal = studentPrincipal();
    const result = await registry.execute('get_due_retests', principal, 'STUDENT_TUTOR', {});
    expect(result.result).toEqual({ due });
    expect(mistakeRetests.dueForStudent).toHaveBeenCalledWith(principal);
  });

  it('an empty due list means nothing is due, not an error', async () => {
    const { registry, mistakeRetests } = buildRegistry();
    mistakeRetests.dueForStudent.mockResolvedValue([]);
    const result = await registry.execute('get_due_retests', studentPrincipal(), 'STUDENT_TUTOR', {});
    expect(result.result).toEqual({ due: [] });
  });

  it('creating a practice quiz also advances any currently-due re-test (the "yes" that resolves it)', async () => {
    const { registry, personalQuizzes, mistakeRetests } = buildRegistry();
    personalQuizzes.create.mockResolvedValue({ id: 'quiz-1' });
    const principal = studentPrincipal();
    await registry.execute('create_practice_quiz', principal, 'STUDENT_TUTOR', { title: 'Re-test', questions: [] });
    expect(mistakeRetests.advanceDue).toHaveBeenCalledWith(principal);
  });
});

describe('create_practice_quiz — check before showing (OL-13 part 3)', () => {
  const QUESTIONS = [
    { type: 'SINGLE_CHOICE' as const, text: '2 + 2 = ?', options: [{ key: 'A', text: '4' }, { key: 'B', text: '5' }], correctAnswer: ['A'] },
    { type: 'SINGLE_CHOICE' as const, text: '3 + 3 = ?', options: [{ key: 'A', text: '6' }, { key: 'B', text: '7' }], correctAnswer: ['B'] },
  ];

  it('with the switch off, every question is added without calling the checker', async () => {
    const { registry, personalQuizzes, answerCheck } = buildRegistry(['tutor_answer_check']);
    personalQuizzes.create.mockResolvedValue({ id: 'quiz-1' });
    const result = await registry.execute('create_practice_quiz', studentPrincipal(), 'STUDENT_TUTOR', { title: 'Practice', questions: QUESTIONS });
    expect(answerCheck.checkQuestions).not.toHaveBeenCalled();
    expect(personalQuizzes.addQuestion).toHaveBeenCalledTimes(2);
    expect(result.result).toEqual({ quizId: 'quiz-1', questionsAdded: 2 });
  });

  it('with the switch on, a question the checker flags as wrong is dropped', async () => {
    const { registry, personalQuizzes, answerCheck } = buildRegistry();
    personalQuizzes.create.mockResolvedValue({ id: 'quiz-1' });
    answerCheck.checkQuestions.mockResolvedValue([{ ok: true, checked: true }, { ok: false, checked: true }]);
    const result = await registry.execute('create_practice_quiz', studentPrincipal(), 'STUDENT_TUTOR', { title: 'Practice', questions: QUESTIONS });
    expect(personalQuizzes.addQuestion).toHaveBeenCalledTimes(1);
    expect(personalQuizzes.addQuestion).toHaveBeenCalledWith(expect.anything(), 'quiz-1', QUESTIONS[0]);
    expect(result.result).toEqual({ quizId: 'quiz-1', questionsAdded: 1 });
  });

  it('gives the checker the right-answer text, not just the option key', async () => {
    const { registry, personalQuizzes, answerCheck } = buildRegistry();
    personalQuizzes.create.mockResolvedValue({ id: 'quiz-1' });
    answerCheck.checkQuestions.mockResolvedValue([{ ok: true, checked: true }]);
    await registry.execute('create_practice_quiz', studentPrincipal(), 'STUDENT_TUTOR', { title: 'Practice', questions: [QUESTIONS[0]] });
    expect(answerCheck.checkQuestions).toHaveBeenCalledWith([{ text: '2 + 2 = ?\nOptions: A) 4; B) 5', correctAnswer: '4' }], expect.anything());
  });
});
