import { ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectThrottlerOptions, InjectThrottlerStorage, ThrottlerGuard, type ThrottlerModuleOptions, type ThrottlerRequest, type ThrottlerStorage } from '@nestjs/throttler';
import type { Request } from 'express';
import type { ApiEnv } from '@rajyarank/config/env';
import { accessTokenFrom } from '../../auth/access-token';
import { TokenService } from '../../auth/token.service';
import { ENV } from '../../config/config.module';
import { PUBLIC_PAGE_KEY } from '../decorators/public-page.decorator';

/** Metadata key @Throttle({ default: { limit } }) writes. */
const ROUTE_LIMIT_KEY = 'THROTTLER:LIMITdefault';
/** How many times the usual limit an address gets on a @PublicPage() route. */
export const PUBLIC_PAGE_TIMES = 10;

/**
 * Counts requests per visitor. Signed-in people are counted by account: the
 * website's server fetches pages on behalf of every student from a few shared
 * addresses, and many phones share one mobile-network address, so counting
 * them by IP would let one busy group block everyone.
 *
 * Routes with their own @Throttle (login, codes, contact forms) always count
 * by IP, so holding a valid session never buys extra guesses there. An
 * unverifiable token also falls back to IP; made-up tokens get no new counter.
 *
 * Pages for visitors who aren't signed in all reach the API from the website's
 * few addresses, so an address gets more on @PublicPage() routes. A person who
 * is signed in keeps the usual limit there.
 */
@Injectable()
export class VisitorThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storage: ThrottlerStorage,
    reflector: Reflector,
    private readonly tokens: TokenService,
    @Inject(ENV) private readonly env: ApiEnv,
  ) {
    super(options, storage, reflector);
  }

  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    // TESTING ONLY: see AUTH_DEV_SKIP_RATE_LIMIT's definition in env.ts.
    if (this.env.APP_ENV === 'local' && this.env.AUTH_DEV_SKIP_RATE_LIMIT) return true;
    const publicPage = this.reflector.get<boolean>(PUBLIC_PAGE_KEY, props.context.getHandler());
    if (publicPage) {
      const { req } = this.getRequestResponse(props.context);
      if ((await this.getTracker(req as Request, props.context)).startsWith('ip:')) props = { ...props, limit: props.limit * PUBLIC_PAGE_TIMES };
    }
    return super.handleRequest(props);
  }

  protected override async getTracker(req: Request, ctx?: ExecutionContext): Promise<string> {
    const ownLimit = ctx && this.reflector.getAllAndOverride(ROUTE_LIMIT_KEY, [ctx.getHandler(), ctx.getClass()]) !== undefined;
    const token = ownLimit ? null : accessTokenFrom(req, this.env);
    if (token) {
      try {
        return `user:${this.tokens.verifyAccess(token).sub}`;
      } catch {
        /* expired or invalid: count by address */
      }
    }
    return `ip:${req.ip}`;
  }
}
