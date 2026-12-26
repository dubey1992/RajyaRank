import type { Principal } from '@rajyarank/auth';
import { requestParentConsentSchema, sameMailbox } from '@rajyarank/contracts';
import { ParentConsentService } from './parent-consent.service';
import { SelfLearningService } from '../self-learning/self-learning.service';

const child = { userId: 'child', kind: 'STUDENT' } as unknown as Principal;
const contact = { parentPhone: '9812345678', parentEmail: 'parent@example.com' };

function build(opts: { isMinor?: boolean; email?: string | null; locale?: string; consent?: object | null } = {}) {
  const profile = { id: 'profile', isMinor: opts.isMinor ?? true, user: { email: opts.email ?? null, locale: opts.locale ?? 'en' } };
  const prisma = {
    studentProfile: { findUnique: jest.fn().mockResolvedValue(profile) },
    parentConsent: {
      findUnique: jest.fn().mockResolvedValue(opts.consent ?? null),
      upsert: jest.fn(async ({ update }: { update: object }) => ({ ...contact, ...update })),
    },
  };
  const otp = { request: jest.fn(), verify: jest.fn() };
  const audit = { record: jest.fn() };
  return { service: new ParentConsentService(prisma as never, otp as never, audit as never, { isOn: async () => false } as never, {} as never, {} as never, {} as never), prisma, otp, audit };
}

describe('ParentConsentService', () => {
  it('emails the parent a 30-minute code in the student’s language, without naming the child', async () => {
    const { service, otp } = build({ locale: 'hi' });
    await service.request(child, contact, '1.2.3.4');
    expect(otp.request).toHaveBeenCalledWith('parent@example.com', 'EMAIL', 'PARENT_CONSENT', '1.2.3.4', expect.objectContaining({ ttlSeconds: 1800, locale: 'hi' }));
    const mail = otp.request.mock.calls[0][4].build('123456', 30);
    expect(mail.subject).toContain('सहमति');
    expect(mail.html).toContain('123456');
  });

  it.each(['child@gmail.com', 'CHILD@gmail.com', 'c.hild+mum@gmail.com', 'child@googlemail.com'])('refuses the student’s own mailbox: %s', async (parentEmail) => {
    const { service, otp, prisma } = build({ email: 'child@gmail.com' });
    await expect(service.request(child, { ...contact, parentEmail })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(otp.request).not.toHaveBeenCalled();
    expect(prisma.parentConsent.upsert).not.toHaveBeenCalled();
  });

  it('a refused request leaves earlier consent alone', async () => {
    const { service, otp, prisma } = build();
    otp.request.mockRejectedValue(new Error('too many'));
    await expect(service.request(child, contact)).rejects.toThrow('too many');
    expect(prisma.parentConsent.upsert).not.toHaveBeenCalled();
  });

  it('a new request cancels consent given by the previous contact, but keeps a withdrawal on record', async () => {
    const { service, prisma } = build();
    await service.request(child, contact);
    const { update } = prisma.parentConsent.upsert.mock.calls[0]![0];
    expect(update).toMatchObject({ otpVerifiedAt: null, verifiedBy: null });
    expect(update).not.toHaveProperty('revokedAt');
  });

  it('after a withdrawal, only a code sent later counts', async () => {
    const revokedAt = new Date('2026-12-24T10:00:00Z');
    const old = build({ consent: { id: 'c1', ...contact, revokedAt, otpSentAt: new Date('2026-12-24T09:50:00Z') } });
    await expect(old.service.verify(child, '123456')).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(old.otp.verify).not.toHaveBeenCalled();
    const fresh = build({ consent: { id: 'c1', ...contact, revokedAt, otpSentAt: new Date('2026-12-24T10:10:00Z') } });
    await fresh.service.verify(child, '123456');
    expect(fresh.prisma.parentConsent.upsert.mock.calls[0]![0].update).toMatchObject({ revokedAt: null });
  });

  it('checks the code against the email, records how, and keeps contacts out of the audit log', async () => {
    const { service, otp, prisma, audit } = build({ consent: { id: 'c1', ...contact } });
    expect((await service.verify(child, '123456')).verified).toBe(true);
    expect(otp.verify).toHaveBeenCalledWith('parent@example.com', 'PARENT_CONSENT', '123456');
    expect(prisma.parentConsent.upsert.mock.calls[0]![0].update).toMatchObject({ verifiedBy: 'EMAIL' });
    expect(JSON.stringify(audit.record.mock.calls)).not.toMatch(/parent@example|98123/);
  });

  it('a wrong code gives no consent', async () => {
    const { service, otp, prisma } = build({ consent: { id: 'c1', ...contact } });
    otp.verify.mockRejectedValue(new Error('wrong'));
    await expect(service.verify(child, '000000')).rejects.toThrow('wrong');
    expect(prisma.parentConsent.upsert).not.toHaveBeenCalled();
  });

  it('an adult is not asked', async () => {
    await expect(build({ isMinor: false }).service.request(child, contact)).rejects.toMatchObject({ code: 'CONFLICT' });
  });
});

describe('contact rules', () => {
  it('needs an email and stores it in lower case', () => {
    expect(requestParentConsentSchema.safeParse({ parentPhone: '9812345678' }).success).toBe(false);
    expect(requestParentConsentSchema.parse({ ...contact, parentEmail: ' Parent@Example.com ' }).parentEmail).toBe('parent@example.com');
  });
  it('dots matter outside Gmail', () => {
    expect(sameMailbox('a.b@school.in', 'ab@school.in')).toBe(false);
  });
});

describe('SelfLearningService.onboard — a child cannot become an adult', () => {
  const CHILD_DOB = '2015-05-01';
  function onboard(current: { isMinor: boolean; dateOfBirth: Date | null } | null, dateOfBirth: string) {
    const update = jest.fn();
    const prisma = {
      exam: { findUnique: jest.fn().mockResolvedValue({ courses: [{}] }) },
      state: { findUnique: jest.fn().mockResolvedValue({ id: 'in' }) },
      user: { findUnique: jest.fn().mockResolvedValue({ locale: 'en' }) },
      studentProfile: { findUnique: jest.fn().mockResolvedValue(current && { ...current, user: { locale: 'en' } }), update },
      $transaction: jest.fn(),
    };
    const service = new SelfLearningService(prisma as never, {} as never, { isOn: jest.fn().mockResolvedValue(false) } as never);
    return { result: service.onboard(child, { dateOfBirth, targetExamId: 'exam' }), update };
  }

  it('refuses an adult date once the account is under 18', async () => {
    const { result, update } = onboard({ isMinor: true, dateOfBirth: new Date(CHILD_DOB) }, '1990-01-01');
    await expect(result).rejects.toThrow('contact support');
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ['the same child changes class', { isMinor: true, dateOfBirth: new Date(CHILD_DOB) }, CHILD_DOB, true],
    ['they really turned 18', { isMinor: true, dateOfBirth: new Date('2000-01-01') }, '2000-01-01', false],
    ['an adult', { isMinor: false, dateOfBirth: null }, '1990-01-01', false],
  ])('allows: %s', async (_name, current, dob, isMinor) => {
    const { result, update } = onboard(current, dob);
    await result;
    expect(update.mock.calls[0][0].data.isMinor).toBe(isMinor);
  });
});
