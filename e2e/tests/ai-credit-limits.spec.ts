import path from 'node:path';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { expectNoAxeViolations } from '../support/axe';
import { createClaudeStandIn } from '../support/claude-stand-in';

/** An Academic Head limits one person and switches another off (CL-03, switch
 *  ai_credit_person_limits). Needs the API with ANTHROPIC_API_KEY=local
 *  ANTHROPIC_BASE_URL=http://127.0.0.1:4556 AUTH_DEV_SKIP_MFA=true, the admin
 *  site, and DATABASE_URL set to the database the API uses (a copy). Set SHOTS
 *  to a folder to save pictures. */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
const prisma = new (PrismaClient as new () => any)();
const API = process.env.API_URL ?? 'http://localhost:4000';
const PASSWORD = process.env.E2E_STAFF_PASSWORD ?? 'RajyaRank@Dev1';
const HEAD = 'head@greenvalley.dev';
const OURS = ['ai_credit_person_limits', 'ai_activity_log', 'staff_assistant'];
const claude = createClaudeStandIn();
let admin: APIRequestContext;
let before: { key: string; enabled: boolean; orgIds?: string[] }[] = [];
let orgId: string;
let ledger: { id: string; balance: number; assistantPaused: boolean } | null;
let batch: { id: string; nameEn: string; nameHi: string };
let teacher: { id: string; email: string; displayName: string };

const csrf = async (c: APIRequestContext) => (await c.storageState()).cookies.find((x) => x.name === 'rr_csrf')?.value ?? '';
async function setSwitch(key: string, enabled: boolean) {
  const res = await admin.put(`${API}/api/v1/admin/feature-flags/${key}`, { headers: { 'x-csrf-token': await csrf(admin) }, data: { enabled } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function signIn(c: APIRequestContext, workEmail: string) {
  const res = await c.post(`${API}/api/v1/auth/staff/login`, { data: { workEmail, password: PASSWORD } });
  expect(res.ok(), await res.text()).toBe(true);
}
async function look(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
  const width = test.info().project.name.endsWith('desktop') ? 'desktop' : 'phone';
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${width}-${name}.png`), fullPage: true });
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  await claude.listen();
  admin = await request.newContext();
  await signIn(admin, 'super-admin@rajyarank.dev');
  before = ((await (await admin.get(`${API}/api/v1/admin/feature-flags`)).json()).data as typeof before).filter((f) => OURS.includes(f.key));
  for (const key of OURS) await setSwitch(key, true);
  const head = await prisma.user.findFirstOrThrow({ where: { email: HEAD } });
  orgId = head.orgId;
  ledger = await prisma.orgAiCreditLedger.findUnique({ where: { orgId } });
  await prisma.orgAiCreditLedger.upsert({ where: { orgId }, update: { balance: 100, assistantPaused: false }, create: { orgId, balance: 100 } });
  const run = Date.now().toString().slice(-8);
  const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { key: 'TEACHER' } });
  const { id: courseId } = await prisma.course.findFirstOrThrow({ select: { id: true } });
  batch = await prisma.batch.create({ data: { courseId, orgId, code: `limits-${run}`, nameHi: `सुबह का बैच ${run}`, nameEn: `Morning batch ${run}` } });
  const email = `ailimits-${run}@example.com`;
  teacher = await prisma.user.create({
    data: { kind: 'STAFF', status: 'ACTIVE', email, emailVerified: true, mfaEnabled: true, passwordHash: head.passwordHash, displayName: `Meera ${run}`, orgId, staffProfile: { create: { fullName: `Meera ${run}`, workEmail: email } }, roles: { create: { roleId } }, assignments: { create: { scope: 'ORG', orgId } } },
  });
});
test.afterAll(async () => {
  for (const f of before) await setSwitch(f.key, f.enabled);
  await prisma.batch.delete({ where: { id: batch.id } });
  await prisma.user.delete({ where: { id: teacher.id } });
  if (ledger) await prisma.orgAiCreditLedger.update({ where: { orgId }, data: { balance: ledger.balance, assistantPaused: ledger.assistantPaused } });
  await admin.dispose();
  await claude.close();
  await prisma.$disconnect();
});

for (const lang of ['en', 'hi'] as const) {
  const L = (h: string, e: string) => (lang === 'hi' ? h : e);

  test(`the Head limits a teacher, then switches them off (${lang})`, async ({ page }) => {
    await prisma.user.update({ where: { id: teacher.id }, data: { locale: lang } });
    await prisma.aiCreditLimit.deleteMany({ where: { userId: teacher.id } });
    await prisma.aiCreditTransaction.deleteMany({ where: { userId: teacher.id } });
    const asTeacher = await request.newContext();
    await signIn(asTeacher, teacher.email);
    const ask = async () => asTeacher.post(`${API}/api/v1/agent/chat`, { headers: { 'x-csrf-token': await csrf(asTeacher) }, data: { message: 'Hello' } });
    const used = () => prisma.aiCreditTransaction.count({ where: { userId: teacher.id } });
    const first = await ask();
    expect(first.ok(), await first.text()).toBe(true);
    expect(await used()).toBe(1);

    await signIn(page.request, HEAD);
    await page.goto(`/${lang}/admin/ai-credits`);
    const card = page.getByRole('region', { name: L('हर व्यक्ति और बैच की सीमा', 'Limits per person and batch') });
    const row = card.getByRole('listitem').filter({ hasText: teacher.displayName });
    const limit = row.getByRole('textbox');
    await limit.fill('0');
    await row.getByRole('button', { name: L('की सीमा सहेजें', 'Save the limit') }).click();
    await expect(row.getByRole('status')).toHaveText(L('1 से 1,00,000 तक की संख्या लिखें, या खाली छोड़ें।', 'Enter 1 to 1,00,000, or leave it empty.'));
    await limit.fill('1');
    await row.getByRole('button', { name: L('की सीमा सहेजें', 'Save the limit') }).click();
    await expect(row.getByRole('status')).toHaveText(L('सेव हो गया।', 'Saved.'));
    await expect(row).toContainText(L('सीमा पूरी', 'limit reached'));
    const limited = await ask();
    expect(limited.status()).toBe(409);
    expect((await limited.json()).error.message).toContain(L('संस्थान की इस महीने की एआई सीमा पूरी हो गई है', 'You have reached your institute’s AI limit for this month'));

    const ofBatch = card.getByRole('listitem').filter({ hasText: L(batch.nameHi, batch.nameEn) });
    await ofBatch.getByRole('textbox').fill(L('250', '200'));
    await ofBatch.getByRole('button').click();
    await expect(ofBatch.getByRole('status')).toHaveText(L('सेव हो गया।', 'Saved.'));
    expect((await prisma.aiCreditLimit.findFirstOrThrow({ where: { batchId: batch.id } })).monthlyLimit).toBe(Number(L('250', '200')));

    await row.getByRole('button', { name: L('के लिए क्रेडिट बंद करें', 'Switch credits off for') }).click();
    await row.getByRole('button', { name: L('क्रेडिट बंद करें', 'Switch credits off'), exact: true }).click();
    await expect(row).toContainText(L('कारण लिखें', 'Write a reason'));
    await row.getByLabel(L('कारण', 'Reason')).fill(L('निजी काम के लिए इस्तेमाल', 'Used for private work'));
    await row.scrollIntoViewIfNeeded();
    await look(page, `limits-form-${lang}`);
    await row.getByRole('button', { name: L('क्रेडिट बंद करें', 'Switch credits off'), exact: true }).click();
    await expect(row).toContainText(L('निजी काम के लिए इस्तेमाल', 'Used for private work'));
    await expectNoAxeViolations(page, ['#limits']);
    await look(page, `limits-off-${lang}`);
    const off = await ask();
    expect(off.status()).toBe(409);
    expect((await off.json()).error.message).toContain(L('आपके संस्थान ने अपने एआई क्रेडिट आपके लिए बंद कर दिए हैं', 'Your institute has switched off its AI credits for you'));
    expect(await used()).toBe(1); // nothing was taken

    // The same control is in the person's own history.
    await page.goto(`/${lang}/admin/ai-credits?tab=activity`);
    await page.getByRole('button', { name: teacher.displayName }).first().click();
    const back = page.getByRole('button', { name: L('के लिए फिर चालू करें', 'Switch back on for') });
    await expect(back).toBeVisible();
    await look(page, `limits-person-${lang}`);
    await back.click();
    await expect(page.getByRole('button', { name: L('के लिए क्रेडिट बंद करें', 'Switch credits off for') })).toBeVisible();
    await prisma.aiCreditLimit.updateMany({ where: { userId: teacher.id }, data: { monthlyLimit: null } });
    expect((await ask()).ok()).toBe(true);
    await asTeacher.dispose();
  });
}

test('with the switch off, the page is as before', async ({ page }) => {
  await setSwitch('ai_credit_person_limits', false);
  await signIn(page.request, HEAD);
  await page.goto('/en/admin/ai-credits');
  await expect(page.getByText('Per-student daily tutor limit')).toBeVisible();
  await expect(page.getByText('Limits per person and batch')).toHaveCount(0);
  await look(page, 'limits-switch-off');
});
