import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { saveSyllabusDraftSchema, type SaveSyllabusDraft } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { SyllabusDraftService } from './syllabus-draft.service';

/** Students hold no permission codes: the service checks the account kind and
 *  finds only the signed-in student's own drafts. */
@Controller('student/syllabus-drafts')
export class SyllabusDraftController {
  constructor(private readonly drafts: SyllabusDraftService) {}

  @Get('latest')
  latest(@CurrentPrincipal() p: Principal) {
    return this.drafts.latest(p);
  }

  @Get(':id')
  get(@CurrentPrincipal() p: Principal, @Param('id') id: string) {
    return this.drafts.get(p, id);
  }

  @Post(':id/save')
  save(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Body(new ZodValidationPipe(saveSyllabusDraftSchema)) body: SaveSyllabusDraft) {
    return this.drafts.save(p, id, body);
  }
}
