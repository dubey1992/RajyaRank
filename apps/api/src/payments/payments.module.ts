import { Module } from '@nestjs/common';
import { EntitlementService } from './entitlement.service';
import { PaymentsService } from './payments.service';
import { PaymentsController } from './payments.controller';
import { PlanPurchasesController } from './plan-purchases.controller';
import { WebhookController } from './webhook.controller';
import { AdminPaymentsController } from './admin-payments.controller';
import { AcademicPaymentsController } from './academic-payments.controller';
import { AiCreditTopUpController } from './ai-credit-topup.controller';
import { RazorpayModule } from './razorpay.module';
import { BillingModule } from '../billing/billing.module';
import { SettlementsModule } from '../settlements/settlements.module';
import { PaymentMethodsModule } from '../payment-methods/payment-methods.module';
import { MetaConversionsApiModule } from '../integrations/meta-conversions-api.module';

@Module({
  imports: [RazorpayModule, BillingModule, SettlementsModule, PaymentMethodsModule, MetaConversionsApiModule],
  controllers: [PaymentsController, PlanPurchasesController, WebhookController, AdminPaymentsController, AcademicPaymentsController, AiCreditTopUpController],
  providers: [EntitlementService, PaymentsService],
  exports: [EntitlementService, PaymentsService],
})
export class PaymentsModule {}
