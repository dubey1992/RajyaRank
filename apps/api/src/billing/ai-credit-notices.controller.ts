import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@rajyarank/auth';
import { aiCreditStatementPdfQuerySchema } from '@rajyarank/contracts';
import { RequirePermission } from '../authz/decorators';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AiCreditNoticesService } from './ai-credit-notices.service';

const HEAD_ONLY = { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD' as const] };

/** Academic Head: the last alert and the monthly statements (UF-06). Same
 *  permission as the AI Credits page. */
@Controller('academic/ai-credits/statements')
export class AiCreditNoticesController {
  constructor(private readonly notices: AiCreditNoticesService) {}

  @Get()
  @RequirePermission('course.manage', HEAD_ONLY)
  view(@CurrentPrincipal() p: Principal) {
    return this.notices.view(p);
  }

  @Get(':id/pdf')
  @RequirePermission('course.manage', HEAD_ONLY)
  async pdf(@CurrentPrincipal() p: Principal, @Param('id') id: string, @Query(new ZodValidationPipe(aiCreditStatementPdfQuerySchema as never)) query: { locale: 'hi' | 'en' }, @Res() res: Response) {
    const { month, file } = await this.notices.pdf(p, id, query.locale);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="ai-credits-${month}.pdf"`);
    res.send(file);
  }
}
