/**
 * Approval of new student sign-ups (docs/sign-up-approval.md): every way to
 * sign up, who never waits, what stays closed, and what happens when it is
 * decided. The real API and database run; Google, email and push are faked.
 *
 * Leaves its own accounts behind, so use a disposable database.
 * Requires Postgres + a seeded DB. Run: pnpm test:integration.
 */
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { PrismaClient, type User } from '@prisma/client';
import { WAITING_APPROVAL_MESSAGE, type SignUpApprovalLink, type SignUpApprovalsPage } from '@rajyarank/contracts';
import request from 'supertest';
import webpush from 'web-push';
import { PlanRemindersService } from '../src/billing/plan-reminders.service';
import { studentPlanAccess } from '../src/billing/student-plan-access';
import { ENV } from '../src/config/config.module';
import { FeatureFlagsService } from '../src/feature-flags/feature-flags.service';
import { NotifierService } from '../src/notifications/notifier.service';
import { PushService } from '../src/notifications/push.service';
import { RedisService } from '../src/redis/redis.service';
import { SignUpApprovalService } from '../src/sign-up-approval/sign-up-approval.service';
import { institute, signInStaff, startApi, type Call } from './staff-fixture';

const prisma = new PrismaClient();
const tag = `appr-${randomUUID().slice(0, 8).replace(/\d/g, 'x')}`;
const CODE = '555555'; // accepted on local only
const DAY = 86_400_000;
const WAYS = ['phone', 'email code', 'parent’s email', 'password', 'Google'] as const;
type Way = (typeof WAYS)[number];
const on: Record<string, boolean> = {};
const emails = jest.fn();
const pushes = jest.fn();
let app: INestApplication;
let owner: { userId: string; call: Call };
let orgs: Record<'real' | 'suspended' | 'demo', { id: string; accessCode: string }>;
let superAdmins: number;
let n = 0;
let googleUser = { sub: '', email: '' };

const cookiesOf = (res: request.Response) => ((res.headers['set-cookie'] as unknown as string[]) ?? []).map((c) => c.split(';')[0]).filter((c) => !c!.endsWith('=')).join('; ');
const as = (cookie: string): Call => (method, path, body) =>
  request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '' }).send(body);
const post = (path: string, body: object) => request(app.getHttpServer()).post(`/api/v1/auth/student/${path}`).send(body);
const codeFor = (destination: string, purpose: 'STUDENT_LOGIN' | 'PARENT_CONSENT' | 'EMAIL_VERIFY', channel: 'EMAIL' | 'SMS' = 'EMAIL') =>
  prisma.otpChallenge.create({ data: { channel, purpose, destination, codeHash: 'x', maxAttempts: 5, expiresAt: new Date(Date.now() + 600_000) } });

interface Person { way: Way; email: string; phone: string; cookie: string; call: Call; user: User }
/** Signs up, or signs in again when given someone who already has an account. */
async function enter(way: Way, referralCode?: string, who?: Person): Promise<Person> {
  const email = who?.email ?? `${tag}-${++n}@example.com`;
  const phone = who?.phone ?? `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  let res: request.Response;
  if (way === 'phone') {
    await codeFor(phone, 'STUDENT_LOGIN', 'SMS');
    res = await post('otp/verify', { phone, code: CODE, referralCode });
  } else if (way === 'email code') {
    await codeFor(email, 'STUDENT_LOGIN');
    res = await post('email-code/verify', { email, code: CODE, referralCode });
  } else if (way === 'parent’s email') {
    await codeFor(email, 'PARENT_CONSENT');
    res = await post('child/verify', { childName: 'Asha', dateOfBirth: '2016-05-04', parentEmail: email, parentPhone: phone, code: CODE, referralCode });
  } else if (way === 'password') {
    if (who) res = await post('login', { email, password: 'Test@12345' });
    else {
      await codeFor(email, 'EMAIL_VERIFY');
      res = await post('signup/verify', { email, code: CODE, password: 'Test@12345', referralCode });
    }
  } else {
    googleUser = { sub: `g-${email}`, email };
    const start = await request(app.getHttpServer()).get(`/api/v1/auth/student/google/start${referralCode ? `?ref=${referralCode}` : ''}`);
    const cookie = cookiesOf(start);
    res = await request(app.getHttpServer()).get(`/api/v1/auth/student/google/callback?code=x&state=${/rr_oauth_state=([^;]*)/.exec(cookie)![1]}`).set('Cookie', cookie);
    if (res.headers.location?.includes('error')) throw new Error(res.headers.location);
  }
  if (res.status >= 400) throw new Error(`${way}: ${JSON.stringify(res.body)}`);
  const cookie = cookiesOf(res);
  const user = await prisma.user.findFirstOrThrow({ where: { OR: [{ email }, { phone }, { studentProfile: { signInEmail: email } }], kind: 'STUDENT' } });
  return { way, email, phone, cookie, call: as(cookie), user };
}
const approval = (p: Person) => prisma.studentSignUpApproval.findUnique({ where: { userId: p.user.id } });
const freeDays = (p: Person) => prisma.studentFreeDays.findUnique({ where: { userId: p.user.id } });
const me = async (p: Person) => (await p.call('get', 'auth/me').expect(200)).body.data;
const setSwitch = (enabled: boolean) => owner.call('put', 'admin/feature-flags/student_sign_up_approval', { enabled }).expect(200);
const approve = (p: Person) => owner.call('post', `admin/sign-up-approvals/${p.user.id}/approve`);
const reject = (p: Person, note?: string) => owner.call('post', `admin/sign-up-approvals/${p.user.id}/reject`, { note });
const list = async (query: string): Promise<SignUpApprovalsPage> => (await owner.call('get', `admin/sign-up-approvals?${query}`).expect(200)).body.data;
const expectClosed = async (p: Person, code = 'ACCOUNT_WAITING_APPROVAL') => {
  const res = await p.call('get', 'student/dashboard');
  expect([res.status, res.body.error?.code]).toEqual([403, code]);
};
/** Messages are sent after the answer, so give them a moment. */
async function until(check: () => void | Promise<void>) {
  for (let i = 0; ; i++) {
    try { return await check(); } catch (e) { if (i > 40) throw e; await new Promise((go) => setTimeout(go, 50)); }
  }
}
const quiet = () => new Promise((go) => setTimeout(go, 300));
const mailTo = (address: string) => emails.mock.calls.filter(([m]) => m.to === address);
const notices = () => prisma.notification.count({ where: { userId: owner.userId } });

beforeAll(async () => {
  app = await startApi();
  Object.assign(app.get(ENV), { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_CALLBACK_URL: 'http://localhost/cb' });
  const realFetch = global.fetch;
  jest.spyOn(global, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).startsWith('https://oauth2.googleapis.com')) return new Response(JSON.stringify({ access_token: 't' }));
    if (String(url).startsWith('https://openidconnect.googleapis.com')) return new Response(JSON.stringify({ ...googleUser, email_verified: true, name: 'Goo Gle' }));
    return realFetch(url, init);
  });
  const flags = app.get(FeatureFlagsService);
  const real = flags.isOn.bind(flags);
  jest.spyOn(flags, 'isOn').mockImplementation(async (key, viewer) => on[key] ?? real(key, viewer));
  jest.spyOn(app.get(NotifierService), 'sendEmail').mockImplementation(emails);
  jest.spyOn(app.get(PushService), 'sendToUser').mockImplementation(pushes);
  owner = await signInStaff(app, prisma, `${tag}-owner@example.com`, 'SUPER_ADMIN', null);
  superAdmins = await prisma.user.count({ where: { kind: 'STAFF', deletedAt: null, roles: { some: { role: { key: 'SUPER_ADMIN' } } } } });
  const org = async (name: string, data: object) => {
    const { id } = await institute(prisma, `${tag}-${name}`);
    return prisma.organization.update({ where: { id }, data: { accessCode: `${tag}-${name}`, ...data } }) as Promise<{ id: string; accessCode: string }>;
  };
  orgs = { real: await org('real', {}), suspended: await org('susp', { status: 'SUSPENDED' }), demo: await org('demo', { isDemo: true }) };
}, 60_000);
beforeEach(async () => {
  Object.assign(on, { sign_in_options: true, one_student_plan: true });
  await setSwitch(true);
  emails.mockReset().mockResolvedValue(undefined);
  pushes.mockReset().mockResolvedValue(undefined);
});
afterAll(async () => {
  await quiet();
  // The specs that run next on this database sign students up too.
  await setSwitch(false);
  await app.close();
  await prisma.$disconnect();
});

describe.each(WAYS)('signing up by %s', (way) => {
  it('waits, keeps everything closed, tells the owner once, and still waits after signing in again', async () => {
    const before = await notices();
    const p = await enter(way);
    expect(await approval(p)).toMatchObject({ status: 'WAITING', decidedHow: null, contactPhone: way === 'phone' || way === 'parent’s email' ? p.phone : null });
    await until(() => expect(mailTo(`${tag}-owner@example.com`)).toHaveLength(1));

    expect((await me(p)).approval).toMatchObject({ status: 'WAITING' });
    for (const [method, path, body] of [
      ['get', 'student/dashboard'], ['post', 'student/onboarding/skip'], ['post', 'student/institution/join', { accessCode: orgs.real.accessCode }],
      ['get', 'student/support-tickets'], ['post', 'student/support-tickets', { category: 'OTHER', subject: 'Hello', bodyText: 'Hello' }],
      ['get', 'auth/me/profile'], ['patch', 'auth/me/phone', { phone: '9876512345' }], ['get', 'student/notifications'],
    ] as const) {
      const res = await p.call(method, path, body);
      expect([path, res.status]).toEqual([path, 403]);
      expect(res.body.error).toMatchObject({ code: 'ACCOUNT_WAITING_APPROVAL', message: WAITING_APPROVAL_MESSAGE });
    }
    const again = await enter(way, orgs.real.accessCode, p);
    expect(again.user.id).toBe(p.user.id);
    expect(again.user.orgId).toBeNull();
    await expectClosed(again);

    await quiet();
    expect(mailTo(`${tag}-owner@example.com`)).toHaveLength(1);
    expect(await notices()).toBe(before + 1);
    expect(JSON.stringify([emails.mock.calls, pushes.mock.calls])).not.toContain(p.phone);
    expect(pushes.mock.calls).toHaveLength(superAdmins);
    expect(pushes.mock.calls[0]![1].url).toMatch(/\/admin\/sign-up-approvals$/);
  });

  it('comes straight in by a real institute’s link, and nobody is told', async () => {
    const p = await enter(way, orgs.real.accessCode);
    expect(p.user).toMatchObject({ orgId: orgs.real.id, referredByOrgId: orgs.real.id });
    expect(await approval(p)).toMatchObject({ status: 'APPROVED', decidedHow: 'INSTITUTE_LINK' });
    await p.call('get', 'student/dashboard').expect(200);
    expect((await me(p)).approval).toBeNull();
    await quiet();
    expect(emails).not.toHaveBeenCalled();
    expect(pushes).not.toHaveBeenCalled();
  });

  it.each(['made-up', 'suspended', 'demo'] as const)('waits with a %s code', async (kind) => {
    const p = await enter(way, kind === 'made-up' ? 'NOSUCHCODE' : orgs[kind].accessCode);
    expect(await approval(p)).toMatchObject({ status: 'WAITING' });
    expect(p.user.orgId).toBe(kind === 'demo' ? orgs.demo.id : null);
    await expectClosed(p);
  });

  it('works as before with the switch off', async () => {
    await setSwitch(false);
    const p = await enter(way);
    expect(await approval(p)).toBeNull();
    await p.call('get', 'student/dashboard').expect(200);
    await quiet();
    expect(emails).not.toHaveBeenCalled();
  });
});

it('keeps what each way saved before', async () => {
  const [pass, goo] = [await enter('password'), await enter('Google')];
  expect(pass.user).toMatchObject({ emailVerified: true, status: 'ACTIVE', passwordHash: expect.stringContaining('argon2id') });
  expect(goo.user).toMatchObject({ emailVerified: true, displayName: 'Goo Gle' });
  expect(await prisma.userIdentity.count({ where: { userId: goo.user.id, provider: 'GOOGLE' } })).toBe(1);
  const joined = await enter('password', orgs.real.accessCode);
  expect(await prisma.orgMembershipEvent.count({ where: { userId: joined.user.id, orgId: orgs.real.id, action: 'JOINED' } })).toBe(1);
  expect(await prisma.auditLog.count({ where: { actorUserId: pass.user.id, action: 'auth.signup' } })).toBe(1);
});

it('never stops a student from before, or one an institute adds', async () => {
  await setSwitch(false);
  const old = await enter('email code');
  await setSwitch(true);
  await (await enter('email code', undefined, old)).call('get', 'student/dashboard').expect(200);

  const head = await signInStaff(app, prisma, `${tag}-head@example.com`, 'ACADEMIC_HEAD', orgs.real.id);
  const email = `${tag}-added@example.com`;
  const made = (await head.call('post', 'admin/students', { fullName: 'Added One', phone: `9${String(Date.now()).slice(-9)}`, email, password: 'Test@12345' }).expect(201)).body.data;
  expect(await prisma.studentSignUpApproval.count({ where: { userId: made.id } })).toBe(0);
  await as(cookiesOf(await post('login', { email, password: 'Test@12345' })))('get', 'student/dashboard').expect(200);
});

it('tells a signed-out visitor’s page whether the switch is on, and that this API knows it', async () => {
  const features = async () => (await request(app.getHttpServer()).get('/api/v1/features').expect(200)).body.data as { paused: string[]; known: string[] };
  expect((await features()).known).toContain('student_sign_up_approval');
  expect((await features()).paused).not.toContain('student_sign_up_approval');
  await setSwitch(false);
  expect((await features()).paused).toContain('student_sign_up_approval');
  await setSwitch(true);
});

describe('while waiting', () => {
  it('can leave a number that never becomes a way to sign in, and the owner hears once more without email', async () => {
    const p = await enter('password');
    await until(() => expect(mailTo(`${tag}-owner@example.com`)).toHaveLength(1));
    pushes.mockClear();
    expect((await p.call('put', 'auth/me/approval-contact', { phone: '123' })).status).toBe(422);
    const saved = await p.call('put', 'auth/me/approval-contact', { phone: '+91 98765 12345' }).expect(200);
    expect(saved.body.data.approval).toMatchObject({ status: 'WAITING', contactPhone: '9876512345' });
    await p.call('put', 'auth/me/approval-contact', { phone: '9876512346' }).expect(200);
    await until(() => expect(pushes).toHaveBeenCalledTimes(superAdmins));
    await quiet();
    expect(pushes).toHaveBeenCalledTimes(superAdmins);
    expect(mailTo(`${tag}-owner@example.com`)).toHaveLength(1);
    expect(JSON.stringify(pushes.mock.calls)).not.toContain('98765');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: p.user.id } })).phone).toBeNull();
  });

  it('can change language, register for notifications, ask for deletion once, and sign out', async () => {
    const p = await enter('email code');
    await p.call('post', 'auth/locale', { locale: 'hi' }).expect(201);
    await p.call('get', 'student/notifications/push/vapid-key').expect(200);
    await p.call('post', 'student/notifications/push/register-fcm-token', { token: `t-${p.user.id}`, platform: 'ANDROID' }).expect(201);
    await p.call('post', 'student/account-deletion-request').expect(201);
    await p.call('post', 'student/account-deletion-request').expect(201);
    expect(await prisma.supportTicket.findMany({ where: { studentId: p.user.id }, select: { category: true } })).toEqual([{ category: 'ACCOUNT_DELETION' }]);
    await p.call('post', 'auth/logout').expect(201);
  });

  it('has no free days: not from auth/me, the hourly job or the plan list', async () => {
    const p = await enter('email code');
    expect((await me(p)).planAccess).toBeNull();
    await app.get(PlanRemindersService).sweep();
    expect(await studentPlanAccess(prisma as never, app.get(FeatureFlagsService), p.user.id)).toBeNull();
    expect(await freeDays(p)).toBeNull();
    const plans = async () => (await owner.call('get', `admin/plan-students?q=${p.email}`).expect(200)).body.data.total;
    expect(await plans()).toBe(0);
    await approve(p).expect(200);
    expect(await plans()).toBe(1);
  });

  it('isn’t in the public student count', async () => {
    const count = async () => (await request(app.getHttpServer()).get('/api/v1/platform-stats').expect(200)).body.data.students;
    const before = await count();
    const p = await enter('email code');
    expect(await count()).toBe(before);
    await approve(p).expect(200);
    expect(await count()).toBe(before + 1);
  });
});

describe('deciding', () => {
  it('lets a child in at once, writes to the parent once, and starts 30 free days now', async () => {
    const p = await enter('parent’s email');
    await expectClosed(p); // the sign-in is cached now
    await prisma.studentSignUpApproval.update({ where: { userId: p.user.id }, data: { requestedAt: new Date(Date.now() - 5 * DAY) } });
    await prisma.user.update({ where: { id: p.user.id }, data: { createdAt: new Date(Date.now() - 5 * DAY) } });
    const both = await Promise.all([approve(p), approve(p)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    await p.call('get', 'student/dashboard').expect(200);
    await until(() => expect(mailTo(p.email)).toHaveLength(1));
    await quiet();
    expect(mailTo(p.email)).toHaveLength(1);
    expect(await prisma.notification.count({ where: { userId: p.user.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { targetId: p.user.id, action: 'sign_up_approval.approved' } })).toBe(1);
    const free = (await freeDays(p))!;
    expect(Math.abs(free.startsAt.getTime() - Date.now())).toBeLessThan(60_000);
    expect(free.endsAt.getTime() - free.startsAt.getTime()).toBe(30 * DAY);
  });

  it('rejects without a message, whatever the switch says, and can approve later', async () => {
    const p = await enter('password');
    await until(() => expect(mailTo(`${tag}-owner@example.com`)).toHaveLength(1));
    await reject(p, 'Wrong number').expect(200);
    await reject(p).expect(200);
    await expectClosed(p, 'ACCOUNT_NOT_APPROVED');
    expect((await me(p)).approval).toMatchObject({ status: 'REJECTED' });
    await setSwitch(false);
    await expectClosed(p, 'ACCOUNT_NOT_APPROVED');
    await setSwitch(true);
    expect((await list(`status=REJECTED&q=${p.email}`)).rows).toMatchObject([{ userId: p.user.id, note: 'Wrong number', how: 'ADMIN', signedUpWith: 'PASSWORD' }]);
    await quiet();
    expect(mailTo(p.email)).toHaveLength(0);
    await approve(p).expect(200);
    await p.call('get', 'student/dashboard').expect(200);
    expect((await reject(p)).status).toBe(409);
    expect((await approve({ ...p, user: { ...p.user, id: randomUUID() } })).status).toBe(404);
  });

  it('turning the switch off lets the waiting in, and on again doesn’t lock them out', async () => {
    const p = await enter('email code');
    await expectClosed(p);
    await setSwitch(false);
    await p.call('get', 'student/dashboard').expect(200);
    expect(await approval(p)).toMatchObject({ status: 'APPROVED', decidedHow: 'SWITCH_OFF', decidedBy: owner.userId });
    await setSwitch(true);
    await p.call('get', 'student/dashboard').expect(200);
  });

  it('clears someone left waiting by an API copy that saw the switch late', async () => {
    const [late, justNow] = [await enter('email code'), await enter('email code')];
    await setSwitch(false);
    await prisma.studentSignUpApproval.updateMany({ where: { userId: { in: [late.user.id, justNow.user.id] } }, data: { status: 'WAITING', requestedAt: new Date() } });
    await prisma.studentSignUpApproval.update({ where: { userId: late.user.id }, data: { requestedAt: new Date(Date.now() - 120_000) } });
    await app.get(SignUpApprovalService).sweep();
    expect(await approval(late)).toMatchObject({ status: 'APPROVED' });
    expect(await approval(justNow)).toMatchObject({ status: 'WAITING' });
    await setSwitch(true);
    expect(await approval(justNow)).toMatchObject({ status: 'APPROVED' });
  });

  it('an institute that adds a waiting student settles it, the demo institute doesn’t, and a Super Admin’s link does', async () => {
    const add = async (orgId: string, name: string, p: Person) => {
      const head = await signInStaff(app, prisma, `${tag}-${name}@example.com`, 'ACADEMIC_HEAD', orgId);
      await head.call('post', 'admin/students', { fullName: 'Asha Rao', phone: p.phone, email: p.email, password: 'Test@12345' }).expect(201);
    };
    const [a, b, c] = [await enter('phone'), await enter('phone'), await enter('password')];
    await add(orgs.real.id, 'h1', a);
    expect(await approval(a)).toMatchObject({ status: 'APPROVED', decidedHow: 'INSTITUTE' });
    await a.call('get', 'student/dashboard').expect(200);
    await add(orgs.demo.id, 'h2', b);
    expect(await approval(b)).toMatchObject({ status: 'WAITING' });
    await expectClosed(b);
    await owner.call('post', `admin/students/${c.user.id}/link-institute`, { accessCode: orgs.real.accessCode }).expect(201);
    expect(await approval(c)).toMatchObject({ status: 'APPROVED', decidedHow: 'ADMIN' });
    await c.call('get', 'student/dashboard').expect(200);
  });

  it('forgets the number when the account is deleted', async () => {
    const p = await enter('phone', orgs.real.accessCode);
    expect((await approval(p))!.contactPhone).toBe(p.phone);
    const head = await signInStaff(app, prisma, `${tag}-h3@example.com`, 'ACADEMIC_HEAD', orgs.real.id);
    await head.call('post', `admin/students/${p.user.id}/delete`, {}).expect(201);
    expect((await approval(p))!.contactPhone).toBeNull();
    expect((await approve(p)).status).toBe(404);
  });
});

describe('the list', () => {
  it('opens for Super Admins only', async () => {
    const waiting = await enter('email code');
    const student = await enter('email code', orgs.real.accessCode);
    const teacher = await signInStaff(app, prisma, `${tag}-teacher@example.com`, 'TEACHER', orgs.real.id);
    const head = await signInStaff(app, prisma, `${tag}-head2@example.com`, 'ACADEMIC_HEAD', orgs.real.id);
    for (const { call } of [student, teacher, head, waiting]) {
      for (const [method, path] of [['get', ''], ['get', '/count'], ['get', '/links'], ['post', '/test-notification'], ['post', `/${waiting.user.id}/approve`], ['post', `/${waiting.user.id}/reject`]] as const) {
        await call(method, `admin/sign-up-approvals${path}`, method === 'post' ? {} : undefined).expect(403);
      }
    }
    expect(await approval(waiting)).toMatchObject({ status: 'WAITING' });
  });

  it('counts, searches by number and email, pages, and shows who came by a link', async () => {
    const before = (await owner.call('get', 'admin/sign-up-approvals/count').expect(200)).body.data;
    const [child, link] = [await enter('parent’s email'), await enter('phone', orgs.real.accessCode)];
    expect((await owner.call('get', 'admin/sign-up-approvals/count')).body.data).toEqual({ ...before, switchedOn: true, waiting: before.waiting + 1 });
    expect(await list(`q=${encodeURIComponent(`+91 ${child.phone}`)}`)).toMatchObject({ total: 1, rows: [{ name: 'Asha', phone: child.phone, email: child.email, signedUpWith: 'PARENT_EMAIL' }] });
    expect((await list(`q=${child.email}&skip=1`))).toMatchObject({ total: 1, rows: [] });
    expect((await list(`status=APPROVED&how=INSTITUTE_LINK&q=${link.phone}`)).rows).toMatchObject([{ instituteName: `${tag}-real`, how: 'INSTITUTE_LINK', signedUpWith: 'PHONE' }]);
    expect((await list(`status=APPROVED&how=ADMIN&q=${link.phone}`)).total).toBe(0);
    expect((await list(`status=APPROVED&link=${orgs.real.id}&q=${link.phone}`)).total).toBe(1);
    expect((await list(`status=APPROVED&link=${orgs.demo.id}&q=${link.phone}`)).total).toBe(0);
    const times = (await list('')).rows.map((r) => r.requestedAt);
    expect(times).toEqual([...times].sort());
  });
});

it('counts who each institute’s link let in, and how many in the last seven days', async () => {
  const of = async () => ((await owner.call('get', 'admin/sign-up-approvals/links').expect(200)).body.data as SignUpApprovalLink[]).find((l) => l.instituteId === orgs.real.id) ?? { total: 0, lastSevenDays: 0 };
  const before = await of();
  const [old] = [await enter('email code', orgs.real.accessCode), await enter('phone', orgs.real.accessCode)];
  await prisma.studentSignUpApproval.update({ where: { userId: old.user.id }, data: { requestedAt: new Date(Date.now() - 8 * DAY) } });
  // Someone we approved ourselves isn't the link's doing.
  await approve(await enter('email code')).expect(200);
  expect(await of()).toEqual({ instituteId: orgs.real.id, name: `${tag}-real`, total: before.total + 2, lastSevenDays: before.lastSevenDays + 1 });
});

it('sends a test notification to this Super Admin’s own phone only, and says when it didn’t go', async () => {
  const push = app.get(PushService);
  const send = jest.spyOn(webpush, 'sendNotification').mockResolvedValue({} as never);
  pushes.mockImplementation((...args: Parameters<PushService['sendToUser']>) => PushService.prototype.sendToUser.apply(push, args));
  const phones = [1, 2, 3].map((i) => `https://push.example.com/${tag}-${i}`);
  const keys = { p256dh: 'p', auth: 'a' };
  for (const endpoint of phones.slice(0, 2)) await owner.call('post', 'student/notifications/push/subscribe', { endpoint, keys }).expect(201);
  const other = await signInStaff(app, prisma, `${tag}-owner2@example.com`, 'SUPER_ADMIN', null);
  superAdmins++;
  await other.call('post', 'student/notifications/push/subscribe', { endpoint: phones[2], keys }).expect(201);
  const test = async (endpoint: string) => (await owner.call('post', 'admin/sign-up-approvals/test-notification', { endpoint }).expect(200)).body.data.sent;

  expect(await test(phones[0]!)).toBe(false); // no keys on the server
  Object.assign(push, { enabled: true });
  try {
    expect(await test(phones[0]!)).toBe(true);
    expect(send.mock.calls.map(([to]) => to.endpoint)).toEqual([phones[0]]);
    expect(JSON.parse(send.mock.calls[0]![1] as string).url).toMatch(/\/admin\/sign-up-approvals$/);
    expect(await test(phones[2]!)).toBe(false); // someone else's phone
    expect(send).toHaveBeenCalledTimes(1);
    send.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));
    expect(await test(phones[1]!)).toBe(false);
    expect(await prisma.pushSubscription.count({ where: { endpoint: { in: phones } } })).toBe(2);
    await owner.call('post', 'admin/sign-up-approvals/test-notification', { endpoint: 'x' }).expect(422);
  } finally {
    Object.assign(push, { enabled: false });
    await prisma.pushSubscription.deleteMany({ where: { endpoint: { in: phones } } });
  }
});

it('a failed email or push never fails a sign-up or an approval', async () => {
  emails.mockRejectedValue(new Error('no mail'));
  pushes.mockRejectedValue(new Error('no push'));
  const p = await enter('password');
  await approve(p).expect(200);
  await p.call('get', 'student/dashboard').expect(200);
});

it('reminds once a day at 9 AM in India, only about those who waited over 12 hours', async () => {
  const service = app.get(SignUpApprovalService);
  await app.get(RedisService).client.flushall();
  const p = await enter('email code');
  await until(() => expect(mailTo(`${tag}-owner@example.com`)).toHaveLength(1));
  await prisma.studentSignUpApproval.updateMany({ where: { status: 'WAITING', userId: { not: p.user.id } }, data: { status: 'APPROVED' } });
  const nine = (day: number) => new Date(`2030-01-0${day}T03:35:00Z`);
  await prisma.studentSignUpApproval.update({ where: { userId: p.user.id }, data: { requestedAt: new Date(nine(1).getTime() - 3_600_000) } });
  emails.mockClear();
  await service.sweep(nine(1));
  expect(emails).not.toHaveBeenCalled();
  await service.sweep(new Date('2030-01-02T08:00:00Z'));
  expect(emails).not.toHaveBeenCalled();
  await Promise.all([service.sweep(nine(2)), service.sweep(nine(2))]);
  await service.sweep(nine(2));
  expect(mailTo(`${tag}-owner@example.com`)).toHaveLength(1);
  expect(mailTo(`${tag}-owner@example.com`)[0]![0].subject).toContain(': 1');
  expect(await approval(p)).toMatchObject({ status: 'WAITING' });
});
