import { Module } from '@nestjs/common';
import { BillingController } from './billing.controller';
import { InstitutePricingController } from './institute-pricing.controller';
import { AcademicBillingController } from './academic-billing.controller';
import { BillingService } from './billing.service';
import { StudentSubscriptionsService } from './student-subscriptions.service';
import { StudentPlanPurchasesService } from './student-plan-purchases.service';
import { SelfLearningPlansController } from './self-learning-plans.controller';
import { FamilyMailService } from './family-mail.service';
import { FamilyPlansService } from './family-plans.service';
import { PlanRemindersService } from './plan-reminders.service';
import { AiCreditsService } from './ai-credits.service';
import { AiCreditActivityService } from './ai-credit-activity.service';
import { AiCreditActivityController } from './ai-credit-activity.controller';
import { AiCreditNoticesController } from './ai-credit-notices.controller';
import { AiCreditNoticesService } from './ai-credit-notices.service';
import { AiCreditTopUpLinksService } from './ai-credit-top-up-links.service';
import { AiCreditLimitsController } from './ai-credit-limits.controller';
import { AiCreditLimitsService } from './ai-credit-limits.service';
import { AiCreditsController } from './ai-credits.controller';
import { AdminAiCreditsController } from './admin-ai-credits.controller';
import { RazorpayModule } from '../payments/razorpay.module';

@Module({
  imports: [RazorpayModule],
  controllers: [BillingController, InstitutePricingController, AcademicBillingController, SelfLearningPlansController, AiCreditsController, AiCreditActivityController, AiCreditNoticesController, AiCreditLimitsController, AdminAiCreditsController],
  providers: [BillingService, StudentSubscriptionsService, StudentPlanPurchasesService, FamilyMailService, FamilyPlansService, PlanRemindersService, AiCreditsService, AiCreditActivityService, AiCreditNoticesService, AiCreditLimitsService, AiCreditTopUpLinksService],
  exports: [BillingService, StudentSubscriptionsService, StudentPlanPurchasesService, FamilyPlansService, PlanRemindersService, AiCreditsService, AiCreditLimitsService],
})
export class BillingModule {}
