import type { Principal } from '@rajyarank/auth';
import { ExamNoticeDraftService } from './exam-notice-draft.service';

jest.mock('./claude-client', () => ({
  ...jest.requireActual('./claude-client'),
  createClaudeClient: jest.fn(),
}));
import { createClaudeClient } from './claude-client';

const staff = { userId: 'admin1', kind: 'STAFF', orgId: null } as unknown as Principal;
const reply = (data: unknown, stop_reason = 'end_turn') => ({ stop_reason, usage: {}, content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] });
const EXAM = { id: 'exam1', code: 'BPSC_CCE', nameEn: 'Combined Competitive Examination (CCE)', nameHi: 'संयुक्त प्रतियोगिता परीक्षा (सीसीई)' };
const DRAFT = {
  hasUpdate: true,
  noticeNumber: 'BPSC/2027/14',
  publishedDate: '2027-01-14',
  titleHi: 'आवेदन तिथि बढ़ी', titleEn: 'Application window extended',
  bodyHi: 'आयोग ने आवेदन की अंतिम तिथि बढ़ा दी है।', bodyEn: 'The commission extended the last date to apply.',
  sourceUrl: 'https://bpsc.bihar.gov.in/notice/14',
  proposedApplicationDeadline: '2027-02-01',
};

function build(answer: unknown, { sites = [{ domain: 'bpsc.bihar.gov.in', nameHi: 'बीपीएससी', nameEn: 'BPSC' }], noClient = false, existing = [] as unknown[] }: { sites?: { domain: string; nameHi: string; nameEn: string }[]; noClient?: boolean; existing?: unknown[] } = {}) {
  const create = jest.fn(async (_body: Record<string, unknown>, _opts: unknown) => answer);
  (createClaudeClient as jest.Mock).mockReturnValue(noClient ? null : { messages: { create } });
  const prisma = {
    exam: { findUnique: jest.fn(async () => EXAM) },
    officialNotice: {
      findMany: jest.fn(async () => existing),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'notice1', createdAt: new Date('2027-01-14T00:00:00Z'), updatedAt: new Date('2027-01-14T00:00:00Z'),
        publishedAt: null, correctionReason: null, sourceAssetId: null, syllabusVersionTag: null,
        minAge: null, maxAge: null, eligibleQualifications: [], eligibleCategories: [],
        exam: { nameHi: EXAM.nameHi, nameEn: EXAM.nameEn }, ...data,
      })),
    },
  };
  const features = { assertOn: jest.fn() };
  const siteService = { active: jest.fn(async () => sites) };
  const ops = { recordUsage: jest.fn() };
  const audit = { record: jest.fn() };
  const service = new ExamNoticeDraftService(
    { ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never,
    prisma as never,
    features as never,
    siteService as never,
    ops as never,
    audit as never,
  );
  return { service, create, prisma, features, siteService, ops, audit };
}

it('drafts a new official notice for the exam, from the official-sites allowlist', async () => {
  const { service, create, prisma, ops, audit } = build(reply(DRAFT));
  const result = await service.generate(staff, 'exam1');
  expect(result).toMatchObject({ titleHi: DRAFT.titleHi, titleEn: DRAFT.titleEn, sourceUrl: DRAFT.sourceUrl, status: 'DRAFT', draftedByAi: true, examId: 'exam1' });
  expect(prisma.officialNotice.create).toHaveBeenCalledWith({
    data: expect.objectContaining({ examId: 'exam1', status: 'DRAFT', createdBy: 'admin1', draftedByAi: true, affectedConceptIds: [] }),
    include: { exam: { select: { nameHi: true, nameEn: true } } },
  });
  // Eligibility fields are never set by the AI draft — left at their
  // not-restricted defaults (empty arrays / absent), for staff to fill in.
  expect(prisma.officialNotice.create.mock.calls[0]![0].data).not.toHaveProperty('minAge');
  expect(prisma.officialNotice.create.mock.calls[0]![0].data).toMatchObject({ eligibleQualifications: [], eligibleCategories: [] });
  expect(create.mock.calls[0]![0]).toMatchObject({ model: 'claude-sonnet-5-6' });
  expect((create.mock.calls[0]![0] as { tools: unknown[] }).tools[0]).toMatchObject({ name: 'web_search', allowed_domains: ['bpsc.bihar.gov.in'] });
  expect(ops.recordUsage).toHaveBeenCalledWith({}, 'claude-sonnet-5-6', staff);
  expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'official_notice.ai_drafted', actorUserId: 'admin1' }));
});

it('is refused with the feature switch off, before any Claude call', async () => {
  const { service, features, create } = build(reply(DRAFT));
  features.assertOn.mockRejectedValue(new Error('FEATURE_PAUSED'));
  await expect(service.generate(staff, 'exam1')).rejects.toThrow('FEATURE_PAUSED');
  expect(create).not.toHaveBeenCalled();
});

it('is refused when the exam does not exist, before any Claude call', async () => {
  const { service, prisma, create } = build(reply(DRAFT));
  prisma.exam.findUnique.mockResolvedValue(null as never);
  await expect(service.generate(staff, 'missing')).rejects.toThrow(/exam/i);
  expect(create).not.toHaveBeenCalled();
});

it('is refused when no official site is on the allowlist yet', async () => {
  const { service, create } = build(reply(DRAFT), { sites: [] });
  await expect(service.generate(staff, 'exam1')).rejects.toThrow(/official sites/i);
  expect(create).not.toHaveBeenCalled();
});

it('is refused with no Claude client configured, nothing saved', async () => {
  const { service, prisma } = build(reply(DRAFT), { noClient: true });
  await expect(service.generate(staff, 'exam1')).rejects.toThrow(/available/i);
  expect(prisma.officialNotice.create).not.toHaveBeenCalled();
});

it('nothing genuinely new found — refused, nothing saved', async () => {
  const { service, prisma } = build(reply({ ...DRAFT, hasUpdate: false }));
  await expect(service.generate(staff, 'exam1')).rejects.toThrow(/no new notice/i);
  expect(prisma.officialNotice.create).not.toHaveBeenCalled();
});

it('an unusable reply is refused, nothing saved', async () => {
  const { service, prisma } = build(reply('not json'));
  await expect(service.generate(staff, 'exam1')).rejects.toThrow(/unusable/i);
  expect(prisma.officialNotice.create).not.toHaveBeenCalled();
});

it('a source outside the official allowlist is refused, nothing saved', async () => {
  const { service, prisma } = build(reply({ ...DRAFT, sourceUrl: 'https://some-random-blog.example/post' }));
  await expect(service.generate(staff, 'exam1')).rejects.toThrow(/official site/i);
  expect(prisma.officialNotice.create).not.toHaveBeenCalled();
});

it('passes already-covered notices to the model, to discourage a duplicate draft', async () => {
  const { service, create } = build(reply(DRAFT), { existing: [{ noticeNumber: 'BPSC/2026/9', titleEn: 'Admit card released', publishedDate: new Date('2026-12-01') }] });
  await service.generate(staff, 'exam1');
  const userMessage = (create.mock.calls[0]![0] as { messages: { content: string }[] }).messages[0]!.content;
  expect(userMessage).toContain('BPSC/2026/9');
  expect(userMessage).toContain('Admit card released');
});

it('a Claude call that throws is refused, nothing saved', async () => {
  const { service, prisma } = build(reply(DRAFT));
  (createClaudeClient as jest.Mock).mockReturnValue({ messages: { create: jest.fn().mockRejectedValue(new Error('network down')) } });
  const service2 = new ExamNoticeDraftService(
    { ANTHROPIC_AGENT_MODEL: 'claude-haiku-5-5', ANTHROPIC_STRONG_MODEL: 'claude-sonnet-5-6' } as never,
    prisma as never,
    { assertOn: jest.fn() } as never,
    { active: jest.fn(async () => [{ domain: 'bpsc.bihar.gov.in', nameHi: 'बीपीएससी', nameEn: 'BPSC' }]) } as never,
    { recordUsage: jest.fn() } as never,
    { record: jest.fn() } as never,
  );
  await expect(service2.generate(staff, 'exam1')).rejects.toThrow(/minute/i);
  expect(prisma.officialNotice.create).not.toHaveBeenCalled();
  void service;
});
