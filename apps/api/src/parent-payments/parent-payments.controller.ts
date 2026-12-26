import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Principal } from '@rajyarank/auth';
import { askParentToPaySchema, confirmParentPaymentSchema, parentCheckoutSchema, parentPaymentTokenSchema, type AskParentToPay, type ConfirmParentPayment, type ParentCheckout } from '@rajyarank/contracts';
import { CurrentPrincipal } from '../common/decorators/current-principal.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ParentPaymentsService } from './parent-payments.service';

@Controller('student/parent-payments')
export class StudentParentPaymentsController {
  constructor(private readonly service: ParentPaymentsService) {}

  @Get()
  waiting(@CurrentPrincipal() p: Principal) {
    return this.service.waiting(p);
  }

  @Post()
  ask(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(askParentToPaySchema)) body: AskParentToPay) {
    return this.service.ask(p, body);
  }
}

/** The parent has no account. The token comes in the body, not the address,
 *  because addresses are written to the logs. */
@Public()
@Throttle({ default: { limit: 20, ttl: 60_000 } })
@Controller('parent-payments')
export class ParentPaymentsController {
  constructor(private readonly service: ParentPaymentsService) {}

  @Post('view')
  @HttpCode(200)
  view(@Body(new ZodValidationPipe(parentPaymentTokenSchema)) body: { token: string }) {
    return this.service.view(body.token);
  }

  @Post('checkout')
  checkout(@Body(new ZodValidationPipe(parentCheckoutSchema)) body: ParentCheckout) {
    return this.service.checkout(body.token, body.months);
  }

  @Post('decline')
  @HttpCode(200)
  decline(@Body(new ZodValidationPipe(parentPaymentTokenSchema)) body: { token: string }) {
    return this.service.decline(body.token);
  }

  @Post('confirm')
  @HttpCode(200)
  confirm(@Body(new ZodValidationPipe(confirmParentPaymentSchema)) body: ConfirmParentPayment) {
    return this.service.confirm(body);
  }
}
