import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

/**
 * Full lifecycle e2e for the student support-ticket flow: a student submits
 * a ticket on the web app → a Support Agent sees and replies to it on the
 * admin app → the student sees the reply and replies back.
 *
 * Runs under the 'admin' project only (see playwright.config.ts testMatch) —
 * it needs absolute WEB_URL/ADMIN_URL regardless, same convention as
 * bulk-mock-test.spec.ts, so running it twice (once per project) would just
 * duplicate work against the same seed data.
 *
 * Reuses the already-generated Prisma client from apps/api (no separate
 * `prisma generate` needed for this workspace) to create/clean up a
 * throwaway student with email+password — phone/OTP is hidden from the
 * login UI by SHOW_STUDENT_PHONE_LOGIN (apps/web/.../login/LoginClient.tsx),
 * so email+password is the only way to reach the student login via the UI.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PrismaClient } = require(path.resolve(__dirname, '../../apps/api/node_modules/@prisma/client'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const argon2 = require(path.resolve(__dirname, '../../apps/api/node_modules/argon2'));
const prisma = new (PrismaClient as new () => any)();

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const ADMIN = process.env.ADMIN_URL ?? 'http://localhost:3001';
const STUDENT_PASSWORD = 'RajyaRank@Dev1';

const runId = Date.now().toString().slice(-8);
const studentEmail = `e2e-support-${runId}@rajyarank.dev`;
const ticketSubject = `E2E support ticket ${runId}`;

let studentId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const state = await prisma.state.findFirst();
  const exam = await prisma.exam.findFirst();
  if (!state || !exam) throw new Error('Seed data missing: at least one State and Exam');

  const passwordHash = await argon2.hash(STUDENT_PASSWORD, { type: argon2.argon2id });
  const student = await prisma.user.create({
    data: {
      kind: 'STUDENT',
      status: 'ACTIVE',
      email: studentEmail,
      emailVerified: true,
      passwordHash,
      displayName: 'E2E Support Student',
      studentProfile: { create: { fullName: 'E2E Support Student', stateId: state.id, targetExamId: exam.id, onboardedAt: new Date() } },
    },
  });
  studentId = student.id;
  const studentRole = await prisma.role.findUniqueOrThrow({ where: { key: 'STUDENT' } });
  await prisma.userRole.create({ data: { userId: student.id, roleId: studentRole.id } });
});

test.afterAll(async () => {
  const ticket = await prisma.supportTicket.findFirst({ where: { subject: ticketSubject } });
  if (ticket) {
    await prisma.ticketReply.deleteMany({ where: { ticketId: ticket.id } });
    await prisma.supportTicket.delete({ where: { id: ticket.id } });
  }
  await prisma.loginSession.deleteMany({ where: { userId: studentId } });
  await prisma.studentProfile.deleteMany({ where: { userId: studentId } });
  await prisma.user.delete({ where: { id: studentId } });
  await prisma.$disconnect();
});

async function loginStudent(page: Page) {
  await page.goto(`${WEB}/en/login`);
  // With "More ways to sign in" on, the password form is behind a bottom link.
  const passwordLink = page.getByRole('button', { name: 'Sign in with a password' });
  if (await passwordLink.isVisible()) await passwordLink.click();
  await page.getByPlaceholder('you@example.com').fill(studentEmail);
  await page.getByPlaceholder('••••••••').fill(STUDENT_PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

async function loginStaff(page: Page, email: string) {
  await page.goto(`${ADMIN}/en/admin/login`);
  await page.getByLabel(/Work email/).fill(email);
  await page.getByLabel(/Password/).fill('RajyaRank@Dev1');
  await page.getByRole('button', { name: /Sign in/ }).click();
  await expect(page).not.toHaveURL(/\/admin\/login/, { timeout: 15_000 });
}

test('student submits a support ticket, staff replies, student replies back', async ({ browser }) => {
  test.setTimeout(60_000);

  // ── 1) Student submits a ticket ──
  const studentCtx = await browser.newContext();
  const studentPage = await studentCtx.newPage();
  await loginStudent(studentPage);
  await studentPage.goto(`${WEB}/en/support`);

  await studentPage.getByRole('combobox').selectOption('VIDEO_PDF');
  await studentPage.getByPlaceholder('A short summary of your issue').fill(ticketSubject);
  await studentPage.getByPlaceholder(/Describe the issue in detail/).fill('Video does not play on the lesson page — e2e regression check.');
  await studentPage.getByRole('button', { name: 'Submit ticket' }).click();

  const studentTicketCard = studentPage.locator('article', { hasText: ticketSubject });
  await expect(studentTicketCard).toBeVisible({ timeout: 10_000 });
  await expect(studentTicketCard.getByText('Open', { exact: true })).toBeVisible();
  await expect(studentTicketCard.getByText('e2e regression check')).toBeVisible();

  // ── 2) Support Agent sees and replies to the ticket ──
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  await loginStaff(staffPage, 'support@rajyarank.dev');
  await staffPage.goto(`${ADMIN}/en/admin/support`);

  const staffTicketPanel = staffPage.locator('div.rounded-lg', { hasText: ticketSubject });
  await expect(staffTicketPanel).toBeVisible({ timeout: 10_000 });
  await expect(staffTicketPanel.getByText('e2e regression check')).toBeVisible();
  await staffTicketPanel.getByPlaceholder('Reply…').fill('Thanks for reporting — looking into it now.');
  // Wait for the save: the typed text is on the page before the reply is.
  const saved = staffPage.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/replies') && r.ok());
  await staffTicketPanel.getByRole('button', { name: 'Send reply' }).click();
  await saved;
  await expect(staffTicketPanel.getByText('Thanks for reporting')).toBeVisible({ timeout: 10_000 });

  // ── 3) Student sees the staff reply and replies back ──
  await studentPage.reload();
  const studentTicketCard2 = studentPage.locator('article', { hasText: ticketSubject });
  await expect(studentTicketCard2.getByText('Thanks for reporting')).toBeVisible({ timeout: 10_000 });
  // staffReply() flips status to WAITING_ON_STUDENT (support.service.ts).
  await expect(studentTicketCard2.getByText('Waiting for your reply', { exact: true })).toBeVisible();

  await studentTicketCard2.getByPlaceholder('Add a message…').fill('Still happening on Chrome mobile.');
  await studentTicketCard2.getByRole('button', { name: 'Send' }).click();
  await expect(studentTicketCard2.getByText('Still happening on Chrome mobile')).toBeVisible({ timeout: 10_000 });
  // ownerReply() flips status to IN_PROGRESS (support.service.ts).
  await expect(studentTicketCard2.getByText('In progress', { exact: true })).toBeVisible();

  if (process.env.SHOTS) {
    for (const [name, locale, width] of [['wide', 'en', 1660], ['phone', 'en', 390], ['hindi', 'hi', 1280]] as const) {
      await studentPage.setViewportSize({ width, height: 900 });
      await studentPage.goto(`${WEB}/${locale}/support`);
      await studentPage.screenshot({ path: `${process.env.SHOTS}/support-${name}.png`, fullPage: true });
    }
  }

  await studentCtx.close();
  await staffCtx.close();
});
