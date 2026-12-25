import { Body, Controller, Get, Put } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { updateTutorLimitSchema, type UpdateTutorLimit } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { TutorOpsService } from './tutor-ops.service';

@Controller('admin/tutor-health')
export class TutorOpsController {
  constructor(private readonly ops: TutorOpsService) {}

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
}
