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
  apiKey?: string;
  resting?: boolean;
  paidPlan?: boolean;
  off?: string[];
  balance?: number;
}) {
  const off = overrides.off ?? [];
  const env = { ANTHROPIC_API_KEY: overrides.apiKey ?? 'test-key', ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5' };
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
    giveBackOrgStudentDaily: jest.fn().mockResolvedValue(undefined),
  };
  const studentSubscriptions = { getActiveDailyTutorCap: jest.fn().mockResolvedValue(overrides.planCap === undefined ? undefined : overrides.planCap), hasPaidTutorPlan: jest.fn().mockResolvedValue(overrides.paidPlan ?? false) };
  const ops = { isResting: jest.fn().mockResolvedValue(overrides.resting ?? false), recordUsage: jest.fn() };
  const aiCredits = {
    getStudentTutorSettings: jest.fn().mockResolvedValue(overrides.orgSettings ?? { assistantPaused: false, studentDailyLimit: 10 }),
    debitOneForStudentTurn: jest.fn().mockResolvedValue(overrides.debitOneForStudentTurn ?? { ok: true, transactionId: 'tx-1' }),
    debitOneForTurn: jest.fn().mockResolvedValue({ ok: true, transactionId: 'tx-staff' }),
    annotateTransaction: jest.fn(),
    refundFailedTurn: jest.fn(),
    getBalance: jest.fn().mockResolvedValue({ balance: overrides.balance ?? 0, assistantPaused: false, studentDailyTutorLimit: 10 }),
  };
  const service = new AgentService(env as never, prisma as never, audit as never, tools as never, quota as never, studentSubscriptions as never, aiCredits as never, { isOn: jest.fn(async (key: string) => !off.includes(key) && (key !== 'tutor_parent_consent' || !!overrides.consentSwitch)), assertOn: jest.fn(), pausedFor: jest.fn().mockResolvedValue(off) } as never, ops as never);
  return { service, prisma, quota, studentSubscriptions, aiCredits, tools, ops };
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
    expect(ops.recordUsage.mock.calls).toEqual([[usage], [usage]]);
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
