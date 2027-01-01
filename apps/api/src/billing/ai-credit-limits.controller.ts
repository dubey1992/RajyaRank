import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { setAiCreditLimitSchema, switchAiCreditsOffSchema, type SetAiCreditLimit, type SwitchAiCreditsOff } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AiCreditLimitsService } from './ai-credit-limits.service';

const HEAD_ONLY = { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD' as const] };
const LIMIT = new ZodValidationPipe(setAiCreditLimitSchema);

/** Academic Head: credit limits for one person or one batch (CL-03). Same
 *  permission as the AI Credits page. */
@Controller('academic/ai-credits/limits')
export class AiCreditLimitsController {
  constructor(private readonly limits: AiCreditLimitsService) {}

  @Get()
  @RequirePermission('course.manage', HEAD_ONLY)
  view(@CurrentPrincipal() p: Principal) {
    return this.limits.view(p);
  }

  @Put('staff/:userId')
  @RequirePermission('course.manage', HEAD_ONLY)
  staff(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(LIMIT) body: SetAiCreditLimit) {
    return this.limits.setStaffLimit(p, userId, body.monthlyLimit);
  }

  @Put('batches/:batchId')
  @RequirePermission('course.manage', HEAD_ONLY)
  batch(@CurrentPrincipal() p: Principal, @Param('batchId') batchId: string, @Body(LIMIT) body: SetAiCreditLimit) {
    return this.limits.setBatchLimit(p, batchId, body.monthlyLimit);
  }

  @Post('people/:userId/off')
  @HttpCode(200)
  @RequirePermission('course.manage', HEAD_ONLY)
  off(@CurrentPrincipal() p: Principal, @Param('userId') userId: string, @Body(new ZodValidationPipe(switchAiCreditsOffSchema)) body: SwitchAiCreditsOff) {
    return this.limits.switchOff(p, userId, body.reason);
  }

  @Post('people/:userId/on')
  @HttpCode(200)
  @RequirePermission('course.manage', HEAD_ONLY)
  on(@CurrentPrincipal() p: Principal, @Param('userId') userId: string) {
    return this.limits.switchOn(p, userId);
  }
}
