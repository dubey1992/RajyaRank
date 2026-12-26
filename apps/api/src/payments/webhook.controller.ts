import { Controller, Headers, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../common/decorators/public.decorator';
import { PaymentsService } from './payments.service';
import { AppError } from '../common/errors/app-error';

/**
 * Razorpay webhook. Verified via HMAC over the RAW body (rawBody enabled in
 * main.ts), idempotent via the provider event id. Never trusts the frontend.
 */
@Controller('webhooks')
export class WebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Public()
  @Post('razorpay')
  async razorpay(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') eventId: string,
  ) {
    if (!signature) throw AppError.paymentSignatureInvalid('Missing webhook signature.');
    // Only the exact bytes Razorpay sent can be checked, never a rebuilt body.
    if (!req.rawBody) throw AppError.paymentSignatureInvalid('Webhook body could not be read.');
    return this.payments.handleWebhook(req.rawBody.toString('utf8'), signature, eventId || signature);
  }
}
