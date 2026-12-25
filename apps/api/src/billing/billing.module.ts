import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { InstitutePricingController } from './institute-pricing.controller';
import { AcademicBillingController } from './academic-billing.controller';
import { BillingService } from './billing.service';
import { StudentSubscriptionsService } from './student-subscriptions.service';
import { SelfLearningPlansController } from './self-learning-plans.controller';
import { AiCreditsService } from './ai-credits.service';
import { AiCreditActivityService } from './ai-credit-activity.service';
import { AiCreditActivityController } from './ai-credit-activity.controller';
import { AiCreditsController } from './ai-credits.controller';
import { AdminAiCreditsController } from './admin-ai-credits.controller';
import { RazorpayModule } from '../payments/razorpay.module';

@Module({
  imports: [RazorpayModule],
  controllers: [BillingController, InstitutePricingController, AcademicBillingController, SelfLearningPlansController, AiCreditsController, AiCreditActivityController, AdminAiCreditsController],
  providers: [BillingService, StudentSubscriptionsService, AiCreditsService, AiCreditActivityService],
  exports: [BillingService, StudentSubscriptionsService, AiCreditsService],
})
export class BillingModule {}
