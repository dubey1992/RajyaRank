import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Principal } from '@rajyarank/auth';
import { aiActivityQuerySchema, type AiActivityQuery } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AiCreditActivityService } from './ai-credit-activity.service';

const HEAD_ONLY = { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD' as const] };
const QUERY = new ZodValidationPipe<AiActivityQuery>(aiActivityQuerySchema as never);

/** Academic Head: who used the institute's AI credits, when and for what
 *  (CL-02). Same permission as the AI Credits page. */
@Controller('academic/ai-credits')
export class AiCreditActivityController {
  constructor(private readonly activity: AiCreditActivityService) {}

  @Get('activity')
  @RequirePermission('course.manage', HEAD_ONLY)
  list(@CurrentPrincipal() p: Principal, @Query(QUERY) query: AiActivityQuery) {
    return this.activity.list(p, query);
  }

  @Get('summary')
  @RequirePermission('course.manage', HEAD_ONLY)
  summary(@CurrentPrincipal() p: Principal, @Query(QUERY) query: AiActivityQuery) {
    return this.activity.summary(p, query);
  }

  // @Res skips the response envelope. Sent in parts, so a year of a large
  // institute's use never sits in memory at once.
  @Get('activity/export')
  @RequirePermission('course.manage', HEAD_ONLY)
  async export(@CurrentPrincipal() p: Principal, @Query(QUERY) query: AiActivityQuery, @Res() res: Response) {
    const parts = await this.activity.csv(p, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ai-credits-${query.from}-to-${query.to}.csv"`);
    try {
      for await (const part of parts) {
        if (res.destroyed) return;
        if (!res.write(part)) await new Promise<void>((go) => { res.once('drain', go); res.once('close', go); });
      }
      res.end();
    } catch (err) {
      res.destroy(err as Error); // a cut-off download must not look complete
    }
  }
}
