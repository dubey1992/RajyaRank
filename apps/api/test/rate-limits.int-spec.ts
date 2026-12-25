/** SEC-06 — two API servers share one limit. Requires Postgres + a seeded DB. Run: pnpm test:integration. */
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { RedisService } from '../src/redis/redis.service';

let servers: INestApplication[];
beforeAll(async () => {
  servers = await Promise.all([1, 2].map(async () => {
    const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz'] });
    return app.init();
  }));
  await servers[0]!.get(RedisService).client.flushall();
}, 60_000);
afterAll(async () => {
  await Promise.all(servers.map((s) => s.close()));
});

it('counts sign-in tries on both servers together, and says when to try again', async () => {
  const seen: string[] = [];
  let last!: request.Response;
  for (let i = 0; i < 14; i++) {
    last = await request(servers[i % 2]!.getHttpServer()).post('/api/v1/auth/student/login').send({ email: `nobody-${i}@example.com`, password: 'Wrong@12345' });
    seen.push(last.body.error.code);
  }
  // The route allows 10 a minute; a new address each time keeps the account lockout out of it.
  expect(seen).toEqual([...Array(10).fill('AUTH_INVALID_CREDENTIALS'), ...Array(4).fill('RATE_LIMITED')]);
  expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
});

it('never limits the load balancer’s health check', async () => {
  for (let i = 0; i < 130; i++) if ((await request(servers[0]!.getHttpServer()).get('/healthz')).status !== 200) throw new Error(`Refused at ${i}`);
});
