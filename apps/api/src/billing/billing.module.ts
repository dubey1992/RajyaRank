import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { AcademicBillingController } from './academic-billing.controller';
import { BillingService } from './billing.service';
import { StudentSubscriptionsService } from './student-subscriptions.service';
import { SelfLearningPlansController } from './self-learning-plans.controller';
import { AiCreditsService } from './ai-credits.service';
import { AiCreditsController } from './ai-credits.controller';
import { AdminAiCreditsController } from './admin-ai-credits.controller';
import { RazorpayModule } from '../payments/razorpay.module';

@Module({
  imports: [RazorpayModule],
  controllers: [BillingController, AcademicBillingController, SelfLearningPlansController, AiCreditsController, AdminAiCreditsController],
  providers: [BillingService, StudentSubscriptionsService, AiCreditsService],
  exports: [BillingService, StudentSubscriptionsService, AiCreditsService],
})
export class BillingModule {}
