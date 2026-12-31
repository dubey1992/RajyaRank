import type { Principal } from '@rajyarank/auth';
import { CurrentAffairsDraftService } from './current-affairs-draft.service';

jest.mock('./claude-client', () => ({
  ...jest.requireActual('./claude-client'),
  createClaudeClient: jest.fn(),
}));
import { createClaudeClient } from './claude-client';

const staff = { userId: 'admin1', kind: 'STAFF', orgId: null } as unknown as Principal;
const reply = (data: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const QUESTION = { questionHi: 'सवाल', questionEn: 'Question', options: [{ hi: 'अ', en: 'A' }, { hi: 'ब', en: 'B' }, { hi: 'स', en: 'C' }, { hi: 'द', en: 'D' }], correctIndex: 0, explanationHi: 'व्याख्या', explanationEn: 'Explanation' };
const DRAFT = {
  titleHi: 'नई योजना शुरू', titleEn: 'New scheme launched',
  bodyHi: 'सरकार ने एक नई योजना शुरू की।', bodyEn: 'The government launched a new scheme.',
  category: 'Schemes', source: 'PIB press release, 30 Dec 2026',
  quiz: Array(5).fill(QUESTION),
};

function build(answer: unknown, { sites = [{ domain: 'pib.gov.in', nameHi: 'पीआईबी', nameEn: 'PIB' }], noClient = false }: { sites?: { domain: string; nameHi: string; nameEn: string }[]; noClient?: boolean } = {}) {
  const create = jest.fn(async (_body: Record<string, unknown>, _opts: unknown) => answer);
  (createClaudeClient as jest.Mock).mockReturnValue(noClient ? null : { messages: { create } });
  const prisma = { currentAffair: { create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'ca1', createdAt: new Date('2026-12-31T00:00:00Z'), updatedAt: new Date('2026-12-31T00:00:00Z'), publishedAt: null, correctionReason: null, ...data })) } };
  const features = { assertOn: jest.fn() };
  const siteService = { active: jest.fn(async () => sites) };
  const ops = { recordUsage: jest.fn() };
  const audit = { record: jest.fn() };
  const service = new CurrentAffairsDraftService(
    { ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never,
    prisma as never,
    features as never,
    siteService as never,
    ops as never,
    audit as never,
  );
  return { service, create, prisma, features, siteService, ops, audit };
}

it('drafts one current-affairs item with its 5-question quiz, from the official-sites allowlist', async () => {
  const { service, create, prisma, ops, audit } = build(reply(DRAFT));
  const result = await service.generate(staff, '2026-12-31');
  expect(result).toMatchObject({ titleHi: DRAFT.titleHi, titleEn: DRAFT.titleEn, category: 'Schemes', source: DRAFT.source, status: 'DRAFT', draftedByAi: true, scope: 'NATIONAL' });
  expect(result.quiz).toHaveLength(5);
  expect(prisma.currentAffair.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ status: 'DRAFT', createdBy: 'admin1', draftedByAi: true, quiz: DRAFT.quiz, scope: 'NATIONAL' }),
  });
  expect(create.mock.calls[0]![0]).toMatchObject({ model: 'claude-sonnet-5-6' });
  expect((create.mock.calls[0]![0] as { tools: unknown[] }).tools[0]).toMatchObject({ name: 'web_search', allowed_domains: ['pib.gov.in'] });
  expect(ops.recordUsage).toHaveBeenCalledWith({}, 'claude-sonnet-5-6', staff);
  expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'current_affair.ai_drafted', actorUserId: 'admin1' }));
});

it('is refused with the feature switch off, before any Claude call', async () => {
  const { service, features, create } = build(reply(DRAFT));
  features.assertOn.mockRejectedValue(new Error('FEATURE_PAUSED'));
  await expect(service.generate(staff)).rejects.toThrow('FEATURE_PAUSED');
  expect(create).not.toHaveBeenCalled();
});

it('is refused when no official site is on the allowlist yet', async () => {
  const { service, create } = build(reply(DRAFT), { sites: [] });
  await expect(service.generate(staff)).rejects.toThrow(/official sites/i);
  expect(create).not.toHaveBeenCalled();
});

it('is refused with no Claude client configured, nothing saved', async () => {
  const { service, prisma } = build(reply(DRAFT), { noClient: true });
  await expect(service.generate(staff)).rejects.toThrow(/available/i);
  expect(prisma.currentAffair.create).not.toHaveBeenCalled();
});

it('an unusable reply is refused, nothing saved — same "nothing worth keeping yet" rule as AU-07', async () => {
  const { service, prisma } = build(reply('not json'));
  await expect(service.generate(staff)).rejects.toThrow(/unusable/i);
  expect(prisma.currentAffair.create).not.toHaveBeenCalled();
});

it('a reply with the wrong number of quiz questions is refused, nothing saved', async () => {
  const { service, prisma } = build(reply({ ...DRAFT, quiz: [QUESTION, QUESTION] }));
  await expect(service.generate(staff)).rejects.toThrow(/unusable/i);
  expect(prisma.currentAffair.create).not.toHaveBeenCalled();
});

it('a Claude call that throws is refused, nothing saved', async () => {
  const { service, prisma } = build(reply(DRAFT));
  (createClaudeClient as jest.Mock).mockReturnValue({ messages: { create: jest.fn().mockRejectedValue(new Error('network down')) } });
  const service2 = new CurrentAffairsDraftService(
    { ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never,
    prisma as never,
    { assertOn: jest.fn() } as never,
    { active: jest.fn(async () => [{ domain: 'pib.gov.in', nameHi: 'पीआईबी', nameEn: 'PIB' }]) } as never,
    { recordUsage: jest.fn() } as never,
    { record: jest.fn() } as never,
  );
  await expect(service2.generate(staff)).rejects.toThrow(/minute/i);
  expect(prisma.currentAffair.create).not.toHaveBeenCalled();
  void service;
});
