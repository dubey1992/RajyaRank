import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Principal } from '@rajyarank/auth';
import { buyStudentPlanSchema, type BuyStudentPlan } from '@rajyarank/contracts';
import { StudentPlanPurchasesService } from '../billing/student-plan-purchases.service';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { Public } from '../common/decorators/public.decorator';
import { PublicPage } from '../common/decorators/public-page.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequireFeature } from '../feature-flags/feature.guard';
import { fbMetaOf } from './payments.controller';
import { PaymentsService } from './payments.service';

/** Buying a student plan once for 1, 3 or 12 months. It sits here, not with the
 *  other self-learning/plans routes, because it makes an ordinary order; the
 *  payment is confirmed by POST payments/razorpay/verify. */
@Controller('self-learning/plans')
export class PlanPurchasesController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly purchases: StudentPlanPurchasesService,
  ) {}

  /** Exams a one-exam plan can be bought for. */
  @Public()
  @PublicPage()
  @Get('exams')
  exams() {
    return this.purchases.choices();
  }

  @Post('buy')
  @RequireFeature('self_learning')
  buy(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(buyStudentPlanSchema)) body: BuyStudentPlan, @Req() req: Request) {
    return this.payments.buyPlan(p, body, fbMetaOf(req));
  }
}
