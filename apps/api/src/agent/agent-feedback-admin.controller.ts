import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { reviewAgentFeedbackSchema, type ReviewAgentFeedback } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AgentFeedbackService } from './agent-feedback.service';

/** The Super Admin's weekly review list for "This looks wrong" reports
 *  (OL-13 part 6). */
@Controller('admin/agent-feedback')
export class AgentFeedbackAdminController {
  constructor(private readonly feedback: AgentFeedbackService) {}

  @Get()
  @RequirePermission('org.manage', { roles: ['SUPER_ADMIN'] })
  list(@Query('status') status?: string) {
    return this.feedback.list(status === 'OPEN' || status === 'REVIEWED' ? status : undefined);
  }

  @Post(':id/review')
  @RequirePermission('org.manage', { assurance: 'AAL2', roles: ['SUPER_ADMIN'] })
  review(
    @CurrentPrincipal() principal: Principal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(reviewAgentFeedbackSchema)) body: ReviewAgentFeedback,
  ) {
    return this.feedback.review(principal, id, body.addedToTestSet);
  }
}
