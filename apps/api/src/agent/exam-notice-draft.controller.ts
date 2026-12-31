import { Body, Controller, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { z } from 'zod';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ExamNoticeDraftService } from './exam-notice-draft.service';

const generateSchema = z.object({ examId: z.guid() });

/** AU-09: same `content.create` permission as hand-writing an official
 *  notice (official-notices.controller.ts) — checking for a draft is just
 *  another way to create one, not a separate capability. Lives in
 *  AgentModule, not a new OfficialNoticesModule, for the same reason
 *  CurrentAffairsDraftController does: it needs the Claude client and
 *  OfficialSitesService, both already AgentModule providers. */
@Controller('admin/official-notices')
export class ExamNoticeDraftController {
  constructor(private readonly draft: ExamNoticeDraftService) {}

  @Post('draft')
  @RequirePermission('content.create')
  generate(@CurrentPrincipal() principal: Principal, @Body(new ZodValidationPipe(generateSchema)) body: { examId: string }) {
    return this.draft.generate(principal, body.examId);
  }
}
