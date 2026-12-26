import { Body, Controller, Get, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { subscribeStudentPlanSchema, confirmStudentPlanPaymentSchema, type SubscribeStudentPlan, type ConfirmStudentPlanPayment } from '@rajyarank/contracts';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireFeature } from '../feature-flags/feature.guard';
import { StudentSubscriptionsService } from './student-subscriptions.service';

/** Student self-serve: the 5 self-learning plans (Free/Subject/Class/
 *  Family/Early Years, Phase 11) — see student-subscriptions.service.ts's
 *  own doc comment for why these are separate from academic-billing.
 *  controller.ts's institution plans. No @RequirePermission role gating
 *  here (any authenticated principal can reach the route) — the STUDENT-
 *  only restriction is enforced inside each service method instead, same
 *  pattern as PaymentsService.createOrder/parent-consent.service.ts, since
 *  a STAFF principal must be rejected, not merely scoped differently. */
@Controller('self-learning/plans')
export class SelfLearningPlansController {
  constructor(private readonly plans: StudentSubscriptionsService) {}

  @Public()
  @PublicPage()
  @Get()
  list() {
    return this.plans.listPlans();
  }

  @Get('mine')
  mine(@CurrentPrincipal() p: Principal) {
    return this.plans.getMySubscription(p);
  }

  // Only the start is paused: verify and cancel must keep working for people
  // who have already paid.
  @Post('subscribe')
  @RequireFeature('self_learning')
  subscribe(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(subscribeStudentPlanSchema)) body: SubscribeStudentPlan) {
    return this.plans.subscribe(p, body);
  }

  @Post('subscribe/verify')
  verify(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(confirmStudentPlanPaymentSchema)) body: ConfirmStudentPlanPayment) {
    return this.plans.confirmPayment(p, body);
  }

  /** Autopay for the plan the student already has. Approved with
   *  subscribe/verify, turned off with cancel. */
  @Post('autopay')
  @RequireFeature('one_student_plan')
  autopay(@CurrentPrincipal() p: Principal) {
    return this.plans.turnAutopayOn(p);
  }

  @Post('cancel')
  cancel(@CurrentPrincipal() p: Principal) {
    return this.plans.cancelSubscription(p);
  }
}
