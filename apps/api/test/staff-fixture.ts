/** Institutes and signed-in staff for tests about who can reach what. */
process.env.AUTH_DEV_SKIP_MFA = 'true';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { RoleKey } from '@rajyarank/auth';
import type { PrismaClient } from '@prisma/client';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { VisitorThrottlerGuard } from '../src/common/guards/visitor-throttler.guard';

/** The seeded staff all have this password, on local databases only. */
const PASSWORD = 'RajyaRank@Dev1';
export type Call = (method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => request.Test;

/** The real API without its requests-per-minute limit. overrideGuard can't
 *  reach a guard registered with APP_GUARD, so it is turned off on the class. */
export async function startApi(): Promise<INestApplication> {
  VisitorThrottlerGuard.prototype.canActivate = async () => true;
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
  await app.init();
  return app;
}

/** An institute with a paid licence, so nothing is refused only because of billing. */
export async function institute(prisma: PrismaClient, code: string) {
  const plan = await prisma.subscriptionPlan.findFirstOrThrow({ where: { active: true } });
  return prisma.organization.create({
    data: { name: code, code, subscription: { create: { planId: plan.id, billingCycle: 'MONTHLY', status: 'ACTIVE', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000) } } },
  });
}

/** Creates one staff member and signs them in over HTTP. */
export async function signInStaff(app: INestApplication, prisma: PrismaClient, email: string, role: RoleKey, orgId: string | null): Promise<{ userId: string; call: Call }> {
  const { passwordHash } = await prisma.user.findFirstOrThrow({ where: { email: 'super-admin@rajyarank.dev' }, select: { passwordHash: true } });
  const { id: roleId } = await prisma.role.findUniqueOrThrow({ where: { key: role } });
  const user = await prisma.user.create({
    data: {
      kind: 'STAFF', status: 'ACTIVE', email, emailVerified: true, mfaEnabled: true, passwordHash, displayName: email, orgId,
      staffProfile: { create: { fullName: email, workEmail: email } },
      roles: { create: { roleId } },
      ...(orgId ? { assignments: { create: { scope: 'ORG', orgId } } } : {}),
    },
  });
  const res = await request(app.getHttpServer()).post('/api/v1/auth/staff/login').send({ workEmail: email, password: PASSWORD });
  if (res.status >= 300) throw new Error(`Sign-in failed for ${email}: ${JSON.stringify(res.body)}`);
  const cookie = (res.headers['set-cookie'] as unknown as string[]).map((c) => c.split(';')[0]).join('; ');
  const csrf = /rr_csrf=([^;]*)/.exec(cookie)?.[1] ?? '';
  return { userId: user.id, call: (method, path, body) => request(app.getHttpServer())[method](`/api/v1/${path}`).set({ Cookie: cookie, 'x-csrf-token': csrf }).send(body) };
}
