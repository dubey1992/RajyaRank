/**
 * RV-09: the student menu by age group, over HTTP — who may read and change
 * the grid, what is refused, the audit log, and what /auth/me sends the
 * website and the Android app.
 *
 * Changes the one saved grid and a feature switch, so use a disposable
 * database. Requires Postgres + a seeded DB. Run: pnpm test:integration student-menu-grid.
 */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import type { RoleKey } from '@rajyarank/auth';
import { STUDENT_MENU_STARTING_GRID, type MeResponse } from '@rajyarank/contracts';
import request from 'supertest';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `menugrid-${randomUUID().slice(0, 8)}`;
const GRID = 'admin/student-menu-grid';
let app: INestApplication;
let admin: Call;
let student: { userId: string; cookie: string };

const setSwitch = (enabled: boolean) => admin('put', 'admin/feature-flags/student_menu_groups', { enabled }).expect(200);
const profile = (data: object) => prisma.studentProfile.update({ where: { userId: student.userId }, data });
async function keys(): Promise<string[] | undefined> {
  const res = await request(app.getHttpServer()).get('/api/v1/auth/me').set('Cookie', student.cookie).expect(200);
  return (res.body.data as MeResponse).studentMenuVisibleKeys;
}

beforeAll(async () => {
  app = await startApi();
  admin = (await signInStaff(app, prisma, `${tag}-admin@example.com`, 'SUPER_ADMIN', null)).call;
  await admin('put', 'admin/feature-flags/sign_in_options', { enabled: true }).expect(200);
  const email = `${tag}@example.com`;
  await prisma.otpChallenge.create({ data: { channel: 'EMAIL', purpose: 'STUDENT_LOGIN', destination: email, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });
  const res = await request(app.getHttpServer()).post('/api/v1/auth/student/email-code/verify').send({ email, code: '555555' });
  const cookie = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  student = { cookie, userId: (await prisma.user.findFirstOrThrow({ where: { email } })).id };
});
afterAll(async () => {
  await admin('post', `${GRID}/reset`);
  await setSwitch(false);
  await app.close();
  await prisma.$disconnect();
});

// Sign-ins are limited to ten a minute per address, counted in Redis across
// every test file in CI, so without this one file's sign-ins fail the next.
test('the test helper turns the sign-in limit off', async () => {
  const codes: number[] = [];
  for (let i = 0; i < 12; i++) codes.push((await request(app.getHttpServer()).post('/api/v1/auth/staff/login').send({ workEmail: `${tag}-nobody${i}@example.com`, password: 'wrong' })).status);
  expect(codes).not.toContain(429);
});

test('only a Super Admin can read, save or reset the grid', async () => {
  const org = await institute(prisma, `${tag}-org`);
  const others: [RoleKey, string | null][] = [['ACADEMIC_HEAD', org.id], ['TEACHER', org.id], ['CONTENT_ADMIN', null]];
  for (const [role, orgId] of others) {
    const { call } = await signInStaff(app, prisma, `${tag}-${role.toLowerCase()}@example.com`, role, orgId);
    await call('get', GRID).expect(403);
    await call('put', GRID, STUDENT_MENU_STARTING_GRID).expect(403);
    await call('post', `${GRID}/reset`).expect(403);
  }
  await request(app.getHttpServer()).get(`/api/v1/${GRID}`).set('Cookie', student.cookie).expect(403);
  await request(app.getHttpServer()).get(`/api/v1/${GRID}`).expect(401);
});

test('refuses a grid with nothing to learn from, an unknown item or an unknown group', async () => {
  const noLearning = Object.fromEntries(['my-subjects', 'study-plan', 'my-courses', 'live-classes'].map((k) => [k, [2, 3, 4]]));
  await admin('put', GRID, { ...STUDENT_MENU_STARTING_GRID, ...noLearning }).expect(409);
  for (const bad of [{ dashboard: [1] }, { pyq: [5] }]) {
    const res = await admin('put', GRID, { ...STUDENT_MENU_STARTING_GRID, ...bad });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  }
});

test('a saved change reaches the student, and the audit log keeps before and after', async () => {
  await setSwitch(true);
  await profile({ classLevel: 'UKG' });
  expect(await keys()).not.toContain('pyq');
  await admin('put', GRID, { ...STUDENT_MENU_STARTING_GRID, pyq: [1, 4] }).expect(200);
  expect(await keys()).toContain('pyq');
  const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'student_menu_grid.updated' }, orderBy: { createdAt: 'desc' } });
  expect(log).toMatchObject({ result: 'SUCCESS', before: { pyq: [4] }, after: { pyq: [1, 4] } });
  await admin('post', `${GRID}/reset`).expect(201);
  expect(await keys()).not.toContain('pyq');
});

test('the group follows the class and exam on the next request', async () => {
  await setSwitch(true);
  const { id: examBodyId } = await prisma.examBody.findFirstOrThrow();
  const { id: stateId } = await prisma.state.findFirstOrThrow();
  const exam = (code: string) => prisma.exam.create({ data: { code, nameHi: code, nameEn: code, examBodyId } });
  const government = await exam(`${tag}-gov`);
  const school = await exam(`${tag}-class8`);
  await prisma.course.create({ data: { code: `${tag}-c8`, stateId, examId: school.id, titleHi: tag, titleEn: tag, status: 'ACTIVE', classLevel: 8 } });

  const seen = async (data: object) => {
    await profile({ classLevel: null, targetExamId: null, customExamName: null, ...data });
    const k = (await keys())!;
    return { quizzes: k.includes('my-quizzes'), pyq: k.includes('pyq') };
  };
  expect(await seen({ classLevel: 'UKG' })).toEqual({ quizzes: false, pyq: false });
  expect(await seen({ classLevel: '1' })).toEqual({ quizzes: true, pyq: false });
  expect(await seen({ classLevel: '12' })).toEqual({ quizzes: true, pyq: false });
  expect(await seen({ classLevel: '12', targetExamId: government.id })).toEqual({ quizzes: true, pyq: true });
  expect(await seen({})).toEqual({ quizzes: true, pyq: true });
  // Joined before classes were saved: only the course says Class 8.
  expect(await seen({ targetExamId: school.id })).toEqual({ quizzes: true, pyq: false });
});

test('switched off, /auth/me sends no list', async () => {
  await setSwitch(false);
  expect(await keys()).toBeUndefined();
});
