import { ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectThrottlerOptions, InjectThrottlerStorage, ThrottlerGuard, type ThrottlerModuleOptions, type ThrottlerStorage } from '@nestjs/throttler';
import type { Request } from 'express';
import type { ApiEnv } from '@rajyarank/config/env';
import { accessTokenFrom } from '../../auth/access-token';
import { TokenService } from '../../auth/token.service';
import { ENV } from '../../config/config.module';

/** Metadata key @Throttle({ default: { limit } }) writes. */
const ROUTE_LIMIT_KEY = 'THROTTLER:LIMITdefault';

/**
 * Counts requests per visitor. Signed-in people are counted by account: the
 * website's server fetches pages on behalf of every student from a few shared
 * addresses, and many phones share one mobile-network address, so counting
 * them by IP would let one busy group block everyone.
 *
 * Routes with their own @Throttle (login, codes, contact forms) always count
 * by IP, so holding a valid session never buys extra guesses there. An
 * unverifiable token also falls back to IP; made-up tokens get no new counter.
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
