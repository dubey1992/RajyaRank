import { Body, Controller, Get, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import {
  setAutoTopUpSchema,
  setAssistantPausedSchema,
  setStudentDailyLimitSchema,
  type SetAutoTopUp,
  type SetAssistantPaused,
  type SetStudentDailyLimit,
} from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { AppError } from '../common/errors/app-error';
import { AiCreditTopUpLinksService } from './ai-credit-top-up-links.service';
import { AiCreditsService } from './ai-credits.service';

/** Academic Head: the Inst-AI-Credits admin page (Phase 11) — same
 *  permission shape as AcademicBillingController (course.manage +
 *  explicit ACADEMIC_HEAD role, bypassing the subscription gate since an
 *  institute whose subscription just lapsed still needs to see/manage its
 *  AI credits, e.g. to pause the assistant rather than let it silently
 *  fail). */
@Controller('academic/ai-credits')
export class AiCreditsController {
  constructor(
    private readonly aiCredits: AiCreditsService,
    private readonly topUpLinks: AiCreditTopUpLinksService,
  ) {}

  private orgId(p: Principal): string {
    if (!p.orgId) throw AppError.conflict('You are not linked to an institution.');
    return p.orgId;
  }

  @Get()
  @RequirePermission('course.manage', { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  balance(@CurrentPrincipal() p: Principal) {
    return this.aiCredits.getBalance(this.orgId(p));
  }

  @Get('usage')
  @RequirePermission('course.manage', { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  usage(@CurrentPrincipal() p: Principal) {
    return this.aiCredits.getUsageBreakdown(this.orgId(p));
  }

  @Get('top-up-packs')
  @RequirePermission('course.manage', { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  topUpPacks() {
    return this.aiCredits.listTopUpPacks();
  }

  @Get('auto-top-up')
  @RequirePermission('course.manage', { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  autoTopUp(@CurrentPrincipal() p: Principal) {
    return this.topUpLinks.view(p, this.orgId(p));
  }

  @Post('auto-top-up')
  @RequirePermission('course.manage', { assurance: 'AAL2', bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  setAutoTopUp(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(setAutoTopUpSchema)) body: SetAutoTopUp) {
    return this.topUpLinks.save(p, this.orgId(p), body);
  }

  @Post('pause')
  @RequirePermission('course.manage', { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  setPaused(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(setAssistantPausedSchema)) body: SetAssistantPaused) {
    return this.aiCredits.setPaused(p, this.orgId(p), body.paused);
  }

  // AT-02 — the per-student daily cap on institute-paid STUDENT_TUTOR turns.
  @Post('student-daily-limit')
  @RequirePermission('course.manage', { bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  setStudentDailyLimit(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(setStudentDailyLimitSchema)) body: SetStudentDailyLimit) {
    return this.aiCredits.setStudentDailyLimit(p, this.orgId(p), body.limit);
  }
}
