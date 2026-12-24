import type { Principal } from '@rajyarank/auth';

/**
 * AT-02 — the institute-AI-credits gate on a STUDENT_TUTOR turn: paid from
 * the institute's ledger first when the student has an orgId, falling back
 * to the student's own plan cap on every other outcome (paused, exhausted,
 * over the Academic Head's per-student daily limit) — and the fallback-ONLY
 * blocked message, which must never fire for an ordinary Free-cap block.
 *
 * The Anthropic SDK is mocked so these branches — all resolved before the
 * model is ever called — can be asserted without a network call.
 */

const mockMessagesCreate = jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] });
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ messages: { create: mockMessagesCreate } })),
}));

import { AgentService } from './agent.service';
import { AppError } from '../common/errors/app-error';

function studentPrincipal(orgId: string | null): Principal {
  return {
    userId: 'student-1',
    kind: 'STUDENT',
    orgId,
    status: 'ACTIVE',
    roleKeys: [],
    permissionCodes: new Set(),
    assignments: [],
    assurance: 'AAL1',
    isSuperAdmin: false,
  } as unknown as Principal;
}

function buildService(overrides: {
  orgSettings?: { assistantPaused: boolean; studentDailyLimit: number };
  consumeOrgStudentDaily?: boolean;
  debitOneForStudentTurn?: { ok: true; transactionId: string } | { ok: false; reason: 'paused' | 'exhausted' };
  planCap?: number | null | undefined;
  personalQuotaAllowed?: boolean;
  usedToday?: number;
  profile?: { isMinor: boolean; parentConsent?: { otpVerifiedAt: Date | null; revokedAt: Date | null } | null };
  consentSwitch?: boolean;
  locale?: 'hi' | 'en';
}) {
  const env = { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5' };
  const prisma = {
    agentChat: { findFirst: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'chat-1' }), update: jest.fn() },
    agentChatMessage: { create: jest.fn().mockResolvedValue({ id: 'msg-1' }), findMany: jest.fn().mockResolvedValue([]) },
    attempt: { findFirst: jest.fn().mockResolvedValue(null) },
    studentProfile: { findUnique: jest.fn().mockResolvedValue({ instituteConsents: [], user: { orgId: null }, ...(overrides.profile ?? { isMinor: false }) }) },
    user: { findUnique: jest.fn().mockResolvedValue({ locale: overrides.locale ?? 'en' }) },
    agentToolCall: { create: jest.fn(), update: jest.fn() },
  };
  const audit = { record: jest.fn() };
  const tools = { specsFor: jest.fn().mockReturnValue([]), execute: jest.fn() };
  const quota = {
    consume: jest.fn().mockResolvedValue(overrides.personalQuotaAllowed ?? true),
    consumeOrgStudentDaily: jest.fn().mockResolvedValue(overrides.consumeOrgStudentDaily ?? true),
    usedToday: jest.fn().mockResolvedValue(overrides.usedToday ?? 0),
  };
  const studentSubscriptions = { getActiveDailyTutorCap: jest.fn().mockResolvedValue(overrides.planCap === undefined ? undefined : overrides.planCap) };
  const aiCredits = {
    getStudentTutorSettings: jest.fn().mockResolvedValue(overrides.orgSettings ?? { assistantPaused: false, studentDailyLimit: 10 }),
    debitOneForStudentTurn: jest.fn().mockResolvedValue(overrides.debitOneForStudentTurn ?? { ok: true, transactionId: 'tx-1' }),
    debitOneForTurn: jest.fn(),
    annotateTransaction: jest.fn(),
  };
  const service = new AgentService(env as never, prisma as never, audit as never, tools as never, quota as never, studentSubscriptions as never, aiCredits as never, { isOn: jest.fn(async (key: string) => key !== 'tutor_parent_consent' || !!overrides.consentSwitch), assertOn: jest.fn(), pausedFor: jest.fn().mockResolvedValue([]) } as never);
  return { service, prisma, quota, studentSubscriptions, aiCredits };
}

describe('AgentService.chat — AT-02 institute AI-credits gate for STUDENT_TUTOR', () => {
  it('an independent student (no orgId) is unaffected — institute path is never touched', async () => {
    const { service, aiCredits, studentSubscriptions } = buildService({ planCap: undefined, personalQuotaAllowed: true });
    const result = await service.chat(studentPrincipal(null), { message: 'hello' });
    expect(result.reply).toBe('ok');
    expect(aiCredits.getStudentTutorSettings).not.toHaveBeenCalled();
    expect(aiCredits.debitOneForStudentTurn).not.toHaveBeenCalled();
    expect(studentSubscriptions.getActiveDailyTutorCap).toHaveBeenCalled();
  });

  it('credits used: an institute student with an active, unpaused balance is debited and the personal cap is never consulted', async () => {
    const { service, aiCredits, quota, studentSubscriptions } = buildService({
      orgSettings: { assistantPaused: false, studentDailyLimit: 10 },
      consumeOrgStudentDaily: true,
      debitOneForStudentTurn: { ok: true, transactionId: 'tx-1' },
    });
    const result = await service.chat(studentPrincipal('org-1'), { message: 'hello' });
    expect(result.reply).toBe('ok');
    expect(aiCredits.debitOneForStudentTurn).toHaveBeenCalledWith('org-1', 'student-1');
    expect(quota.consume).not.toHaveBeenCalled();
    expect(studentSubscriptions.getActiveDailyTutorCap).not.toHaveBeenCalled();
  });

  it('paused: falls back to the personal plan cap, and succeeds there', async () => {
    const { service, quota } = buildService({
      orgSettings: { assistantPaused: true, studentDailyLimit: 10 },
      planCap: undefined,
      personalQuotaAllowed: true,
    });
    const result = await service.chat(studentPrincipal('org-1'), { message: 'hello' });
    expect(result.reply).toBe('ok');
    expect(quota.consume).toHaveBeenCalledWith('student-1');
  });

  it('paused, and the personal plan cap is ALSO exhausted: names the institute reason, never the generic Free-cap message', async () => {
    const { service } = buildService({ orgSettings: { assistantPaused: true, studentDailyLimit: 10 }, planCap: undefined, personalQuotaAllowed: false });
    await expect(service.chat(studentPrincipal('org-1'), { message: 'hello' })).rejects.toThrow('paused for your institute');
  });

  it('empty (exhausted balance): falls back to the personal plan cap, and succeeds there', async () => {
    const { service, aiCredits } = buildService({
      orgSettings: { assistantPaused: false, studentDailyLimit: 10 },
      consumeOrgStudentDaily: true,
      debitOneForStudentTurn: { ok: false, reason: 'exhausted' },
      planCap: undefined,
      personalQuotaAllowed: true,
    });
    const result = await service.chat(studentPrincipal('org-1'), { message: 'hello' });
    expect(result.reply).toBe('ok');
    expect(aiCredits.debitOneForStudentTurn).toHaveBeenCalled();
  });

  it('empty, and the personal plan cap is ALSO exhausted: names the institute reason', async () => {
    const { service } = buildService({
      orgSettings: { assistantPaused: false, studentDailyLimit: 10 },
      consumeOrgStudentDaily: true,
      debitOneForStudentTurn: { ok: false, reason: 'exhausted' },
      planCap: undefined,
      personalQuotaAllowed: false,
    });
    await expect(service.chat(studentPrincipal('org-1'), { message: 'hello' })).rejects.toThrow('AI credits are used up');
  });

  it("daily limit: the Academic Head's per-student cap blocks before any debit is attempted, then falls back to the personal plan cap", async () => {
    const { service, aiCredits } = buildService({
      orgSettings: { assistantPaused: false, studentDailyLimit: 10 },
      consumeOrgStudentDaily: false,
      planCap: undefined,
      personalQuotaAllowed: true,
    });
    const result = await service.chat(studentPrincipal('org-1'), { message: 'hello' });
    expect(result.reply).toBe('ok');
    expect(aiCredits.debitOneForStudentTurn).not.toHaveBeenCalled();
  });

  it('daily limit reached, and the personal plan cap is ALSO exhausted: names the institute reason', async () => {
    const { service } = buildService({
      orgSettings: { assistantPaused: false, studentDailyLimit: 10 },
      consumeOrgStudentDaily: false,
      planCap: undefined,
      personalQuotaAllowed: false,
    });
    await expect(service.chat(studentPrincipal('org-1'), { message: 'hello' })).rejects.toThrow("institute's daily tutor limit");
  });

  it('an independent student with an exhausted personal cap gets the plain Free-cap message, never institute wording', async () => {
    const { service } = buildService({ planCap: undefined, personalQuotaAllowed: false });
    await expect(service.chat(studentPrincipal(null), { message: 'hello' })).rejects.toThrow("used today's tutor questions");
  });

  it('an active Plus/Pro entitlement (planCap null) skips the personal quota check entirely once institute credits are also unavailable', async () => {
    const { service, quota } = buildService({
      orgSettings: { assistantPaused: false, studentDailyLimit: 10 },
      consumeOrgStudentDaily: true,
      debitOneForStudentTurn: { ok: false, reason: 'exhausted' },
      planCap: null,
    });
    const result = await service.chat(studentPrincipal('org-1'), { message: 'hello' });
    expect(result.reply).toBe('ok');
    expect(quota.consume).not.toHaveBeenCalled();
  });
});

describe('AgentService.getTutorStatus — AT-03', () => {
  it('no plan, no Plus/Pro: shows the Free-tier default cap', async () => {
    const { service } = buildService({ planCap: undefined, usedToday: 2 });
    const status = await service.getTutorStatus(studentPrincipal(null));
    expect(status).toEqual({ dailyCap: 5, usedToday: 2, remainingToday: 3 });
  });

  it('an active Plus/Pro entitlement: shows the flat 50/day cap', async () => {
    const { service } = buildService({ planCap: 50, usedToday: 6 });
    const status = await service.getTutorStatus(studentPrincipal(null));
    expect(status).toEqual({ dailyCap: 50, usedToday: 6, remainingToday: 44 });
  });

  it('an unlimited self-learning plan: remainingToday is also unlimited (null)', async () => {
    const { service } = buildService({ planCap: null, usedToday: 12 });
    const status = await service.getTutorStatus(studentPrincipal(null));
    expect(status).toEqual({ dailyCap: null, usedToday: 12, remainingToday: null });
  });

  it("never reports below zero once today's usage exceeds a since-lowered cap", async () => {
    const { service } = buildService({ planCap: 5, usedToday: 9 });
    const status = await service.getTutorStatus(studentPrincipal(null));
    expect(status.remainingToday).toBe(0);
  });
});

describe('AgentService.chat — feature switches (UF-03)', () => {
  const pause = (service: AgentService) => {
    const features = { isOn: jest.fn(), pausedFor: jest.fn().mockResolvedValue([]), assertOn: jest.fn().mockRejectedValue(AppError.featurePaused()) };
    (service as unknown as { features: unknown }).features = features;
    return features;
  };

  it('a paused tutor refuses before any credit or daily question is spent', async () => {
    const { service, quota, aiCredits } = buildService({});
    pause(service);
    await expect(service.chat(studentPrincipal('org-1'), { message: 'What is a prime number?' })).rejects.toMatchObject({ code: 'FEATURE_PAUSED' });
    expect(quota.consume).not.toHaveBeenCalled();
    expect(quota.consumeOrgStudentDaily).not.toHaveBeenCalled();
    expect(aiCredits.debitOneForStudentTurn).not.toHaveBeenCalled();
  });

  it('a paused tutor still answers a message about self-harm', async () => {
    const { service } = buildService({});
    const features = pause(service);
    const res = await service.chat(studentPrincipal('org-1'), { message: 'I want to kill myself' });
    expect(res.reply).toMatch(/14416/);
    expect(features.assertOn).not.toHaveBeenCalled();
  });
});

describe('AgentService.chat — parent consent before the tutor (SS-01)', () => {
  const agreed = { otpVerifiedAt: new Date(), revokedAt: null };
  const noConsent = { isMinor: true, parentConsent: null };

  it.each([
    ['nobody asked', null],
    ['asked, not confirmed', { otpVerifiedAt: null, revokedAt: null }],
    ['withdrawn', { otpVerifiedAt: new Date(), revokedAt: new Date() }],
  ])('stops a student under 18: %s. Nothing is saved or charged', async (_name, parentConsent) => {
    const { service, prisma, quota, aiCredits } = buildService({ consentSwitch: true, profile: { isMinor: true, parentConsent } });
    await expect(service.chat(studentPrincipal('org-1'), { message: 'hello' })).rejects.toMatchObject({ code: 'PARENT_CONSENT_REQUIRED' });
    expect(prisma.agentChat.create).not.toHaveBeenCalled();
    expect(prisma.agentChatMessage.create).not.toHaveBeenCalled();
    expect(quota.consume).not.toHaveBeenCalled();
    expect(aiCredits.debitOneForStudentTurn).not.toHaveBeenCalled();
  });

  it.each([
    ['a parent agreed', { isMinor: true, parentConsent: agreed }, true],
    ['an adult', { isMinor: false }, true],
    ['the switch is off', noConsent, false],
  ])('answers normally: %s', async (_name, profile, consentSwitch) => {
    const { service } = buildService({ consentSwitch, profile });
    expect((await service.chat(studentPrincipal(null), { message: 'hello' })).reply).toBe('ok');
  });

  it('a message about self-harm still gets the help reply', async () => {
    const { service } = buildService({ consentSwitch: true, profile: noConsent });
    expect((await service.chat(studentPrincipal(null), { message: 'I want to kill myself' })).reply).toContain('14416');
  });

  it('explains in Hindi for a Hindi message or a Hindi account', async () => {
    const byMessage = buildService({ consentSwitch: true, profile: noConsent });
    await expect(byMessage.service.chat(studentPrincipal(null), { message: 'भिन्न समझाओ' })).rejects.toThrow('अभिभावक');
    const byAccount = buildService({ consentSwitch: true, profile: noConsent, locale: 'hi' });
    await expect(byAccount.service.chat(studentPrincipal(null), { message: 'hello' })).rejects.toThrow('अभिभावक');
  });
});
