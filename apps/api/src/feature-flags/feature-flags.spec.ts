import { FEATURE_KEYS, FEATURES, featureBucket, isFeatureOn, offFeatures, updateFeatureFlagSchema } from '@rajyarank/contracts';
import { FeatureFlagsService, FLAG_CACHE_MS } from './feature-flags.service';
import { FeatureGuard } from './feature.guard';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const student = (userId: string, orgId: string | null = null) => ({ userId, orgId, kind: 'STUDENT' as const });
const staff = (orgId: string | null) => ({ userId: 'staff', orgId, kind: 'STAFF' as const });
const students = Array.from({ length: 5000 }, (_, i) => student(`student-${i}`));

describe('isFeatureOn', () => {
  it('uses the default when nothing was saved', () => {
    for (const key of FEATURE_KEYS) expect(isFeatureOn(key, undefined, {})).toBe(FEATURES[key].defaultOn);
  });

  it('off beats an institute list and a percent', () => {
    expect(isFeatureOn('student_tutor', { enabled: false, orgIds: [ORG], percent: 99 }, student('a', ORG))).toBe(false);
  });

  it('an institute list includes only its own people', () => {
    const s = { enabled: true, orgIds: [ORG], percent: null };
    expect(isFeatureOn('student_tutor', s, student('a', ORG))).toBe(true);
    expect(isFeatureOn('staff_assistant', s, staff(ORG))).toBe(true);
    expect(isFeatureOn('student_tutor', s, student('a', OTHER))).toBe(false);
    expect(isFeatureOn('student_tutor', s, student('a'))).toBe(false);
    expect(isFeatureOn('student_tutor', s, {})).toBe(false);
  });

  it('a percent reaches about that many students, and raising it only adds', () => {
    const on = (percent: number) => students.filter((v) => isFeatureOn('student_tutor', { enabled: true, orgIds: [], percent }, v));
    const ten = on(10);
    const forty = on(40);
    expect(ten.length / students.length).toBeCloseTo(0.1, 1);
    expect(forty.length / students.length).toBeCloseTo(0.4, 1);
    expect(ten.every((s) => forty.includes(s))).toBe(true);
    expect(on(10)).toEqual(ten);
  });

  it('spreads features separately, so the same students are not always first', () => {
    const same = students.filter((s) => (featureBucket('student_tutor', s.userId) < 10) === (featureBucket('self_learning', s.userId) < 10));
    expect(same.length / students.length).toBeLessThan(0.9);
  });

  it('institutes plus a percent: the institutes, and that share of everyone else', () => {
    const s = { enabled: true, orgIds: [ORG], percent: 1 };
    expect(students.every((v) => isFeatureOn('student_tutor', s, { ...v, orgId: ORG }))).toBe(true);
    expect(students.filter((v) => isFeatureOn('student_tutor', s, v)).length).toBeLessThan(200);
  });

  it('a saved limit is ignored on a feature that does not support it', () => {
    expect(isFeatureOn('public_syllabus', { enabled: true, orgIds: [ORG], percent: 5 }, {})).toBe(true);
  });
});

describe('updateFeatureFlagSchema', () => {
  it.each([0, 100, 5.5, -1])('rejects percent %s', (percent) => {
    expect(updateFeatureFlagSchema.safeParse({ enabled: true, percent }).success).toBe(false);
  });
});

function build(rows: { key: string; enabled: boolean; orgIds?: string[]; percent?: number | null }[] = []) {
  const table = new Map(rows.map((r) => [r.key, { orgIds: [], percent: null, updatedAt: new Date(), updatedByUserId: null, ...r }]));
  const prisma = {
    featureFlag: {
      findMany: jest.fn(async () => [...table.values()]),
      upsert: jest.fn(async ({ where, create }) => void table.set(where.key, { updatedAt: new Date(), ...create })),
    },
    user: { findUnique: jest.fn().mockResolvedValue({ locale: 'hi' }), findMany: jest.fn().mockResolvedValue([{ id: 'admin', displayName: 'Admin' }]) },
    organization: { count: jest.fn().mockResolvedValue(1) },
  };
  const audit = { record: jest.fn() };
  return { service: new FeatureFlagsService(prisma as never, audit as never), prisma, audit, table };
}

describe('FeatureFlagsService', () => {
  const admin = { userId: 'admin', kind: 'STAFF', orgId: null } as never;
  afterEach(() => jest.useRealTimers());

  it('reads once per window, then notices a change made by another copy of the API', async () => {
    jest.useFakeTimers();
    const { service, prisma, table } = build();
    await Promise.all([service.isOn('student_tutor'), service.isOn('self_learning')]);
    expect(prisma.featureFlag.findMany).toHaveBeenCalledTimes(1);
    table.set('student_tutor', { key: 'student_tutor', enabled: false, orgIds: [], percent: null, updatedAt: new Date(), updatedByUserId: null });
    expect(await service.isOn('student_tutor')).toBe(true);
    jest.advanceTimersByTime(FLAG_CACHE_MS);
    expect(await service.isOn('student_tutor')).toBe(false);
    expect(FLAG_CACHE_MS).toBeLessThan(30_000);
  });

  it('a database failure keeps a paused feature paused', async () => {
    jest.useFakeTimers();
    const { service, prisma } = build([{ key: 'student_tutor', enabled: false }]);
    expect(await service.isOn('student_tutor')).toBe(false);
    prisma.featureFlag.findMany.mockRejectedValue(new Error('down'));
    jest.advanceTimersByTime(FLAG_CACHE_MS);
    expect(await service.isOn('student_tutor')).toBe(false);
  });

  it('throws FEATURE_PAUSED in the person’s language', async () => {
    const { service } = build([{ key: 'student_tutor', enabled: false }]);
    await expect(service.assertOn('student_tutor', student('a'))).rejects.toMatchObject({ code: 'FEATURE_PAUSED', message: expect.stringContaining('रुकी') });
    await expect(service.assertOn('student_tutor', {})).rejects.toMatchObject({ message: 'This feature is paused. Please try again later.' });
  });

  it('saves, applies at once on this copy, and audits before and after', async () => {
    const { service, audit } = build();
    expect(await service.isOn('student_tutor')).toBe(true);
    const saved = await service.update(admin, 'student_tutor', { enabled: false, orgIds: [], percent: null });
    expect(saved).toMatchObject({ enabled: false, updatedByName: 'Admin' });
    expect(await service.isOn('student_tutor')).toBe(false);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'feature_flag.updated', targetId: 'student_tutor', before: expect.objectContaining({ enabled: true }), after: expect.objectContaining({ enabled: false }) }),
    );
  });

  it('refuses limits the feature does not support, and unknown institutes', async () => {
    const { service, prisma } = build();
    await expect(service.update(admin, 'public_syllabus', { enabled: true, orgIds: [], percent: 5 })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(service.update(admin, 'parent_summary', { enabled: true, orgIds: [ORG], percent: null })).rejects.toMatchObject({ code: 'CONFLICT' });
    prisma.organization.count.mockResolvedValue(0);
    await expect(service.update(admin, 'student_tutor', { enabled: true, orgIds: [ORG], percent: null })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(prisma.featureFlag.upsert).not.toHaveBeenCalled();
  });

  it('the guard passes routes with no feature and stops a paused one', async () => {
    const { service } = build([{ key: 'self_learning', enabled: false }]);
    const ctx = { getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => ({ principal: student('a') }) }) } as never;
    const guard = (key?: string) => new FeatureGuard({ getAllAndOverride: () => key } as never, service);
    await expect(guard().canActivate(ctx)).resolves.toBe(true);
    await expect(guard('self_learning').canActivate(ctx)).rejects.toMatchObject({ code: 'FEATURE_PAUSED' });
  });
});

describe('offFeatures: what the websites hide', () => {
  it('hides a paused feature, and one the running API does not have yet', () => {
    expect(offFeatures({ pausedFeatures: ['student_tutor'], knownFeatures: FEATURE_KEYS.filter((k) => k !== 'ai_activity_log') })).toEqual(['student_tutor', 'ai_activity_log']);
  });
  it('hides only paused features with an API from before the list', () => {
    expect(offFeatures({ pausedFeatures: ['student_tutor'] })).toEqual(['student_tutor']);
    expect(offFeatures(null)).toEqual([]);
  });
});
