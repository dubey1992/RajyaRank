import { Body, Controller, Post } from '@nestjs/common';
import type { Principal } from '@rajyarank/auth';
import { z } from 'zod';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequirePermission } from '../authz/decorators';
import { RequireFeature } from '../feature-flags/feature.guard';
import { PaymentsService } from './payments.service';

// Not .uuid() — real Product ids are UUIDs, but seeded dev catalog rows use
// human-readable fixed ids (e.g. seed-ai-credit-pack-small), same relaxed
// shape as CreateOrder.productId in payment.ts.
const createTopUpOrderSchema = z.object({ productId: z.string().min(1).max(80) });

/** Academic Head buying an AI-credits top-up pack — see PaymentsService.
 *  createTopUpOrder's own doc comment for why this is a separate endpoint
 *  from the student /orders flow. Confirmation reuses the existing, kind-
 *  agnostic POST /payments/razorpay/verify unchanged. */
@Controller('academic/ai-credits/top-up')
export class AiCreditTopUpController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @RequireFeature('ai_credit_top_ups')
  @RequirePermission('course.manage', { assurance: 'AAL2', bypassSubscriptionGate: true, roles: ['ACADEMIC_HEAD'] })
  create(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(createTopUpOrderSchema)) body: { productId: string }) {
    return this.payments.createTopUpOrder(p, body.productId);
  }
}
