import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Principal } from '@rajyarank/auth';
import type { FeatureKey } from '@rajyarank/contracts';
import { FeatureFlagsService } from './feature-flags.service';

const FEATURE_META = 'rr:feature';

/** Refuses the route with FEATURE_PAUSED while the switch is off for the
 *  caller. Don't put it on a route that finishes a payment already started. */
export const RequireFeature = (key: FeatureKey) => SetMetadata(FEATURE_META, key);

/** Runs after the access and permission guards, so the caller is known. */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly features: FeatureFlagsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<FeatureKey | undefined>(FEATURE_META, [ctx.getHandler(), ctx.getClass()]);
    if (key) await this.features.assertOn(key, ctx.switchToHttp().getRequest<{ principal?: Principal }>().principal);
    return true;
  }
}
