import { Body, Controller, Param, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { agentFeedbackRequestSchema, type AgentFeedbackRequest } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AgentFeedbackService } from './agent-feedback.service';

/** No @RequirePermission here deliberately, same as AgentController: any
 *  signed-in chat user may flag their own reply. Ownership is checked inside
 *  the service, not here. */
@Controller('agent/chat')
export class AgentFeedbackController {
  constructor(private readonly feedback: AgentFeedbackService) {}

  @Post(':messageId/feedback')
  async submit(
    @CurrentPrincipal() principal: Principal,
    @Param('messageId') messageId: string,
    @Body(new ZodValidationPipe(agentFeedbackRequestSchema)) body: AgentFeedbackRequest,
  ): Promise<{ ok: true }> {
    await this.feedback.submit(principal, messageId, body);
    return { ok: true };
  }
}
