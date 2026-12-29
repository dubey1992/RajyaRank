import type { Principal } from '@rajyarank/auth';
import { StudentService } from './student.service';

/**
 * AT-05 — "an e2e for an eligible and a not-eligible profile" against the
 * existing rule-based "Am I eligible?" matcher (checkNoticeEligibility,
 * shipped in Phase 10, reused unchanged by the new check_eligibility tool —
 * see tool-registry.spec.ts for the tool-layer passthrough tests). This is
 * the first dedicated test for that matcher itself.
 */

function studentPrincipal(userId = 'student-1'): Principal {
  return { userId, kind: 'STUDENT', status: 'ACTIVE', roleKeys: [], permissionCodes: new Set(), assignments: [], assurance: 'AAL1', isSuperAdmin: false } as unknown as Principal;
}

function buildService(overrides: {
  notice?: Partial<{ minAge: number | null; maxAge: number | null; eligibleQualifications: string[]; eligibleCategories: string[]; proposedApplicationDeadline: Date | null; status: string }>;
  profile?: Partial<{ dateOfBirth: Date | null; qualification: string | null; category: string | null }> | null;
}) {
  const prisma = {
    officialNotice: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'notice-1',
        minAge: 21,
        maxAge: 37,
        eligibleQualifications: ['GRADUATE'],
        eligibleCategories: [],
        proposedApplicationDeadline: new Date('2027-01-01T00:00:00.000Z'),
        status: 'PUBLISHED',
        ...overrides.notice,
      }),
    },
    studentProfile: { findUnique: jest.fn().mockResolvedValue(overrides.profile === undefined ? null : overrides.profile) },
  };
  const s3 = {};
  const entitlements = {};
  const audit = { record: jest.fn() };
  const authz = {};
  const notifications = {};
  const studyPlan = {};
  const mistakeRetests = {};
  const service = new StudentService(prisma as never, s3 as never, entitlements as never, audit as never, authz as never, notifications as never, studyPlan as never, mistakeRetests as never, {} as never);
  return { service };
}

describe('StudentService.checkNoticeEligibility — AT-05', () => {
  it('an eligible profile (age in range, matching qualification, no category restriction): ELIGIBLE overall', async () => {
    const { service } = buildService({ profile: { dateOfBirth: new Date('2000-06-15T00:00:00.000Z'), qualification: 'GRADUATE', category: null } });
    const result = await service.checkNoticeEligibility(studentPrincipal(), 'notice-1');
    expect(result.overall).toBe('ELIGIBLE');
    expect(result.age.verdict).toBe('MATCH');
    expect(result.qualification.verdict).toBe('MATCH');
    expect(result.category.verdict).toBe('NOT_APPLICABLE');
  });

  it('a not-eligible profile (too young): NOT_ELIGIBLE overall, age MISMATCH named specifically', async () => {
    const { service } = buildService({ profile: { dateOfBirth: new Date('2015-01-01T00:00:00.000Z'), qualification: 'GRADUATE', category: null } });
    const result = await service.checkNoticeEligibility(studentPrincipal(), 'notice-1');
    expect(result.overall).toBe('NOT_ELIGIBLE');
    expect(result.age.verdict).toBe('MISMATCH');
  });

  it('a not-eligible profile (wrong qualification): NOT_ELIGIBLE overall, qualification MISMATCH named specifically', async () => {
    const { service } = buildService({ profile: { dateOfBirth: new Date('2000-06-15T00:00:00.000Z'), qualification: '12TH', category: null } });
    const result = await service.checkNoticeEligibility(studentPrincipal(), 'notice-1');
    expect(result.overall).toBe('NOT_ELIGIBLE');
    expect(result.qualification.verdict).toBe('MISMATCH');
  });

  it('a profile missing a fact the notice needs (no saved date of birth): UNKNOWN, never guessed as a match', async () => {
    const { service } = buildService({ profile: { dateOfBirth: null, qualification: 'GRADUATE', category: null } });
    const result = await service.checkNoticeEligibility(studentPrincipal(), 'notice-1');
    expect(result.overall).toBe('UNKNOWN');
    expect(result.age.verdict).toBe('UNKNOWN');
  });

  it('no profile at all: every applicable criterion is UNKNOWN, not silently skipped', async () => {
    const { service } = buildService({ profile: null });
    const result = await service.checkNoticeEligibility(studentPrincipal(), 'notice-1');
    expect(result.overall).toBe('UNKNOWN');
    expect(result.age.verdict).toBe('UNKNOWN');
    expect(result.qualification.verdict).toBe('UNKNOWN');
  });
});

describe('StudentService.revision — AT-07 dueRetests passthrough', () => {
  it('forwards MistakeRetestService.dueForStudent as dueRetests, so the revision page and the tutor read the same source', async () => {
    const prisma = {
      bookmark: { findMany: jest.fn().mockResolvedValue([]) },
      lessonProgress: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const dueItems = [{ retestId: 'r1', stage: 'DAY_3', mistakeType: 'CONCEPT_GAP', conceptIds: ['c1'], conceptNames: [{ id: 'c1', nameHi: 'x', nameEn: 'Concept 1' }], dueSince: '2026-12-20T00:00:00.000Z' }];
    const mistakeRetests = { dueForStudent: jest.fn().mockResolvedValue(dueItems) };
    const service = new StudentService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, mistakeRetests as never, { isOn: jest.fn().mockResolvedValue(false) } as never);
    const result = await service.revision(studentPrincipal());
    expect(result.dueRetests).toEqual(dueItems);
    expect(mistakeRetests.dueForStudent).toHaveBeenCalledWith(expect.objectContaining({ userId: 'student-1' }), false);
  });
});

describe('StudentService.examNotices — RV-04 sourceUrl/checkedAt passthrough', () => {
  it('passes through the real sourceUrl and the staff checker\'s own publishedAt as checkedAt, for the Learn page\'s Updates card', async () => {
    const prisma = {
      studentProfile: { findUnique: jest.fn().mockResolvedValue({ targetExamId: 'exam-1' }) },
      officialNotice: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'notice-1',
          noticeNumber: 'N-1',
          publishedDate: new Date('2026-12-20T00:00:00.000Z'),
          publishedAt: new Date('2026-12-24T09:00:00.000Z'),
          sourceUrl: 'https://www.sbi.co.in/notice',
          titleHi: 'शीर्षक',
          titleEn: 'Title',
          bodyHi: 'विवरण',
          bodyEn: 'Body',
        }]),
      },
    };
    const service = new StudentService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const notices = await service.examNotices(studentPrincipal());
    expect(notices[0]?.sourceUrl).toBe('https://www.sbi.co.in/notice');
    expect(notices[0]?.checkedAt).toBe('2026-12-24T09:00:00.000Z');
  });

  it('checkedAt is null, never fabricated, when the notice has no publishedAt yet', async () => {
    const prisma = {
      studentProfile: { findUnique: jest.fn().mockResolvedValue({ targetExamId: 'exam-1' }) },
      officialNotice: {
        findMany: jest.fn().mockResolvedValue([{
          id: 'notice-1', noticeNumber: 'N-1', publishedDate: new Date('2026-12-20T00:00:00.000Z'), publishedAt: null,
          sourceUrl: null, titleHi: 'शीर्षक', titleEn: 'Title', bodyHi: 'विवरण', bodyEn: 'Body',
        }]),
      },
    };
    const service = new StudentService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const notices = await service.examNotices(studentPrincipal());
    expect(notices[0]?.checkedAt).toBeNull();
    expect(notices[0]?.sourceUrl).toBeNull();
  });
});
