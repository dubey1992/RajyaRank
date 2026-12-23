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

  return { registry, authz, analytics, questionBank };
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
