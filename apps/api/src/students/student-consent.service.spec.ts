import type { Principal } from '@rajyarank/auth';
import { correctDateOfBirthSchema } from '@rajyarank/contracts';
import { consentState } from '../student/parent-consent.util';
import { StudentConsentService } from './student-consent.service';

const head = { userId: 'head', kind: 'STAFF', orgId: 'org' } as unknown as Principal;
const boss = { userId: 'boss', kind: 'STAFF', orgId: null, isSuperAdmin: true } as unknown as Principal;
const now = new Date();
type Profile = Parameters<typeof consentState>[0] & object;
const child = (over: Partial<Profile> = {}): Profile => ({ isMinor: true, parentConsent: null, instituteConsents: [], user: { orgId: 'org' }, ...over });
const byOrg = (orgId: string, revokedAt: Date | null = null) => ({ instituteConsents: [{ orgId, revokedAt }] });

describe('consentState', () => {
  it.each([
    ['no profile', null, 'NOT_NEEDED'],
    ['an adult', child({ isMinor: false }), 'NOT_NEEDED'],
    ['nothing recorded', child(), 'MISSING'],
    ['a code asked for but not entered', child({ parentConsent: { otpVerifiedAt: null, revokedAt: null } }), 'MISSING'],
    ['parent confirmed', child({ parentConsent: { otpVerifiedAt: now, revokedAt: null } }), 'PARENT'],
    ['parent withdrew', child({ parentConsent: { otpVerifiedAt: now, revokedAt: now } }), 'WITHDRAWN'],
    ['institute recorded', child(byOrg('org')), 'INSTITUTE'],
    ['institute record withdrawn', child(byOrg('org', now)), 'WITHDRAWN'],
    ['student left that institute', child({ ...byOrg('org'), user: { orgId: null } }), 'MISSING'],
    ['student moved to another institute', child({ ...byOrg('org'), user: { orgId: 'org2' } }), 'MISSING'],
    ['institute asked again after the parent withdrew', child({ ...byOrg('org'), parentConsent: { otpVerifiedAt: now, revokedAt: now } }), 'INSTITUTE'],
  ])('%s', (_name, profile, expected) => {
    expect(consentState(profile as Profile | null)).toBe(expected);
  });
});

function build(opts: { profile?: object | null; members?: object[]; batch?: object | null; revoked?: [number, number] } = {}) {
  const profile = opts.profile === undefined ? { id: 'p1', dateOfBirth: new Date('2014-05-01'), ...child() } : opts.profile;
  const [parent, institute] = opts.revoked ?? [0, 0];
  const prisma = {
    studentProfile: { findUnique: jest.fn().mockResolvedValue(profile), update: jest.fn() },
    parentConsent: { updateMany: jest.fn().mockResolvedValue({ count: parent }) },
    instituteParentConsent: {
      upsert: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: institute }),
      createMany: jest.fn(async ({ data }: { data: object[] }) => ({ count: data.length })),
    },
    batch: { findFirst: jest.fn().mockResolvedValue(opts.batch === undefined ? { id: 'b1' } : opts.batch) },
    batchMembership: { findMany: jest.fn().mockResolvedValue((opts.members ?? []).map((student) => ({ student }))) },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const audit = { record: jest.fn() };
  const students = { requireStudent: jest.fn().mockResolvedValue({ id: 'u1', studentProfile: profile }) };
  return { service: new StudentConsentService(prisma as never, audit as never, students as never), prisma, audit, students };
}

describe('recording consent', () => {
  it('saves it for the Head’s own institute, with an audit entry', async () => {
    const { service, prisma, audit, students } = build();
    await service.recordForStudent(head, 'u1');
    expect(students.requireStudent).toHaveBeenCalledWith(head, 'u1');
    expect(prisma.instituteParentConsent.upsert.mock.calls[0][0]).toMatchObject({ create: { studentId: 'p1', orgId: 'org', recordedBy: 'head' }, update: { revokedAt: null } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: 'head', action: 'parent_consent.institute_recorded', targetId: 'u1' }));
  });

  it('is refused for staff with no institute', async () => {
    const { service, prisma } = build();
    await expect(service.recordForStudent(boss, 'u1')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(service.recordForBatch(boss, 'b1')).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    expect(prisma.instituteParentConsent.upsert).not.toHaveBeenCalled();
  });

  const member = (id: string, orgId: string, profile: object) => ({ id, orgId, studentProfile: { id: `p-${id}`, dateOfBirth: new Date('2014-01-01'), ...child(), ...profile } });
  const members = [
    member('child', 'org', {}),
    member('ageUnknown', 'org', { isMinor: false, dateOfBirth: null }),
    member('adult', 'org', { isMinor: false }),
    member('done', 'org', byOrg('org')),
    member('withdrawn', 'org', byOrg('org', now)),
    member('parentWithdrew', 'org', { parentConsent: { otpVerifiedAt: now, revokedAt: now } }),
    member('elsewhere', 'org2', {}),
  ];

  it('a whole batch: skips adults, other institutes and anyone who withdrew', async () => {
    const { service, prisma, audit } = build({ members });
    expect(await service.recordForBatch(head, 'b1')).toEqual({ recorded: 2, alreadyRecorded: 1, withdrawn: 2, adults: 1, otherInstitute: 1 });
    expect(prisma.instituteParentConsent.createMany.mock.calls[0]![0]).toMatchObject({ data: [{ studentId: 'p-child' }, { studentId: 'p-ageUnknown' }], skipDuplicates: true });
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record.mock.calls[0][0]).toMatchObject({ targetId: 'b1', after: { studentUserIds: ['child', 'ageUnknown'] } });
  });

  it('looking first changes nothing', async () => {
    const { service, prisma, audit } = build({ members });
    expect((await service.previewBatch(head, 'b1')).recorded).toBe(2);
    expect(prisma.instituteParentConsent.createMany).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('another institute’s batch isn’t found', async () => {
    const { service, prisma } = build({ batch: null });
    await expect(service.recordForBatch(head, 'b9')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(prisma.batch.findFirst.mock.calls[0][0].where).toMatchObject({ OR: [{ orgId: 'org' }, { orgId: null }] });
  });
});

describe('withdrawing and correcting', () => {
  it('withdraws both kinds of consent', async () => {
    const { service, prisma, audit } = build({ revoked: [1, 1] });
    await service.withdraw(boss, 'u1');
    for (const table of [prisma.parentConsent, prisma.instituteParentConsent]) {
      expect(table.updateMany).toHaveBeenCalledWith({ where: { studentId: 'p1', revokedAt: null }, data: { revokedAt: expect.any(Date) } });
    }
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'parent_consent.withdrawn', after: { parent: true, institute: true } }));
  });

  it('says so when there is nothing to withdraw', async () => {
    const { service, audit } = build();
    await expect(service.withdraw(boss, 'u1')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it.each([['1995-05-01', false], ['2015-05-01', true]])('a corrected date (%s) decides whether consent is needed, and stays out of the log', async (dateOfBirth, isMinor) => {
    const { service, prisma, audit } = build();
    await service.correctDateOfBirth(boss, 'u1', { dateOfBirth, reason: 'School record' });
    expect(prisma.studentProfile.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { dateOfBirth: new Date(dateOfBirth), isMinor } });
    expect(audit.record.mock.calls[0][0]).toMatchObject({ before: { under18: true }, after: { under18: isMinor, reason: 'School record' } });
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(dateOfBirth);
  });

  it('needs a real date and a reason', () => {
    const ok = (dateOfBirth: string, reason: string) => correctDateOfBirthSchema.safeParse({ dateOfBirth, reason }).success;
    expect([ok('2012-01-01', 'School record'), ok('2999-01-01', 'School record'), ok('1800-01-01', 'School record'), ok('2012-01-01', '   ')]).toEqual([true, false, false, false]);
  });

  it('a student who hasn’t finished signing up is refused', async () => {
    await expect(build({ profile: null }).service.withdraw(boss, 'u1')).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});
