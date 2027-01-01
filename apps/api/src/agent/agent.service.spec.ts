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

import { APIConnectionTimeoutError, APIError } from '@anthropic-ai/sdk/error';
import { AgentService } from './agent.service';
import { AppError } from '../common/errors/app-error';

const SITES = [
  { domain: 'bpsc.bihar.gov.in', nameHi: 'बिहार लोक सेवा आयोग (BPSC)', nameEn: 'Bihar Public Service Commission (BPSC)' },
  { domain: 'upsc.gov.in', nameHi: 'संघ लोक सेवा आयोग (UPSC)', nameEn: 'Union Public Service Commission (UPSC)' },
];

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
  debitOneForStudentTurn?: { ok: true; transactionId: string } | { ok: false; reason: 'paused' | 'exhausted' | 'off' | 'batch_limit' };
  planCap?: number | null | undefined;
  personalQuotaAllowed?: boolean;
  usedToday?: number;
  profile?: { isMinor: boolean; parentConsent?: { otpVerifiedAt: Date | null; revokedAt: Date | null } | null };
  consentSwitch?: boolean;
  // Dedicated, like consentSwitch above: always off here regardless of the
  // generic `off` array's own content, so none of this file's many existing
  // `off: [...]` overrides need to start naming this switch just to keep
  // `sent().system` a plain string.
  promptCache?: boolean;
  locale?: 'hi' | 'en';
  apiKey?: string;
  resting?: boolean;
  paidPlan?: boolean;
  off?: string[];
  balance?: number;
  checkAllowed?: boolean;
  lookupsLeft?: number;
  sites?: { domain: string; nameHi: string; nameEn: string }[];
  photoFile?: Buffer | null;
}) {
  const off = overrides.off ?? ['tutor_check_this', 'official_lookups'];
  const env = { ANTHROPIC_API_KEY: overrides.apiKey ?? 'test-key', ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' };
  const prisma = {
    agentChat: { findFirst: jest.fn(), create: jest.fn().mockResolvedValue({ id: 'chat-1' }), update: jest.fn() },
    agentChatMessage: { create: jest.fn().mockResolvedValue({ id: 'msg-1' }), findMany: jest.fn().mockResolvedValue([]) },
    attempt: { findFirst: jest.fn().mockResolvedValue(null) },
    studentProfile: { findUnique: jest.fn().mockResolvedValue({ instituteConsents: [], user: { orgId: null }, ...(overrides.profile ?? { isMinor: false }) }) },
    user: { findUnique: jest.fn().mockResolvedValue({ locale: overrides.locale ?? 'en' }) },
    agentToolCall: { create: jest.fn().mockResolvedValue({ id: 'call-1' }), update: jest.fn() },
    lesson: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => ({ topicId: `topic-of-${where.id}` })) },
  };
  const audit = { record: jest.fn() };
  const tools = { specsFor: jest.fn().mockReturnValue([]), execute: jest.fn() };
  const quota = {
    consume: jest.fn().mockResolvedValue(overrides.personalQuotaAllowed ?? true),
    consumeOrgStudentDaily: jest.fn().mockResolvedValue(overrides.consumeOrgStudentDaily ?? true),
    usedToday: jest.fn().mockResolvedValue(overrides.usedToday ?? 0),
    orgUsedToday: jest.fn().mockResolvedValue(0),
    giveBack: jest.fn().mockResolvedValue(undefined),
    consumeCheck: jest.fn().mockResolvedValue(overrides.checkAllowed ?? true),
    giveBackCheck: jest.fn().mockResolvedValue(undefined),
    lookupsLeft: jest.fn().mockResolvedValue(overrides.lookupsLeft ?? 6),
    addLookups: jest.fn().mockResolvedValue(undefined),
    giveBackOrgStudentDaily: jest.fn().mockResolvedValue(undefined),
  };
  const studentSubscriptions = { getTutorLimits: jest.fn().mockResolvedValue(null), getActiveDailyTutorCap: jest.fn().mockResolvedValue(overrides.planCap === undefined ? undefined : overrides.planCap), hasPaidTutorPlan: jest.fn().mockResolvedValue(overrides.paidPlan ?? false) };
  const ops = { isResting: jest.fn().mockResolvedValue(overrides.resting ?? false), recordUsage: jest.fn(), countQuestion: jest.fn() };
  const aiCredits = {
    getStudentTutorSettings: jest.fn().mockResolvedValue(overrides.orgSettings ?? { assistantPaused: false, studentDailyLimit: 10 }),
    debitOneForStudentTurn: jest.fn().mockResolvedValue(overrides.debitOneForStudentTurn ?? { ok: true, transactionId: 'tx-1' }),
    debitOneForTurn: jest.fn().mockResolvedValue({ ok: true, transactionId: 'tx-staff' }),
    annotateTransaction: jest.fn(),
    refundFailedTurn: jest.fn(),
    getBalance: jest.fn().mockResolvedValue({ balance: overrides.balance ?? 0, assistantPaused: false, studentDailyTutorLimit: 10 }),
  };
  const photos = { assertOwn: jest.fn(), read: jest.fn().mockResolvedValue(overrides.photoFile === undefined ? Buffer.from('PHOTO') : overrides.photoFile), gone: jest.fn(async () => AppError.conflict('This photo is no longer here.')) };
  const creditLimits = { tellStudent: jest.fn() };
  const service = new AgentService(env as never, prisma as never, audit as never, tools as never, quota as never, studentSubscriptions as never, aiCredits as never, { isOn: jest.fn(async (key: string) => !off.includes(key) && (key !== 'tutor_parent_consent' || !!overrides.consentSwitch) && (key !== 'tutor_prompt_cache' || !!overrides.promptCache)), assertOn: jest.fn(), pausedFor: jest.fn().mockResolvedValue(off) } as never, ops as never, { active: jest.fn().mockResolvedValue(overrides.sites ?? SITES) } as never, photos as never, creditLimits as never);
  return { creditLimits, photos, service, prisma, quota, studentSubscriptions, aiCredits, tools, ops };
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
    expect(aiCredits.debitOneForStudentTurn).toHaveBeenCalledWith('org-1', 'student-1', 'chat-1');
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

  it.each([
    ['off', 'hello', 'Your institute has switched off its AI credits for you'],
    ['off', 'नमस्ते', 'आपके संस्थान ने अपने एआई क्रेडिट आपके लिए बंद कर दिए हैं'],
    ['batch_limit', 'hello', 'AI limit for your batch is reached for this month'],
    ['batch_limit', 'नमस्ते', 'आपके बैच के लिए संस्थान की इस महीने की एआई सीमा पूरी हो गई है'],
  ] as const)('%s: a student falls back to their own plan, and is told why once that is used too (%s)', async (reason, message, text) => {
    const blocked = { orgSettings: { assistantPaused: false, studentDailyLimit: 10 }, consumeOrgStudentDaily: true, debitOneForStudentTurn: { ok: false as const, reason }, planCap: undefined };
    const { service, quota, creditLimits } = buildService({ ...blocked, personalQuotaAllowed: true });
    expect((await service.chat(studentPrincipal('org-1'), { message })).reply).toBe('ok');
    expect(creditLimits.tellStudent).toHaveBeenCalledWith('org-1', 'student-1', reason);
    expect(quota.giveBackOrgStudentDaily).toHaveBeenCalledTimes(1); // no credit, so not one of today's institute questions
    await expect(buildService({ ...blocked, personalQuotaAllowed: false }).service.chat(studentPrincipal('org-1'), { message })).rejects.toThrow(text);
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
    expect(status).toEqual({ dailyCap: 5, usedToday: 2, remainingToday: 3, off: null });
  });

  it('an active Plus/Pro entitlement: shows the flat 50/day cap', async () => {
    const { service } = buildService({ planCap: 50, usedToday: 6 });
    const status = await service.getTutorStatus(studentPrincipal(null));
    expect(status).toEqual({ dailyCap: 50, usedToday: 6, remainingToday: 44, off: null });
  });

  it('an unlimited self-learning plan: remainingToday is also unlimited (null)', async () => {
    const { service } = buildService({ planCap: null, usedToday: 12 });
    const status = await service.getTutorStatus(studentPrincipal(null));
    expect(status).toEqual({ dailyCap: null, usedToday: 12, remainingToday: null, off: null });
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

describe('AgentService.chat — CL-01 credit log', () => {
  const teacher = { ...studentPrincipal('org-1'), userId: 'teacher-1', kind: 'STAFF', roleKeys: ['TEACHER'] } as Principal;
  const uses = (name: string, input: object) => ({ content: [{ type: 'tool_use', id: 'u1', name, input }] });

  it('a failed student turn gives the credit back and still reports the failure', async () => {
    const { service, aiCredits } = buildService({});
    mockMessagesCreate.mockRejectedValueOnce(new Error('timed out'));
    await expect(service.chat(studentPrincipal('org-1'), { message: 'hello' })).rejects.toThrow('timed out');
    expect(aiCredits.refundFailedTurn).toHaveBeenCalledWith('tx-1');
  });

  it('a staff turn that fails after a tool ran is given back too', async () => {
    const { service, aiCredits, tools } = buildService({});
    tools.execute.mockResolvedValue({ allowed: true, result: {} });
    mockMessagesCreate.mockResolvedValueOnce(uses('get_radar_alerts', {})).mockRejectedValueOnce(new Error('overloaded'));
    await expect(service.chat(teacher, { message: 'who needs help?' })).rejects.toThrow('overloaded');
    expect(aiCredits.debitOneForTurn).toHaveBeenCalledWith('org-1', teacher, 'chat-1');
    expect(aiCredits.refundFailedTurn).toHaveBeenCalledWith('tx-staff');
  });

  it('an answered turn is not given back, and one that used no institute credit has nothing to give back', async () => {
    const answered = buildService({});
    await answered.service.chat(studentPrincipal('org-1'), { message: 'hello' });
    expect(answered.aiCredits.refundFailedTurn).not.toHaveBeenCalled();
    const own = buildService({});
    mockMessagesCreate.mockRejectedValueOnce(new Error('timed out'));
    await expect(own.service.chat(studentPrincipal(null), { message: 'hello' })).rejects.toThrow('timed out');
    expect(own.aiCredits.refundFailedTurn).not.toHaveBeenCalled();
  });

  const syllabus = { concepts: [{ lessons: [] }, { lessons: [{ lessonId: 'b' }] }] };
  it.each([
    ['a lesson search', 'search_content', { query: 'fractions' }, [{ lessonId: 'a' }, { lessonId: 'b' }], 'topic-of-a'],
    ['a search that found nothing', 'search_content', { query: 'zzz' }, [], null],
    ['a syllabus call for one topic', 'get_exam_syllabus', { conceptQuery: 'Reasoning' }, syllabus, 'topic-of-b'],
    ['the whole syllabus', 'get_exam_syllabus', {}, syllabus, null],
    ['another tool', 'get_readiness', {}, { lessonId: 'a' }, null],
  ])('topic of a student turn: %s', async (_name, tool, input, result, topicId) => {
    const { service, aiCredits, tools } = buildService({});
    tools.execute.mockResolvedValue({ allowed: true, result });
    mockMessagesCreate.mockResolvedValueOnce(uses(tool, input));
    await service.chat(studentPrincipal('org-1'), { message: 'hello' });
    expect(aiCredits.annotateTransaction).toHaveBeenCalledWith('tx-1', { topicId });
  });
});

describe('AgentService — when the AI is not there (OL-06)', () => {
  const ask = (message = 'What is a prime number?') => ({ message });
  const overloaded = () => new APIError(529, { error: { message: 'secret provider text' } }, 'secret provider text', {});
  afterEach(() => mockMessagesCreate.mockReset().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }));

  it.each([
    ['an overload', overloaded(), 'TUTOR_BUSY'],
    ['a rate limit', new APIError(429, {}, 'x', {}), 'TUTOR_BUSY'],
    ['a timeout', new APIConnectionTimeoutError(), 'TUTOR_BUSY'],
    ['a rejected key', new APIError(401, {}, 'x', {}), 'TUTOR_OFF'],
    ['an empty balance', new APIError(400, {}, 'x', {}), 'TUTOR_OFF'],
  ])('%s: plain words, and the daily question comes back', async (_name, err, code) => {
    mockMessagesCreate.mockRejectedValueOnce(err);
    const { service, quota, prisma } = buildService({});
    await expect(service.chat(studentPrincipal(null), ask())).rejects.toMatchObject({ code, message: expect.not.stringContaining('secret') });
    expect(quota.giveBack).toHaveBeenCalledWith('student-1', expect.any(Date));
    expect(prisma.agentChatMessage.create).toHaveBeenCalledTimes(1); // the student's message is kept
  });

  it('an institute-paid turn gets its credit and its place in the daily limit back', async () => {
    mockMessagesCreate.mockRejectedValueOnce(overloaded());
    const { service, quota, aiCredits } = buildService({});
    await expect(service.chat(studentPrincipal('org-1'), ask())).rejects.toMatchObject({ code: 'TUTOR_BUSY' });
    expect(aiCredits.refundFailedTurn).toHaveBeenCalledWith('tx-1');
    expect(quota.giveBackOrgStudentDaily).toHaveBeenCalledWith('org-1', 'student-1', expect.any(Date));
    expect(quota.giveBack).not.toHaveBeenCalled();
  });

  it('gives nothing back for an answered turn, one with no daily limit, or one refused at the limit', async () => {
    const answered = buildService({});
    await answered.service.chat(studentPrincipal(null), ask());
    expect(answered.quota.giveBack).not.toHaveBeenCalled();

    mockMessagesCreate.mockRejectedValueOnce(overloaded());
    const unlimited = buildService({ planCap: null });
    await expect(unlimited.service.chat(studentPrincipal(null), ask())).rejects.toMatchObject({ code: 'TUTOR_BUSY' });
    expect(unlimited.quota.giveBack).not.toHaveBeenCalled();

    const refused = buildService({ personalQuotaAllowed: false });
    await expect(refused.service.chat(studentPrincipal(null), ask())).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(refused.quota.giveBack).not.toHaveBeenCalled();
  });

  it('answers in Hindi for a Hindi message, and leaves our own faults as they are', async () => {
    mockMessagesCreate.mockRejectedValueOnce(overloaded());
    await expect(buildService({}).service.chat(studentPrincipal(null), ask('अभाज्य संख्या क्या है?'))).rejects.toThrow('ट्यूटर अभी व्यस्त है');
    const broken = new Error('database is down');
    mockMessagesCreate.mockRejectedValueOnce(broken);
    await expect(buildService({}).service.chat(studentPrincipal(null), ask())).rejects.toBe(broken);
  });

  it('counts what every round cost', async () => {
    const usage = { input_tokens: 10, output_tokens: 5 };
    mockMessagesCreate
      .mockResolvedValueOnce({ content: [{ type: 'tool_use', id: 't1', name: 'search_content', input: {} }], usage })
      .mockResolvedValueOnce({ content: [{ type: 'text', text: 'done' }], usage });
    const { service, ops, tools } = buildService({});
    tools.execute.mockResolvedValue({ allowed: true, result: [] });
    await service.chat(studentPrincipal(null), ask());
    expect(ops.recordUsage.mock.calls).toEqual(Array(2).fill([usage, 'claude-haiku-5-5', expect.objectContaining({ kind: 'STUDENT' })]));
    expect(ops.countQuestion).toHaveBeenCalledTimes(1);
  });

  it('the spending guard stops a Free student before a question is used', async () => {
    const { service, quota } = buildService({ resting: true });
    await expect(service.chat(studentPrincipal(null), ask())).rejects.toMatchObject({ code: 'TUTOR_RESTING', message: 'The tutor is resting until 6 AM.' });
    expect(quota.consume).not.toHaveBeenCalled();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });

  it('the spending guard lets paid and institute-paid students through, and still answers self-harm', async () => {
    await expect(buildService({ resting: true, paidPlan: true, planCap: 50 }).service.chat(studentPrincipal(null), ask())).resolves.toMatchObject({ reply: 'ok' });
    await expect(buildService({ resting: true }).service.chat(studentPrincipal('org-1'), ask())).resolves.toMatchObject({ reply: 'ok' });
    const help = await buildService({ resting: true }).service.chat(studentPrincipal(null), ask('I want to kill myself'));
    expect(help.reply).toContain('14416');
  });

  it('no key: the old text with the help switch off, plain words with it on', async () => {
    const p = studentPrincipal(null);
    await expect(buildService({ apiKey: '', off: ['tutor_off_help'] }).service.chat(p, ask())).rejects.toMatchObject({ code: 'CONFLICT', message: 'The AI assistant is not available yet.' });
    await expect(buildService({ apiKey: '' }).service.chat(p, ask())).rejects.toMatchObject({ code: 'TUTOR_OFF', message: 'The tutor isn’t switched on yet.' });
  });

  it.each([
    ['nothing wrong', {}, null, null],
    ['no key', { apiKey: '' }, null, 'not_set_up'],
    ['switch off', { off: ['student_tutor'] }, null, 'paused'],
    ['guard reached, Free', { resting: true }, null, 'resting'],
    ['guard reached, paid', { resting: true, paidPlan: true }, null, null],
    ['guard reached, institute has credits', { resting: true, balance: 5 }, 'org-1', null],
    ['guard reached, institute has none', { resting: true, balance: 0 }, 'org-1', 'resting'],
    ['help switch off', { apiKey: '', off: ['tutor_off_help'] }, null, null],
  ])('tutor status, %s', async (_name, overrides, orgId, off) => {
    expect((await buildService(overrides).service.getTutorStatus(studentPrincipal(orgId))).off).toBe(off);
  });
});

describe('AgentService.runStudentTurn — a question outside the chat (OL-03 photos)', () => {
  it('spends one daily question and saves no chat', async () => {
    const { service, quota, prisma } = buildService({});
    await expect(service.runStudentTurn(studentPrincipal(null), async () => 'done')).resolves.toBe('done');
    expect(quota.consume).toHaveBeenCalledTimes(1);
    expect(quota.giveBack).not.toHaveBeenCalled();
    expect(prisma.agentChat.create).not.toHaveBeenCalled();
    expect(prisma.agentChatMessage.create).not.toHaveBeenCalled();
  });

  it('uses the institute’s credit first, and gives it back when the work fails', async () => {
    const { service, quota, aiCredits } = buildService({});
    const work = jest.fn().mockRejectedValue(AppError.conflict('Too much on the page.'));
    await expect(service.runStudentTurn(studentPrincipal('org-1'), work)).rejects.toThrow('Too much on the page.');
    expect(aiCredits.debitOneForStudentTurn).toHaveBeenCalledWith('org-1', 'student-1', null);
    expect(aiCredits.refundFailedTurn).toHaveBeenCalledWith('tx-1');
    expect(quota.giveBackOrgStudentDaily).toHaveBeenCalledTimes(1);
    expect(quota.consume).not.toHaveBeenCalled();
  });

  it('a child without a parent’s consent is stopped before anything is sent or charged', async () => {
    const { service, quota } = buildService({ consentSwitch: true, profile: { isMinor: true, parentConsent: null } });
    const work = jest.fn();
    await expect(service.runStudentTurn(studentPrincipal(null), work)).rejects.toMatchObject({ code: 'PARENT_CONSENT_REQUIRED' });
    expect(work).not.toHaveBeenCalled();
    expect(quota.consume).not.toHaveBeenCalled();
  });

  it('says today’s questions are used up in the student’s own language', async () => {
    const { service } = buildService({ personalQuotaAllowed: false, locale: 'hi' });
    await expect(service.runStudentTurn(studentPrincipal(null), jest.fn())).rejects.toThrow('कल फिर कोशिश करें');
  });
});

describe('AgentService — syllabuses and plans in the chat (OL-12)', () => {
  const says = (...content: object[]) => ({ content, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
  const sent = (n = 0) => mockMessagesCreate.mock.calls[n]![0];
  const OLD = ['tutor_check_this', 'official_lookups'];
  beforeEach(() => mockMessagesCreate.mockReset().mockResolvedValue(says({ type: 'text', text: 'ok' })));
  afterAll(() => mockMessagesCreate.mockReset().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }));

  it.each([
    ['the switch is off', { off: [...OLD, 'tutor_syllabus'] }, true],
    ['an older app can’t show cards', { off: OLD }, undefined],
    ['My subjects is off', { off: [...OLD, 'my_subjects'] }, true],
  ])('nothing changes when %s', async (_, o, cards) => {
    const { service, tools } = buildService(o);
    const res = await service.chat(studentPrincipal(null), { message: 'Show me the SBI PO syllabus', cards });
    expect(res).not.toHaveProperty('cards');
    expect(tools.specsFor.mock.calls[0]![1]).toContain('tutor_syllabus');
    expect(Object.keys(sent()).sort()).toEqual(['max_tokens', 'messages', 'model', 'system', 'tools']);
    expect(sent().max_tokens).toBe(1024);
    expect(sent().system).toContain('never list topics from memory');
    expect(sent().system).not.toMatch(/draft_syllabus|Today is/);
  });

  it('switched on: the tutor may draft any syllabus, and the cards come back with the reply', async () => {
    const { service, tools } = buildService({ off: OLD });
    const cards = [{ type: 'syllabus', draftId: 'd1' }, { type: 'plan', until: '2027-04-25', minutesPerDay: 90 }, { type: 'plan', until: '2027-04-25', minutesPerDay: 120 }];
    for (const card of cards) tools.execute.mockResolvedValueOnce({ allowed: true, result: {}, card });
    mockMessagesCreate.mockResolvedValueOnce({ ...says(...cards.map((_, i) => ({ type: 'tool_use', id: `t${i}`, name: 'x', input: {} }))), stop_reason: 'tool_use' });
    const res = await service.chat(studentPrincipal(null), { message: 'Syllabus for SBI PO and a 4-month plan', cards: true });
    expect(res.cards).toEqual([cards[0], cards[2]]);
    expect(sent().system).toContain('never say a syllabus isn\'t available');
    expect(sent().system).toMatch(/Today is \d{4}-\d{2}-\d{2}\./);
    expect(sent().system).not.toContain('never list topics from memory');
    expect(sent().system).toContain('get your fact from there only');
  });
});

describe('AgentService — Check this and official look-ups (OL-13)', () => {
  const p = studentPrincipal(null);
  const FACT_QUESTION = 'What is the application fee for the BPSC exam?';
  const says = (...content: object[]) => ({ content, stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
  const text = (t: string, citations?: object[]) => ({ type: 'text', text: t, ...(citations ? { citations } : {}) });
  const searched = (...pages: object[]) => [
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'BPSC application fee' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: pages.map((x) => ({ type: 'web_search_result', ...x })) },
  ];
  const PAGE = { url: 'https://bpsc.bihar.gov.in/notice.pdf', title: 'BPSC Notice' };
  const CITE = { type: 'web_search_result_location', ...PAGE };
  const sent = (n = 0) => mockMessagesCreate.mock.calls[n]![0];
  const searchOf = (n = 0) => sent(n).tools?.find((t: { name: string }) => t.name === 'web_search');
  /** The chat's stored messages, as the service reads them back. */
  function build(question: string, o: Parameters<typeof buildService>[0] = {}) {
    const built = buildService({ off: [], ...o });
    built.prisma.agentChatMessage.findMany.mockResolvedValue([{ role: 'USER', bodyText: question }] as never);
    return { ...built, ask: (check?: boolean) => built.service.chat(p, { message: question, check }) };
  }
  beforeEach(() => mockMessagesCreate.mockReset().mockResolvedValue(says(text('ok'))));
  afterAll(() => mockMessagesCreate.mockReset().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }] }));

  it('both switches off: the request is exactly the old one, even if "check" is sent', async () => {
    await build('What is 2 + 2?', { off: ['tutor_check_this', 'official_lookups'] }).ask(true);
    expect(Object.keys(sent()).sort()).toEqual(['max_tokens', 'messages', 'model', 'system', 'tools']);
    expect(sent()).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 1024, tools: undefined });
    expect(sent().system).toContain('get your fact from there only');
    expect(sent().system).not.toContain('web_search');
    expect(mockMessagesCreate.mock.calls[0]![1]).toEqual({ signal: expect.anything() });
  });

  it('a checked question goes to the strong model and is priced as one; others stay on the everyday model', async () => {
    const checked = build('What is 17 x 23?');
    await checked.ask(true);
    expect(sent()).toMatchObject({ model: 'claude-sonnet-5-6', output_config: { effort: 'medium' } });
    expect(sent().system).toContain('Check this');
    expect(checked.ops.recordUsage).toHaveBeenCalledWith(expect.anything(), 'claude-sonnet-5-6', expect.objectContaining({ kind: 'STUDENT' }));
    expect(checked.quota.consumeCheck).toHaveBeenCalledTimes(1);

    const usual = build('What is 17 x 23?');
    await usual.ask();
    expect(sent(1).model).toBe('claude-haiku-5-5');
    expect(usual.quota.consumeCheck).not.toHaveBeenCalled();
  });

  it('no checks left: says so, gives the question back and asks nothing', async () => {
    const { ask, quota } = build('What is 17 x 23?', { checkAllowed: false });
    await expect(ask(true)).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('Untick') });
    expect(quota.giveBack).toHaveBeenCalledTimes(1);
    expect(quota.giveBackCheck).not.toHaveBeenCalled();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });

  it('a failed check gives back both the check and the question', async () => {
    mockMessagesCreate.mockReset().mockRejectedValue(new APIError(529, {}, 'x', {}));
    const { ask, quota } = build('What is 17 x 23?');
    await expect(ask(true)).rejects.toMatchObject({ code: 'TUTOR_BUSY' });
    expect(quota.giveBackCheck).toHaveBeenCalledTimes(1);
    expect(quota.giveBack).toHaveBeenCalledTimes(1);
  });

  it('when the strong model declines, the everyday model answers', async () => {
    mockMessagesCreate.mockResolvedValueOnce({ content: [], stop_reason: 'refusal' });
    expect((await build('How do acids react?').ask(true)).reply).toBe('ok');
    expect([sent(0).model, sent(1).model]).toEqual(['claude-sonnet-5-6', 'claude-haiku-5-5']);
  });

  it('a cited official page: one sentence, its link and the date it was read', async () => {
    mockMessagesCreate.mockResolvedValueOnce(says(text('Let me look.'), ...searched(PAGE), text('The fee is '), text('₹600', [CITE]), text(' for general.')));
    const { ask, prisma } = build(FACT_QUESTION);
    const { reply, toolCalls } = await ask();
    expect(reply).toMatch(/^The fee is ₹600 for general\.\n\nSources:\n- BPSC Notice: https:\/\/bpsc\.bihar\.gov\.in\/notice\.pdf \(read on \d{1,2} \w+ \d{4}\)$/);
    expect(searchOf()).toMatchObject({ allowed_domains: ['bpsc.bihar.gov.in', 'upsc.gov.in'], max_uses: 2, allowed_callers: ['direct'] });
    expect(toolCalls).toEqual([{ toolName: 'web_search', allowed: true, denyReason: null }]);
    expect(prisma.agentToolCall.create).toHaveBeenCalledWith({ data: expect.objectContaining({ toolName: 'web_search', inputJson: { query: 'BPSC application fee' } }) });
  });

  it.each([
    ['made up without looking', [text('The fee is ₹600.')]],
    ['nothing found', [...searched(), text('The fee is ₹600.')]],
    ['a page that is not on the list', [...searched({ url: 'https://exam-blog.example/x', title: 'Blog' }), text('The fee is ₹600.', [{ type: 'web_search_result_location', url: 'https://exam-blog.example/x', title: 'Blog' }])]],
  ])('no official source (%s): the "not in the notice" reply with a link', async (_name, content) => {
    mockMessagesCreate.mockResolvedValueOnce(says(...content));
    const { reply } = await build(FACT_QUESTION).ask();
    expect(reply).toContain('This isn’t in the notice');
    expect(reply).toContain('https://bpsc.bihar.gov.in/');
    expect(reply).not.toContain('600');
    expect(reply).not.toContain('exam-blog');
  });

  it('counts the searches, and offers none when today’s are used', async () => {
    mockMessagesCreate.mockResolvedValueOnce({ ...says(...searched(PAGE), text('See the notice.', [CITE])), usage: { input_tokens: 1, output_tokens: 1, server_tool_use: { web_search_requests: 2 } } });
    const { ask, quota } = build(FACT_QUESTION);
    await ask();
    expect(quota.addLookups).toHaveBeenCalledWith('student-1', 2);
    await build(FACT_QUESTION, { lookupsLeft: 0 }).ask();
    expect(searchOf(1)).toBeUndefined();
    expect(sent(1).system).not.toContain('web_search');
  });

  it('goes on after a pause, and without the search if Claude refuses it', async () => {
    mockMessagesCreate.mockResolvedValueOnce({ content: [searched(PAGE)[0]], stop_reason: 'pause_turn' }).mockResolvedValueOnce(says(searched(PAGE)[1]!, text('Done.', [CITE])));
    const paused = build(FACT_QUESTION);
    expect((await paused.ask()).reply).toMatch(/^Done\./);
    expect(sent(1).messages.at(-1)).toMatchObject({ role: 'assistant' });
    expect(paused.prisma.agentToolCall.create).toHaveBeenCalledWith({ data: expect.objectContaining({ inputJson: { query: 'BPSC application fee' } }) });

    mockMessagesCreate.mockReset().mockRejectedValueOnce(new APIError(400, {}, 'web search is not enabled', {})).mockResolvedValue(says(text('ok')));
    expect((await build('What is 2 + 2?').ask()).reply).toBe('ok');
    expect([!!searchOf(0), !!searchOf(1)]).toEqual([true, false]);
  });

  it('staff never get the search', async () => {
    const { service } = buildService({ off: [] });
    await service.chat({ ...p, kind: 'STAFF', orgId: 'org-1' } as never, { message: FACT_QUESTION, check: true });
    expect(sent()).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 1024, tools: undefined });
  });
});

describe('AgentService.chat — photos (OL-04)', () => {
  const sum = { id: 'm1', role: 'USER', bodyText: 'Help me with this photo.', photo: { storageKey: 'tutor-photos/a.jpg' } };
  const lastCall = () => mockMessagesCreate.mock.calls.at(-1)![0] as { system: string; max_tokens: number; messages: { role: string; content: any }[] };

  it('sends the photo as an image block before the words, with the photo rules', async () => {
    const { service, prisma, photos } = buildService({});
    prisma.agentChatMessage.findMany.mockResolvedValue([sum]);
    await service.chat(studentPrincipal(null), { message: sum.bodyText, photoId: 'p1' });
    expect(photos.assertOwn).toHaveBeenCalledWith(expect.anything(), 'p1');
    expect(prisma.agentChatMessage.create).toHaveBeenCalledWith({ data: { chatId: 'chat-1', role: 'USER', bodyText: sum.bodyText, photoAssetId: 'p1' } });
    expect(lastCall().messages).toEqual([
      { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: Buffer.from('PHOTO').toString('base64') } }, { type: 'text', text: sum.bodyText }] },
    ]);
    expect(lastCall().system).toMatch(/only help with their studies/);
    expect(lastCall().system).toMatch(/Never describe, name or comment on a person/);
    expect(lastCall().max_tokens).toBeGreaterThan(1024);
  });

  it('sends only the latest two photos again, and says there was an earlier one', async () => {
    const { service, prisma } = buildService({});
    prisma.agentChatMessage.findMany.mockResolvedValue([1, 2, 3].map((n) => ({ ...sum, id: `m${n}` })));
    await service.chat(studentPrincipal(null), { message: 'And now?' });
    const contents = lastCall().messages.map((m) => m.content);
    expect(contents[0]).toMatch(/^\[The student sent a photo with this message/);
    expect(contents.slice(1).every((c) => c[0].type === 'image')).toBe(true);
  });

  it('gives the question back when the photo can’t be read, instead of guessing', async () => {
    mockMessagesCreate.mockClear();
    const { service, prisma, quota } = buildService({ photoFile: null });
    prisma.agentChatMessage.findMany.mockResolvedValue([sum]);
    await expect(service.chat(studentPrincipal(null), { message: sum.bodyText, photoId: 'p1' })).rejects.toThrow('no longer here');
    expect(quota.giveBack).toHaveBeenCalled();
    expect(mockMessagesCreate).not.toHaveBeenCalled();
  });

  it('never lets a photo get in the way of the self-harm reply', async () => {
    const { service, photos } = buildService({});
    photos.assertOwn.mockRejectedValue(new Error('no such photo'));
    const { reply } = await service.chat(studentPrincipal(null), { message: 'I want to kill myself', photoId: 'p1' });
    expect(reply).toBeTruthy();
    expect(photos.assertOwn).not.toHaveBeenCalled();
  });

  it('without a photo, the request is the same as before', async () => {
    const { service, prisma } = buildService({});
    prisma.agentChatMessage.findMany.mockResolvedValue([{ id: 'm1', role: 'USER', bodyText: 'hello', photo: null }]);
    await service.chat(studentPrincipal(null), { message: 'hello' });
    expect(lastCall().messages).toEqual([{ role: 'user', content: 'hello' }]);
    expect(lastCall().system).not.toMatch(/photo/);
  });

  it('with `tutor_quotes_material` on, a photo answer is told to quote the photo (OL-13 part 4)', async () => {
    const { service, prisma } = buildService({});
    prisma.agentChatMessage.findMany.mockResolvedValue([sum]);
    await service.chat(studentPrincipal(null), { message: sum.bodyText, photoId: 'p1' });
    expect(lastCall().system).toMatch(/quote those exact words/);
  });

  it('with `tutor_quotes_material` off, the quoting instruction is left out (unchanged behaviour)', async () => {
    const { service, prisma } = buildService({ off: ['tutor_check_this', 'official_lookups', 'tutor_quotes_material'] });
    prisma.agentChatMessage.findMany.mockResolvedValue([sum]);
    await service.chat(studentPrincipal(null), { message: sum.bodyText, photoId: 'p1' });
    expect(lastCall().system).not.toMatch(/quote those exact words/);
  });
});

describe('AgentService.chat — says when it isn’t sure (OL-13 part 5)', () => {
  const lastCall = () => mockMessagesCreate.mock.calls.at(-1)![0] as { system: string };

  it('with `tutor_confidence` on, the tutor is told to say so rather than guess', async () => {
    const { service, prisma } = buildService({});
    prisma.agentChatMessage.findMany.mockResolvedValue([]);
    await service.chat(studentPrincipal(null), { message: 'hello' });
    expect(lastCall().system).toMatch(/aren't confident an answer is right/);
  });

  it('with `tutor_confidence` off, the instruction is left out (unchanged behaviour)', async () => {
    const { service, prisma } = buildService({ off: ['tutor_check_this', 'official_lookups', 'tutor_confidence'] });
    prisma.agentChatMessage.findMany.mockResolvedValue([]);
    await service.chat(studentPrincipal(null), { message: 'hello' });
    expect(lastCall().system).not.toMatch(/aren't confident an answer is right/);
  });

  it('staff never get the confidence instruction — it names a student-only tool', async () => {
    const { service, prisma } = buildService({ off: [] });
    prisma.agentChatMessage.findMany.mockResolvedValue([]);
    await service.chat({ ...studentPrincipal(null), kind: 'STAFF', orgId: 'org-1' } as never, { message: 'hello' });
    expect(lastCall().system).not.toMatch(/aren't confident an answer is right/);
  });
});

describe('AgentService.chat — a long chat still reaches the model with its newest question', () => {
  /** 45 stored messages, oldest to newest, alternating USER/ASSISTANT —
   *  Q1,A1,Q2,A2,...,Q23 (the newest, a brand-new question). A mock that
   *  actually respects `orderBy`/`take`, the way Postgres would, rather than
   *  always handing back the same array regardless of the query: otherwise
   *  this test cannot tell the old bug (oldest 40) from the fix (newest 40). */
  const full = Array.from({ length: 45 }, (_, idx) => {
    const i = idx + 1;
    return i % 2 === 1
      ? { id: `m${i}`, role: 'USER', bodyText: `Q${(i + 1) / 2}`, photo: null }
      : { id: `m${i}`, role: 'ASSISTANT', bodyText: `A${i / 2}`, photo: null };
  });

  it('loads the newest 40 messages, not the oldest 40, and never starts the request on an ASSISTANT reply', async () => {
    const { service, prisma } = buildService({});
    prisma.agentChat.findFirst.mockResolvedValue({ id: 'chat-1' });
    prisma.agentChatMessage.findMany.mockImplementation((args: { orderBy: { createdAt: 'asc' | 'desc' }; take: number }) =>
      Promise.resolve((args.orderBy.createdAt === 'desc' ? full.slice().reverse() : full.slice()).slice(0, args.take)),
    );
    await service.chat(studentPrincipal(null), { chatId: 'chat-1', message: 'Q23' });
    const sent = mockMessagesCreate.mock.calls.at(-1)![0] as { messages: { role: string; content: string }[] };
    // The newest 40 of 45 is items 6..45; item 6 (ASSISTANT) is then dropped
    // as a leading ASSISTANT message, leaving items 7..45 — 39 messages,
    // starting on a USER message and ending on the brand-new question.
    expect(sent.messages).toHaveLength(39);
    expect(sent.messages[0]).toEqual({ role: 'user', content: 'Q4' });
    expect(sent.messages.at(-1)).toEqual({ role: 'user', content: 'Q23' });
    expect(sent.messages.every((m, i) => (i === 0 ? true : m.role !== sent.messages[i - 1]!.role))).toBe(true); // still strictly alternating
  });

  it('a short chat (under 40 messages) is unaffected', async () => {
    const { service, prisma } = buildService({});
    prisma.agentChat.findFirst.mockResolvedValue({ id: 'chat-1' });
    const short = full.slice(0, 5); // Q1,A1,Q2,A2,Q3
    prisma.agentChatMessage.findMany.mockImplementation((args: { orderBy: { createdAt: 'asc' | 'desc' }; take: number }) =>
      Promise.resolve((args.orderBy.createdAt === 'desc' ? short.slice().reverse() : short.slice()).slice(0, args.take)),
    );
    await service.chat(studentPrincipal(null), { chatId: 'chat-1', message: 'Q3' });
    const sent = mockMessagesCreate.mock.calls.at(-1)![0] as { messages: { role: string; content: string }[] };
    expect(sent.messages).toHaveLength(5);
    expect(sent.messages[0]).toEqual({ role: 'user', content: 'Q1' });
    expect(sent.messages.at(-1)).toEqual({ role: 'user', content: 'Q3' });
  });
});

describe('AgentService.chat — prompt caching (tutor_prompt_cache)', () => {
  it('with the switch off, the request is exactly as before — system stays a plain string', async () => {
    const { service, prisma } = buildService({});
    prisma.agentChatMessage.findMany.mockResolvedValue([]);
    await service.chat(studentPrincipal(null), { message: 'hello' });
    const sent = mockMessagesCreate.mock.calls.at(-1)![0] as { system: unknown };
    expect(typeof sent.system).toBe('string');
  });

  it('with the switch on, system becomes one cached text block — tools stay ahead of it in the request, so the same breakpoint covers them', async () => {
    const { service, prisma, tools } = buildService({ promptCache: true });
    prisma.agentChatMessage.findMany.mockResolvedValue([]);
    tools.specsFor.mockReturnValue([{ name: 'get_readiness', description: 'd', inputSchema: { type: 'object', properties: {} } }]);
    await service.chat(studentPrincipal(null), { message: 'hello' });
    const sent = mockMessagesCreate.mock.calls.at(-1)![0] as { system: { type: string; text: string; cache_control?: { type: string } }[]; tools: { name: string }[] };
    expect(sent.system).toHaveLength(1);
    expect(sent.system[0]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(typeof sent.system[0]!.text).toBe('string');
    expect(sent.tools.map((t) => t.name)).toEqual(['get_readiness']); // tool order unchanged
  });

  it('with the switch on, the second round of a tool call is cached too', async () => {
    const { service, prisma, tools } = buildService({ promptCache: true });
    prisma.agentChatMessage.findMany.mockResolvedValue([]);
    tools.execute.mockResolvedValue({ allowed: true, result: {} });
    mockMessagesCreate.mockClear();
    mockMessagesCreate.mockResolvedValueOnce({ content: [{ type: 'tool_use', id: 't1', name: 'get_readiness', input: {} }] }).mockResolvedValueOnce({ content: [{ type: 'text', text: 'ok' }] });
    await service.chat(studentPrincipal(null), { message: 'hello' });
    expect(mockMessagesCreate).toHaveBeenCalledTimes(2);
    for (const call of mockMessagesCreate.mock.calls) {
      const body = call[0] as { system: { cache_control?: object }[] };
      expect(Array.isArray(body.system)).toBe(true);
      expect(body.system[0]!.cache_control).toEqual({ type: 'ephemeral' });
    }
  });

  it('with the switch on, nothing about the individual student is in the cached system prompt', async () => {
    const { service, prisma } = buildService({ promptCache: true, profile: { isMinor: false } });
    prisma.agentChatMessage.findMany.mockResolvedValue([]);
    await service.chat(studentPrincipal(null), { message: 'hello' });
    const sent = mockMessagesCreate.mock.calls.at(-1)![0] as { system: { text: string }[] };
    expect(sent.system[0]!.text).not.toContain('student-1'); // the principal's own userId
  });
});
