import { Body, Controller, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { z } from 'zod';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CurrentAffairsDraftService } from './current-affairs-draft.service';

const generateSchema = z.object({ dateFor: z.string().min(1).optional() });

/** AU-08: same `content.create` permission as hand-writing a current affair
 *  (current-affairs.controller.ts) — generating a draft is just another way
 *  to create one, not a separate capability. Lives in AgentModule, not
 *  CurrentAffairsModule, for the same reason PaperReaderService/
 *  WrittenAnswerMarkingService do: it needs the Claude client and
 *  OfficialSitesService, both already AgentModule providers. */
@Controller('admin/current-affairs')
export class CurrentAffairsDraftController {
  constructor(private readonly draft: CurrentAffairsDraftService) {}

  @Post('draft')
  @RequirePermission('content.create')
  generate(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(generateSchema)) body: { dateFor?: string }) {
    return this.draft.generate(principal, body.dateFor);
  }
}
