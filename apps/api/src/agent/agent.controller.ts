import { Body, Controller, Get, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { agentChatRequestSchema, type AgentChatRequest } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AgentService } from './agent.service';

/** No @RequirePermission here deliberately — every role (student or staff)
 *  may reach this endpoint, and AgentService itself branches on
 *  principal.kind to decide which chat kind and tool set apply. Each
 *  individual tool still gets its own permission check (ToolRegistryService),
 *  same as any other write/read path in this app. */
@Controller('agent')
export class AgentController {
  constructor(private readonly agent: AgentService) {}

  @Post('chat')
  chat(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(agentChatRequestSchema)) body: AgentChatRequest) {
    return this.agent.chat(principal, body);
  }

  @Get('tutor-status')
  tutorStatus(@CurrentPrincipal() principal: Principal) {
    return this.agent.getTutorStatus(principal);
  }
}
