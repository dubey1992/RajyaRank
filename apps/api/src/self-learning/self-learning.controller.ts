import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import {
  selfLearningOnboardingSchema,
  submitPlacementSchema,
  type SelfLearningOnboarding,
  type SubmitPlacement,
} from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireFeature } from '../feature-flags/feature.guard';
import { SelfLearningService } from './self-learning.service';

@Controller('self-learning')
export class SelfLearningController {
  constructor(private readonly selfLearning: SelfLearningService) {}

  @Public()
  @PublicPage()
  @Get('exam-options')
  examOptions() {
    return this.selfLearning.examOptions();
  }

  @Get('goals')
  goals(@CurrentPrincipal() principal: Principal) {
    return this.selfLearning.goals(principal);
  }

  @Post('onboard')
  @RequireFeature('self_learning')
  onboard(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(selfLearningOnboardingSchema)) body: SelfLearningOnboarding) {
    return this.selfLearning.onboard(principal, body);
  }

  @Post('placement/start')
  @RequireFeature('self_learning')
  startPlacement(@CurrentPrincipal() principal: Principal) {
    return this.selfLearning.startPlacement(principal);
  }

  @Post('placement/:id/submit')
  @RequireFeature('self_learning')
  submitPlacement(
    @CurrentPrincipal() principal: Principal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(submitPlacementSchema)) body: SubmitPlacement,
  ) {
    return this.selfLearning.submitPlacement(principal, id, body);
  }

  @Get('path')
  @RequireFeature('self_learning')
  path(@CurrentPrincipal() principal: Principal) {
    return this.selfLearning.path(principal);
  }
}
