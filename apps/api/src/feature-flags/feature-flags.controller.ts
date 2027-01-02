import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { FEATURE_KEYS, featureKeySchema, updateFeatureFlagSchema, type FeatureKey, type UpdateFeatureFlag } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { FeatureFlagsService } from './feature-flags.service';

@Controller()
export class FeatureFlagsController {
  constructor(private readonly features: FeatureFlagsService) {}

  /** What is paused for a signed-out visitor. Signed-in people get their own
   *  list in /auth/me. `known` lets the website tell a switch that is on from
   *  one this API doesn't have yet, since the website goes live first. */
  @Public()
  @PublicPage()
  @Get('features')
  async paused() {
    return { paused: await this.features.pausedFor(), known: FEATURE_KEYS };
  }

  @Get('admin/feature-flags')
  @RequirePermission('org.manage', { roles: ['SUPER_ADMIN'] })
  list() {
    return this.features.list();
  }

  @Put('admin/feature-flags/:key')
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  update(
    @CurrentPrincipal() principal: Principal,
    @Param('key', new ZodValidationPipe(featureKeySchema)) key: FeatureKey,
    @Body(new ZodValidationPipe(updateFeatureFlagSchema)) body: UpdateFeatureFlag,
  ) {
    return this.features.update(principal, key, body);
  }
}
