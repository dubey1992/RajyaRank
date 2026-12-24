// Walks CL-01 (who used each AI credit) against a LOCAL stack. No real call to
// Claude: this script answers in its place on port 4556. Start the API with
// ANTHROPIC_API_KEY=local ANTHROPIC_BASE_URL=http://127.0.0.1:4556, and set
// DATABASE_URL here to the same disposable copy (its name must end in _test).
import { chromium, request } from '@playwright/test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';

if (!/_test(\?|$)/.test(process.env.DATABASE_URL ?? '')) throw new Error('DATABASE_URL must be a disposable *_test copy');
const { PrismaClient } = createRequire(new URL('../apps/api/package.json', import.meta.url))('@prisma/client');
const db = new PrismaClient();
const API = 'http://localhost:4000/api/v1';
const WEB = 'http://localhost:3000';
const ADMIN = 'http://localhost:3001';
const SHOTS = 'C:/Users/abhis/.rajyarank-devsvc/cl01-shots';
fs.mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(extra)); };

// Claude's stand-in: looks up lessons for "rights", breaks on "break".
let calls = 0;
const claude = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    calls++;
    const last = JSON.parse(body).messages.at(-1).content;
    const say = (status, json) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)); };
    if (typeof last === 'string' && last.includes('break')) return say(500, { type: 'error', error: { type: 'api_error', message: 'stand-in failure' } });
    const lookUp = typeof last === 'string' && last.includes('rights');
    say(200, {
      id: 'msg_local', type: 'message', role: 'assistant', model: 'local', stop_reason: lookUp ? 'tool_use' : 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
      content: lookUp ? [{ type: 'tool_use', id: 'toolu_1', name: 'search_content', input: { query: 'Fundamental Rights' } }] : [{ type: 'text', text: 'Local answer.' }],
    });
  });
}).listen(4556, '127.0.0.1');

async function signIn(origin, steps) {
  const ctx = await request.newContext();
  const post = async (path, data) => {
    const csrf = (await ctx.storageState()).cookies.find((c) => c.name === 'rr_csrf')?.value ?? '';
    const r = await ctx.post(`${API}${path}`, { data, headers: { origin, 'x-csrf-token': csrf } });
    return { status: r.status(), body: await r.json() };
  };
  for (const [path, data] of steps) {
    const r = await post(path, data);
    if (r.status >= 400) throw new Error(`${path}: ${JSON.stringify(r)}`);
  }
  return { post, state: () => ctx.storageState() };
}
const staff = (workEmail) => signIn(ADMIN, [['/auth/staff/login', { workEmail, password: 'RajyaRank@Dev1' }]]);
const PHONE = '9876500000';

const browser = await chromium.launch();
try {
  const org = 'seed-org-greenvalley';
  const ledger = await db.orgAiCreditLedger.findUniqueOrThrow({ where: { orgId: org } });
  await db.orgAiCreditLedger.update({ where: { id: ledger.id }, data: { balance: 100, assistantPaused: false, studentDailyTutorLimit: 10 } });
  await db.aiCreditTransaction.create({ data: { ledgerId: ledger.id, kind: 'DEBIT', amount: 1, reason: 'staff_assistant_turn', action: 'draft_nudge' } }); // as saved before CL-01
  const since = new Date();
  const balance = async () => (await db.orgAiCreditLedger.findUniqueOrThrow({ where: { orgId: org } })).balance;
  const newRows = () => db.aiCreditTransaction.findMany({ where: { ledgerId: ledger.id, createdAt: { gte: since } }, orderBy: { createdAt: 'asc' } });

  const student = await signIn(WEB, [['/auth/student/otp/request', { phone: PHONE }], ['/auth/student/otp/verify', { phone: PHONE, code: '555555' }]]);
  const head = await staff('head@greenvalley.dev');

  const asked = await student.post('/agent/chat', { message: 'Teach me about rights' });
  let [row] = await newRows();
  check('student turn answered', asked.status < 300, asked);
  check('its credit names the student, chat and topic', row?.userId === 'seed-student-greenvalley' && row.role === 'STUDENT' && row.chatId === asked.body.data.chatId && row.topicId === 'seed-topic-fr', row);
  check('one credit used', (await balance()) === 99, await balance());

  const failed = await student.post('/agent/chat', { message: 'please break' });
  const [, debit, refund] = await newRows();
  check('failed turn is reported as a failure', failed.status >= 500, failed);
  check('its credit came back', (await balance()) === 99 && refund?.kind === 'CREDIT', await balance());
  check('the refund names the failed debit and the student', refund?.refundOfId === debit?.id && refund.userId === 'seed-student-greenvalley' && refund.reason === 'failed_turn_refund', refund);

  const staffTurn = await head.post('/agent/chat', { message: 'hello' });
  row = (await newRows()).at(-1);
  check('Head turn: credit names the Head', staffTurn.status < 300 && row.userId === 'seed-academic_head' && row.role === 'ACADEMIC_HEAD' && (await balance()) === 98, { staffTurn, row });
  check('no chat text in the credit log', !/rights|break|hello|Local answer/i.test(JSON.stringify(await newRows())));
  check('every answer came from the stand-in', calls >= 4, calls);

  const boss = await staff('super-admin@rajyarank.dev');
  const c = await browser.newContext({ storageState: await boss.state(), viewport: { width: 1280, height: 900 } });
  const page = await c.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));
  for (const [locale, wants] of [['en', ['Green Valley Student · Student', 'Dr. Meera Nair · Academic Head', 'Before tracking started']], ['hi', ['Green Valley Student · छात्र', 'ट्रैकिंग शुरू होने से पहले']]]) {
    await page.goto(`${ADMIN}/${locale}/admin/billing/plans?tab=ai-credits`, { waitUntil: 'networkidle' });
    const heading = page.getByRole('heading', { name: /AI-credit transactions|एआई क्रेडिट लेन-देन/ });
    if (!(await heading.isVisible().catch(() => false))) await page.getByText(/^(AI Credits|एआई क्रेडिट)$/).last().click();
    await heading.scrollIntoViewIfNeeded();
    const text = await page.locator('section', { has: heading }).last().innerText();
    for (const want of wants) check(`Super Admin list (${locale}) shows "${want}"`, text.includes(want), text.slice(0, 400));
    await page.screenshot({ path: `${SHOTS}/transactions-${locale}.png` });
  }
  check('no errors on the page', pageErrors.length === 0, pageErrors);
} finally {
  await browser.close();
  claude.close();
  await db.$disconnect();
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
process.exit(failures ? 1 : 0);
