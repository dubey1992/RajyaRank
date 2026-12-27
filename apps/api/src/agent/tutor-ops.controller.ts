import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { runAccuracySetSchema, updateTutorLimitSchema, type RunAccuracySet, type UpdateTutorLimit } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AccuracySetService } from './accuracy-set.service';
import { TutorOpsService } from './tutor-ops.service';

@Controller('admin/tutor-health')
export class TutorOpsController {
  constructor(
    private readonly ops: TutorOpsService,
    private readonly accuracySet: AccuracySetService,
  ) {}

  @Get()
  @RequirePermission('org.manage', { roles: ['SUPER_ADMIN'] })
  health() {
    return this.ops.health();
  }

  @Put('limit')
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  setLimit(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(updateTutorLimitSchema)) body: UpdateTutorLimit) {
    return this.ops.setDailyLimit(principal, body.dailyLimitUsd);
  }

  /** Without `confirm` this only prices a run (OL-13 part 7). AAL2 because,
   *  with it, this is the one admin action on this page that spends real
   *  money by itself, the same reason setLimit needs it. */
  @Post('accuracy-run')
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  accuracyRun(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(runAccuracySetSchema)) body: RunAccuracySet) {
    return this.accuracySet.run(principal, body.confirm);
  }
}
