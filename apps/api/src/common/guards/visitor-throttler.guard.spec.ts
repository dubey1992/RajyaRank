import { Controller, Get, Module, Post } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Throttle, ThrottlerModule } from '@nestjs/throttler';
import { TokenService } from '../../auth/token.service';
import { ENV } from '../../config/config.module';
import { PublicPage } from '../decorators/public-page.decorator';
import { VisitorThrottlerGuard } from './visitor-throttler.guard';

const env = { JWT_ACCESS_SECRET: 'x'.repeat(40), ACCESS_TOKEN_TTL: 600, WEB_PUBLIC_URL: 'https://web.test' };

@Controller()
class ProbeController {
  @Get('open') open() { return 'ok'; }
  @PublicPage()
  @Get('page') page() { return 'ok'; }
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  @Post('login') login() { return 'ok'; }
}

@Module({
  imports: [JwtModule.register({}), ThrottlerModule.forRoot([{ ttl: 60_000, limit: 3 }])],
  controllers: [ProbeController],
  providers: [TokenService, { provide: ENV, useValue: env }, { provide: APP_GUARD, useClass: VisitorThrottlerGuard }],
})
class ProbeModule {}

describe('VisitorThrottlerGuard', () => {
  let app: NestExpressApplication;
  let base: string;
  let token: (sub: string) => string;

  beforeEach(async () => {
    app = await NestFactory.create<NestExpressApplication>(ProbeModule, { logger: false });
    app.set('trust proxy', 1); // same as main.ts behind the load balancer
    await app.listen(0);
    base = (await app.getUrl()).replace('[::1]', 'localhost');
    const tokens = app.get(TokenService);
    token = (sub) => tokens.signAccess({ sub, kind: 'STUDENT', sid: 's', aud: 'student', assurance: 'AAL1' });
  });
  afterEach(() => app.close());

  /** Sends n requests; `from` is the X-Forwarded-For the load balancer would pass on. */
  async function hit(n: number, from: string, path = 'open', headers: Record<string, string> = {}) {
    const codes: number[] = [];
    for (let i = 0; i < n; i++) {
      const res = await fetch(`${base}/${path}`, { method: path === 'login' ? 'POST' : 'GET', headers: { 'x-forwarded-for': from, ...headers } });
      codes.push(res.status);
    }
    return codes;
  }

  it('one busy visitor does not use up the limit of another', async () => {
    expect(await hit(4, '1.1.1.1')).toEqual([200, 200, 200, 429]);
    expect(await hit(1, '2.2.2.2')).toEqual([200]);
  });

  it('ignores an address the caller put in the header itself', async () => {
    await hit(3, '9.9.9.1, 1.1.1.1');
    expect(await hit(1, '9.9.9.2, 1.1.1.1')).toEqual([429]);
  });

  it('counts signed-in people separately on a shared address, and one person together across addresses', async () => {
    const a = { authorization: `Bearer ${token('a')}` };
    expect(await hit(4, '1.1.1.1', 'open', a)).toEqual([200, 200, 200, 429]);
    expect(await hit(1, '1.1.1.1', 'open', { authorization: `Bearer ${token('b')}` })).toEqual([200]);
    expect(await hit(1, '2.2.2.2', 'open', a)).toEqual([429]);
  });

  it('made-up tokens do not get a fresh counter', async () => {
    await hit(3, '1.1.1.1');
    expect(await hit(1, '1.1.1.1', 'open', { authorization: 'Bearer made-up' })).toEqual([429]);
  });

  it('an address gets ten times as much on a public page, and still has a limit', async () => {
    const codes = await hit(31, '1.1.1.1', 'page');
    expect(codes.slice(0, 30).every((c) => c === 200)).toBe(true);
    expect(codes[30]).toBe(429);
    // Other routes are not affected, and a made-up token gains nothing.
    expect(await hit(4, '1.1.1.1')).toEqual([200, 200, 200, 429]);
    expect(await hit(1, '1.1.1.1', 'page', { authorization: 'Bearer made-up' })).toEqual([429]);
  });

  it('a signed-in person keeps the usual limit on a public page', async () => {
    expect(await hit(4, '1.1.1.1', 'page', { authorization: `Bearer ${token('a')}` })).toEqual([200, 200, 200, 429]);
  });

  it('login-type routes count by address even with a valid session', async () => {
    await hit(2, '1.1.1.1', 'login');
    expect(await hit(1, '1.1.1.1', 'login', { authorization: `Bearer ${token('a')}` })).toEqual([429]);
    expect(await hit(1, '2.2.2.2', 'login')).toEqual([200 + 1]);
  });
});
